"""Per-account Kite order monitoring, reconciliation and guarded execution."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import math
import re
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Mapping

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from order_execution import (
    feature_is_available,
    is_eligible_short_option,
    is_near_atm_index_buy,
    is_within_session_window,
    load_account_settings,
    opening_buy_quantity,
    order_event_key,
    protective_order_tag,
    protective_prices,
    recognized_index_option,
    safe_exit_quantity,
)
from market_hours import is_trading_day, now_ist, session_display_bounds

logger = logging.getLogger(__name__)

AccountProvider = Callable[[str], Awaitable[dict[str, Any] | None]]
SettingsProvider = Callable[[], Awaitable[dict[str, Any]]]
InstrumentProvider = Callable[[], list[dict[str, Any]]]
IndexConfigProvider = Callable[[], Mapping[str, Mapping[str, Any]]]
LiveGate = Callable[[Mapping[str, Any], str], bool]
INSTRUMENT_FALLBACK_CACHE_SECONDS = 6 * 60 * 60
INSTRUMENT_MAP_CACHE_SECONDS = 5 * 60


def runtime_error_message(exc: BaseException) -> str:
    """Expose an actionable runtime state without leaking broker exception text."""
    if type(exc).__name__.lower() == "networkexception":
        return "Kite reported a network failure; inspect the execution audit for the sanitized broker detail."
    if isinstance(exc, ValueError):
        return (
            "Broker data or account configuration was invalid; reconnect Kite and "
            "verify the linked account before retrying."
        )
    if isinstance(exc, (ConnectionError, TimeoutError, OSError)):
        return "Broker connection failed; reconnect Kite and retry."
    return "Order Execution could not reconcile this account; check server logs and retry."


def _sanitize_audit_detail(value: Any) -> str:
    detail = str(value or "").strip()
    detail = re.sub(
        r"(?i)\b(authorization)(\s*[:=]\s*)(?:Bearer|Basic)\s+\S+",
        r"\1\2[redacted]",
        detail,
    )
    detail = re.sub(
        r"(?i)\b(api[_-]?key|api[_-]?secret|access[_-]?token|authorization|password|token)"
        r"(\s*[:=]\s*)([^\s,;]+)",
        r"\1\2[redacted]",
        detail,
    )
    detail = re.sub(r"https?://[^/\s:@]+:[^@\s/]+@", "https://[redacted]@", detail)
    return detail[:300]


def audit_error_detail(exc: BaseException) -> str:
    """Keep useful broker error context while removing credential-like values."""
    error_type = type(exc).__name__
    detail = _sanitize_audit_detail(exc)
    return f"{error_type}: {detail}"[:300] if detail else error_type


def _is_order_session_open() -> bool:
    current = now_ist()
    if not is_trading_day(current):
        return False
    session_open, session_close = session_display_bounds(current)
    local_time = current.time().replace(tzinfo=None)
    return session_open <= local_time <= session_close


def _order_update_for_source(
    event_order: Mapping[str, Any],
    broker_orders: list[dict],
    *,
    from_postback: bool,
) -> Mapping[str, Any] | None:
    if not from_postback:
        return event_order
    # Kite's postback checksum binds the order ID and timestamp, not mutable order fields.
    order_id = str(event_order.get("order_id") or "")
    if not order_id:
        return None
    return next(
        (order for order in broker_orders if str(order.get("order_id") or "") == order_id),
        None,
    )


@dataclass
class _AccountMonitor:
    owner_id: str
    role: str
    context: dict[str, Any]
    account_settings: dict[str, Any]
    ticker: Any
    queue: asyncio.Queue
    worker: asyncio.Task
    credential_fingerprint: str
    lock: asyncio.Lock


class OrderExecutionRuntime:
    """Runs account-specific broker streams outside browser request lifetimes."""

    def __init__(
        self,
        db: Any,
        account_provider: AccountProvider,
        settings_provider: SettingsProvider,
        instrument_provider: InstrumentProvider,
        index_config_provider: IndexConfigProvider,
        live_gate: LiveGate,
        *,
        reconcile_seconds: int = 30,
        order_session_open_provider: Callable[[], bool] = _is_order_session_open,
        # Reserve one of Kite's three API-key connections for the publisher integration.
        shared_key_connection_limit: int = 2,
    ) -> None:
        self.db = db
        self.account_provider = account_provider
        self.settings_provider = settings_provider
        self.instrument_provider = instrument_provider
        self.index_config_provider = index_config_provider
        self.live_gate = live_gate
        self.reconcile_seconds = max(15, int(reconcile_seconds))
        self.order_session_open_provider = order_session_open_provider
        self.shared_key_connection_limit = max(1, int(shared_key_connection_limit))
        self.instance_id = hashlib.sha256(
            f"{id(self)}:{time.time_ns()}".encode("utf-8")
        ).hexdigest()[:24]
        self._loop: asyncio.AbstractEventLoop | None = None
        self._monitors: dict[str, _AccountMonitor] = {}
        self._connection_slots: dict[str, tuple[str, int]] = {}
        self._sync_locks: dict[str, asyncio.Lock] = {}
        self._account_instrument_rows: dict[
            tuple[str, str], tuple[float, dict[tuple[str, str], dict[str, Any]], str | None]
        ] = {}
        self._account_instrument_locks: dict[tuple[str, str], asyncio.Lock] = {}
        self._instrument_map_cache: tuple[
            float, dict[tuple[str, str], dict[str, Any]]
        ] | None = None
        self._wake = asyncio.Event()
        self._supervisor: asyncio.Task | None = None
        self._stopping = False

    async def start(self) -> None:
        if self._supervisor and not self._supervisor.done():
            return
        self._loop = asyncio.get_running_loop()
        self._stopping = False
        self._supervisor = asyncio.create_task(self._supervise())

    async def stop(self) -> None:
        self._stopping = True
        if self._supervisor:
            self._supervisor.cancel()
            try:
                await self._supervisor
            except asyncio.CancelledError:
                pass
        for owner_id in tuple(self._monitors):
            await self._stop_monitor(owner_id)
        await self.db.order_execution_leases.update_many(
            {"lease_owner": self.instance_id},
            {"$set": {"lease_expires_at": datetime.now(timezone.utc)}},
        )
        await self.db.order_execution_connection_leases.update_many(
            {"lease_owner": self.instance_id},
            {"$set": {"lease_expires_at": datetime.now(timezone.utc)}},
        )
        self._connection_slots.clear()

    async def refresh_owner(self, owner_id: str) -> None:
        self._wake.set()
        await self._sync_owner(owner_id)

    async def refresh_all(self) -> None:
        self._wake.set()
        cursor = self.db.order_execution_accounts.find({}, {"owner_id": 1})
        try:
            async for row in cursor:
                owner_id = row.get("owner_id")
                if owner_id:
                    await self._sync_owner(str(owner_id))
        except Exception:
            logger.exception("Could not enumerate Order Execution accounts")

    async def handle_external_order_update(
        self, owner_id: str, order: Mapping[str, Any]
    ) -> None:
        monitor = self._monitors.get(owner_id)
        if monitor is not None:
            monitor.queue.put_nowait({
                "type": "order",
                "source": "postback",
                "order": dict(order),
            })
            return
        await self._persist_unmonitored_update(owner_id, order, unverified=True)

    async def _supervise(self) -> None:
        while not self._stopping:
            try:
                await self.refresh_all()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Order Execution account supervision failed")
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=self.reconcile_seconds)
            except asyncio.TimeoutError:
                pass
            self._wake.clear()

    async def _sync_owner(self, owner_id: str) -> None:
        if self._loop is None or self._stopping:
            return
        lock = self._sync_locks.setdefault(owner_id, asyncio.Lock())
        async with lock:
            try:
                global_settings = await self.settings_provider()
                stored = await self.db.order_execution_accounts.find_one(
                    {"owner_id": owner_id},
                    {"_id": 0},
                )
                if not stored:
                    await self._stop_monitor(owner_id)
                    await self._release_lease(owner_id)
                    return
                role = str(stored.get("role") or "member")
                account = load_account_settings(stored, global_settings)
                for feature in ("kill_switch", "auto_rm"):
                    if not feature_is_available(feature, role, global_settings):
                        account[feature]["enabled"] = False
                enabled_features = [
                    feature
                    for feature in ("kill_switch", "auto_rm")
                    if account[feature]["enabled"]
                    and feature_is_available(feature, role, global_settings)
                ]
                if not enabled_features:
                    await self._stop_monitor(owner_id)
                    await self._set_disabled(owner_id)
                    await self._release_lease(owner_id)
                    return
                if not await self._acquire_lease(owner_id):
                    await self._stop_monitor(owner_id)
                    return
                context = await self.account_provider(owner_id)
                if not context or not context.get("kite"):
                    await self._set_unavailable(owner_id, enabled_features)
                    await self._stop_monitor(owner_id)
                    await self._release_lease(owner_id)
                    return
                api_key = str(context.get("api_key") or "")
                access_token = str(context.get("access_token") or "")
                if not api_key or not access_token:
                    await self._set_unavailable(owner_id, enabled_features)
                    await self._stop_monitor(owner_id)
                    await self._release_lease(owner_id)
                    return
                fingerprint = hashlib.sha256(
                    f"{api_key}\x1f{access_token}".encode("utf-8")
                ).hexdigest()
                key_hash = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
                existing = self._monitors.get(owner_id)
                if existing and existing.credential_fingerprint == fingerprint:
                    if not await self._acquire_connection_slot(owner_id, key_hash):
                        await self._stop_monitor(owner_id)
                        await self._set_degraded(
                            owner_id,
                            enabled_features,
                            "Kite connection limit reached for this API key",
                        )
                        return
                    existing.context = context
                    existing.account_settings = account
                    existing.queue.put_nowait({"type": "reconcile"})
                    return
                await self._stop_monitor(owner_id)
                if not await self._acquire_connection_slot(owner_id, key_hash):
                    await self._set_degraded(
                        owner_id,
                        enabled_features,
                        "Kite connection limit reached for this API key",
                    )
                    await self._release_lease(owner_id)
                    return
                try:
                    await self._start_monitor(
                        owner_id, role, context, account, fingerprint, enabled_features
                    )
                except Exception:
                    await self._release_connection_slot(owner_id)
                    raise
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("Could not reconcile Order Execution account %s", owner_id)
                await self._set_degraded(
                    owner_id, ("kill_switch", "auto_rm"), runtime_error_message(exc)
                )

    async def _acquire_lease(self, owner_id: str) -> bool:
        now = datetime.now(timezone.utc)
        try:
            lease = await self.db.order_execution_leases.find_one_and_update(
                {
                    "owner_id": owner_id,
                    "$or": [
                        {"lease_owner": self.instance_id},
                        {"lease_expires_at": {"$lte": now}},
                        {"lease_expires_at": {"$exists": False}},
                    ],
                },
                {
                    "$set": {
                        "owner_id": owner_id,
                        "lease_owner": self.instance_id,
                        "lease_expires_at": now + timedelta(seconds=75),
                        "updated_at": now,
                    }
                },
                upsert=True,
                return_document=ReturnDocument.AFTER,
            )
        except DuplicateKeyError:
            return False
        return bool(lease and lease.get("lease_owner") == self.instance_id)

    async def _release_lease(self, owner_id: str) -> None:
        await self.db.order_execution_leases.update_one(
            {"owner_id": owner_id, "lease_owner": self.instance_id},
            {"$set": {"lease_expires_at": datetime.now(timezone.utc)}},
        )

    async def _acquire_connection_slot(self, owner_id: str, api_key_hash: str) -> bool:
        now = datetime.now(timezone.utc)
        current = self._connection_slots.get(owner_id)
        slot_order = (
            [current[1]] + [slot for slot in range(self.shared_key_connection_limit) if slot != current[1]]
            if current and current[0] == api_key_hash
            else list(range(self.shared_key_connection_limit))
        )
        for slot in slot_order:
            try:
                lease = await self.db.order_execution_connection_leases.find_one_and_update(
                    {
                        "api_key_hash": api_key_hash,
                        "slot": slot,
                        "$or": [
                            {"lease_owner": self.instance_id, "owner_id": owner_id},
                            {"lease_expires_at": {"$lte": now}},
                            {"lease_expires_at": {"$exists": False}},
                        ],
                    },
                    {
                        "$set": {
                            "api_key_hash": api_key_hash,
                            "slot": slot,
                            "owner_id": owner_id,
                            "lease_owner": self.instance_id,
                            "lease_expires_at": now + timedelta(seconds=75),
                            "updated_at": now,
                        }
                    },
                    upsert=True,
                    return_document=ReturnDocument.AFTER,
                )
            except DuplicateKeyError:
                continue
            if lease and lease.get("owner_id") == owner_id and lease.get(
                "lease_owner"
            ) == self.instance_id:
                self._connection_slots[owner_id] = (api_key_hash, slot)
                return True
        return False

    async def _release_connection_slot(self, owner_id: str) -> None:
        slot = self._connection_slots.pop(owner_id, None)
        if not slot:
            return
        api_key_hash, slot_number = slot
        await self.db.order_execution_connection_leases.update_one(
            {
                "api_key_hash": api_key_hash,
                "slot": slot_number,
                "owner_id": owner_id,
                "lease_owner": self.instance_id,
            },
            {"$set": {"lease_expires_at": datetime.now(timezone.utc)}},
        )

    async def _start_monitor(
        self,
        owner_id: str,
        role: str,
        context: dict[str, Any],
        account: dict[str, Any],
        fingerprint: str,
        enabled_features: list[str],
    ) -> None:
        from kiteconnect import KiteTicker

        ticker = KiteTicker(
            context["api_key"],
            context["access_token"],
            reconnect=True,
            reconnect_max_tries=50,
            reconnect_max_delay=60,
        )
        queue: asyncio.Queue = asyncio.Queue()
        worker = asyncio.create_task(self._account_worker(owner_id, queue))
        monitor = _AccountMonitor(
            owner_id=owner_id,
            role=role,
            context=context,
            account_settings=account,
            ticker=ticker,
            queue=queue,
            worker=worker,
            credential_fingerprint=fingerprint,
            lock=asyncio.Lock(),
        )
        self._monitors[owner_id] = monitor
        loop = self._loop

        def enqueue(message: dict[str, Any]) -> None:
            if loop and not loop.is_closed():
                loop.call_soon_threadsafe(queue.put_nowait, message)

        def on_connect(_ws: Any, _response: Any) -> None:
            enqueue({"type": "connected"})

        def on_close(_ws: Any, code: Any, reason: Any) -> None:
            enqueue({"type": "disconnected", "error": f"{code}: {reason}"})

        def on_error(_ws: Any, code: Any, reason: Any) -> None:
            enqueue({"type": "error", "error": f"{code}: {reason}"})

        def on_update(_ws: Any, order: Any) -> None:
            if isinstance(order, Mapping):
                normalized = dict(order)
                normalized["_event_received_at"] = datetime.now(timezone.utc)
                enqueue({"type": "order", "order": normalized})

        setattr(ticker, "on_connect", on_connect)
        setattr(ticker, "on_close", on_close)
        setattr(ticker, "on_error", on_error)
        setattr(ticker, "on_order_update", on_update)
        await self._set_starting(owner_id, enabled_features)
        try:
            ticker.connect(threaded=True)
        except Exception as exc:
            await self._set_degraded(owner_id, enabled_features, runtime_error_message(exc))
            await self._stop_monitor(owner_id)
            raise

    async def _stop_monitor(self, owner_id: str) -> None:
        monitor = self._monitors.pop(owner_id, None)
        if not monitor:
            await self._release_connection_slot(owner_id)
            return
        try:
            monitor.ticker.close()
        except Exception:
            logger.exception("Could not close KiteTicker for account %s", owner_id)
        monitor.worker.cancel()
        try:
            await monitor.worker
        except asyncio.CancelledError:
            pass
        finally:
            try:
                await self._release_connection_slot(owner_id)
            except Exception:
                logger.exception("Could not release Kite connection slot for account %s", owner_id)

    async def _account_worker(self, owner_id: str, queue: asyncio.Queue) -> None:
        while True:
            message = await queue.get()
            monitor = self._monitors.get(owner_id)
            if monitor is None:
                continue
            try:
                async with monitor.lock:
                    if message["type"] == "connected":
                        await self._set_broker(owner_id, True, "RECONCILING")
                        await self._set_starting(
                            owner_id,
                            [
                                feature
                                for feature in ("kill_switch", "auto_rm")
                                if monitor.account_settings[feature]["enabled"]
                            ],
                        )
                        await self._reconcile_account(monitor)
                    elif message["type"] in ("disconnected", "error"):
                        detail = str(message.get("error") or "Broker event stream disconnected")
                        await self._set_broker(owner_id, False, "DEGRADED", detail)
                        await self._set_degraded(
                            owner_id,
                            [
                                feature
                                for feature in ("kill_switch", "auto_rm")
                                if monitor.account_settings[feature]["enabled"]
                            ],
                            detail,
                        )
                    elif message["type"] == "order":
                        await self._process_order_update(
                            monitor,
                            message["order"],
                            from_postback=message.get("source") == "postback",
                        )
                    elif message["type"] == "reconcile":
                        await self._reconcile_account(monitor)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("Order Execution event processing failed for %s", owner_id)
                detail = runtime_error_message(exc)
                order = message.get("order") or {}
                for feature in ("kill_switch", "auto_rm"):
                    if not monitor.account_settings[feature]["enabled"]:
                        continue
                    await self._record_attempt(
                        owner_id,
                        feature,
                        f"runtime:{message.get('type') or 'unknown'}",
                        {
                            "event_type": "runtime_processing_error",
                            "status": "DEGRADED",
                            "stage": str(message.get("type") or "unknown"),
                            "tradingsymbol": str(
                                order.get("tradingsymbol") or ""
                            ).upper() or None,
                            "broker_order_id": str(order.get("order_id") or "") or None,
                            "error": audit_error_detail(exc),
                            "error_type": type(exc).__name__,
                            "status_message": detail,
                        },
                    )
                await self._set_broker(owner_id, True, "DEGRADED", detail)
                await self._set_degraded(
                    owner_id, ("kill_switch", "auto_rm"), detail
                )

    async def _reconcile_account(self, monitor: _AccountMonitor) -> None:
        started = time.monotonic()
        kite = monitor.context["kite"]
        orders = await asyncio.to_thread(kite.orders)
        trades = await asyncio.to_thread(kite.trades)
        positions = await asyncio.to_thread(kite.positions)
        if not isinstance(orders, list) or not isinstance(trades, list):
            raise RuntimeError("Broker order/trade reconciliation returned malformed data")
        if not isinstance(positions, Mapping) or not isinstance(positions.get("net"), list):
            raise RuntimeError("Broker position reconciliation returned malformed data")
        global_settings = await self.settings_provider()
        monitor.account_settings = load_account_settings(
            await self.db.order_execution_accounts.find_one(
                {"owner_id": monitor.owner_id}, {"_id": 0}
            ),
            global_settings,
        )
        for feature in ("kill_switch", "auto_rm"):
            if not feature_is_available(feature, monitor.role, global_settings):
                monitor.account_settings[feature]["enabled"] = False

        # A successful orderbook pass must not mask a failed per-order quote check.
        degraded_features: set[str] = set()
        if monitor.account_settings["kill_switch"]["enabled"]:
            for order in orders:
                if await self._handle_kill_switch_order(
                    monitor, order, positions["net"], trades, orders, global_settings
                ):
                    degraded_features.add("kill_switch")
        if monitor.account_settings["auto_rm"]["enabled"]:
            await self._reconcile_auto_rm(
                monitor, positions["net"], trades, orders, global_settings
            )

        elapsed_ms = round((time.monotonic() - started) * 1000, 2)
        await self._set_broker(monitor.owner_id, True, "CONNECTED", None)
        await self._set_feature_statuses(
            monitor,
            global_settings,
            elapsed_ms,
            degraded_features=degraded_features,
        )

    async def _process_order_update(
        self,
        monitor: _AccountMonitor,
        order: Mapping[str, Any],
        *,
        from_postback: bool = False,
    ) -> None:
        global_settings = await self.settings_provider()
        for feature in ("kill_switch", "auto_rm"):
            if not feature_is_available(feature, monitor.role, global_settings):
                monitor.account_settings[feature]["enabled"] = False
        kite = monitor.context["kite"]
        positions = await asyncio.to_thread(kite.positions)
        trades = await asyncio.to_thread(kite.trades)
        orders = await asyncio.to_thread(kite.orders)
        if not isinstance(positions, Mapping) or not isinstance(positions.get("net"), list):
            raise RuntimeError("Broker position reconciliation returned malformed data")
        if not isinstance(trades, list) or not isinstance(orders, list):
            raise RuntimeError("Broker order/trade reconciliation returned malformed data")
        authoritative_order = _order_update_for_source(
            order, orders, from_postback=from_postback
        )
        if authoritative_order is None:
            enabled_features = tuple(
                feature
                for feature in ("kill_switch", "auto_rm")
                if monitor.account_settings[feature]["enabled"]
            )
            await self._set_degraded(
                monitor.owner_id,
                enabled_features,
                "Verified postback order was not found in the broker order book",
            )
            return
        order = authoritative_order
        degraded_features: set[str] = set()
        if monitor.account_settings["kill_switch"]["enabled"]:
            if await self._handle_kill_switch_order(
                monitor, order, positions["net"], trades, orders, global_settings
            ):
                degraded_features.add("kill_switch")
        if monitor.account_settings["auto_rm"]["enabled"]:
            await self._reconcile_auto_rm(
                monitor, positions["net"], trades, orders, global_settings
            )
        await self._set_feature_statuses(
            monitor,
            global_settings,
            None,
            degraded_features=degraded_features,
        )

    async def _handle_kill_switch_order(
        self,
        monitor: _AccountMonitor,
        order: Mapping[str, Any],
        positions: list[dict],
        trades: list[dict],
        orders: list[dict],
        global_settings: Mapping[str, Any],
    ) -> bool:
        settings = monitor.account_settings["kill_switch"]
        if not settings["enabled"]:
            return False
        if str(order.get("transaction_type") or "").upper() != "BUY":
            return False
        exchange = str(order.get("exchange") or "").upper()
        symbol = str(order.get("tradingsymbol") or "").upper()
        session = settings["session_restriction"]
        if not is_within_session_window(session["enabled"], session["start"], session["end"]):
            await self._record_attempt(
                monitor.owner_id, "kill_switch",
                f"order:{order.get('order_id') or symbol}",
                {
                    "event_type": "kill_switch_check",
                    "stage": "eligibility",
                    "status": "SKIPPED",
                    "broker_order_id": str(order.get("order_id") or "") or None,
                    "tradingsymbol": symbol,
                    "error": "Order arrived outside the configured monitoring time window",
                    "checks": [{"name": "session_window", "passed": False}],
                },
            )
            return False
        order_type = str(order.get("order_type") or "").upper()
        if order_type not in settings["order_types"]:
            await self._record_attempt(
                monitor.owner_id, "kill_switch",
                f"order:{order.get('order_id') or symbol}",
                {
                    "event_type": "kill_switch_check",
                    "stage": "eligibility",
                    "status": "SKIPPED",
                    "broker_order_id": str(order.get("order_id") or "") or None,
                    "tradingsymbol": symbol,
                    "error": f"Order type {order_type or 'unknown'} is not enabled",
                    "checks": [{"name": "order_type", "passed": False}],
                },
            )
            return False
        protective_mapping = await self.db.order_execution_protections.find_one(
            {
                "owner_id": monitor.owner_id,
                "broker_order_id": str(order.get("order_id") or ""),
                "order_tag": str(order.get("tag") or ""),
                "status": {"$nin": ["CLOSED", "REJECTED"]},
            },
            {"_id": 1},
        )
        if protective_mapping:
            await self._record_attempt(
                monitor.owner_id, "kill_switch",
                f"order:{order.get('order_id') or symbol}",
                {
                    "event_type": "kill_switch_check",
                    "stage": "eligibility",
                    "status": "SKIPPED",
                    "broker_order_id": str(order.get("order_id") or "") or None,
                    "tradingsymbol": symbol,
                    "error": "Order is already mapped to an Auto RM protective order",
                    "checks": [{"name": "not_auto_rm_order", "passed": False}],
                },
            )
            return False
        instrument = self._instrument_for(exchange, symbol)
        contract = recognized_index_option(instrument or {}, self.index_config_provider())
        candidate = exchange in ("NFO", "BFO") and symbol.endswith(("CE", "PE"))
        if not contract:
            if candidate:
                await self._record_attempt(
                    monitor.owner_id,
                    "kill_switch",
                    f"order:{order.get('order_id') or symbol}",
                    {
                        "event_type": "kill_switch_check",
                        "stage": "contract_metadata",
                        "status": "FAILED",
                        "broker_order_id": str(order.get("order_id") or "") or None,
                        "tradingsymbol": symbol,
                        "error": (
                            "Kite instrument metadata is missing or does not identify "
                            "a configured index option; no protection action was taken"
                        ),
                        "checks": [{"name": "recognized_index_option", "passed": False}],
                    },
                )
            return False
        checks = [
            {"name": "recognized_index_option", "passed": True, "detail": contract["index"]},
            {"name": "session_window", "passed": True},
            {"name": "order_type", "passed": True, "detail": order_type},
            {"name": "not_auto_rm_order", "passed": True},
        ]
        cfg = self.index_config_provider().get(contract["index"], {})
        quote_symbol = cfg.get("quote_symbol")
        if not quote_symbol:
            error = "Underlying quote symbol is unavailable"
            await self._record_attempt(
                monitor.owner_id, "kill_switch",
                f"order:{order.get('order_id') or symbol}",
                {
                    "event_type": "kill_switch_check",
                    "stage": "underlying_quote",
                    "status": "FAILED",
                    "broker_order_id": str(order.get("order_id") or "") or None,
                    "tradingsymbol": symbol,
                    "error": error,
                    "checks": checks + [{"name": "underlying_quote", "passed": False}],
                },
            )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "DEGRADED",
                error=error,
            )
            return True
        try:
            quotes = await asyncio.to_thread(monitor.context["kite"].quote, [quote_symbol])
            spot = float((quotes.get(quote_symbol) or {}).get("last_price") or 0)
        except Exception as exc:
            detail = audit_error_detail(exc)
            await self._record_attempt(
                monitor.owner_id, "kill_switch",
                f"order:{order.get('order_id') or symbol}",
                {
                    "event_type": "kill_switch_check",
                    "stage": "underlying_quote",
                    "status": "FAILED",
                    "broker_order_id": str(order.get("order_id") or "") or None,
                    "tradingsymbol": symbol,
                    "error": detail,
                    "error_type": type(exc).__name__,
                    "checks": checks + [{"name": "underlying_quote", "passed": False}],
                },
            )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "DEGRADED",
                error=runtime_error_message(exc),
            )
            return True
        if not math.isfinite(spot) or spot <= 0:
            error = "Underlying spot price is invalid"
            await self._record_attempt(
                monitor.owner_id, "kill_switch",
                f"order:{order.get('order_id') or symbol}",
                {
                    "event_type": "kill_switch_check",
                    "stage": "underlying_quote",
                    "status": "FAILED",
                    "broker_order_id": str(order.get("order_id") or "") or None,
                    "tradingsymbol": symbol,
                    "error": error,
                    "checks": checks + [{"name": "underlying_quote", "passed": False}],
                },
            )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "DEGRADED",
                error=error,
            )
            return True
        effective_settings = {
            **settings,
            "indices": {
                index: bool(
                    settings.get("indices", {}).get(index)
                    and global_settings.get("kill_switch", {}).get("indices", {}).get(index)
                )
                for index in ("NIFTY", "BANKNIFTY", "SENSEX")
            },
            "additional_indices": [
                index
                for index in settings.get("additional_indices", [])
                if index in global_settings.get("kill_switch", {}).get("additional_indices", [])
            ],
            "order_types": [
                value for value in settings.get("order_types", [])
                if value in global_settings.get("kill_switch", {}).get("order_types", [])
            ],
            "allowlisted_symbols": list(dict.fromkeys(
                settings.get("allowlisted_symbols", [])
                + global_settings.get("kill_switch", {}).get("allowlisted_symbols", [])
            )),
            "allowlisted_tags": list(dict.fromkeys(
                settings.get("allowlisted_tags", [])
                + global_settings.get("kill_switch", {}).get("allowlisted_tags", [])
            )),
        }
        eligible, distance = is_near_atm_index_buy(
            order=order, contract=contract, spot=spot, settings=effective_settings
        )
        index_enabled = bool(
            effective_settings.get("indices", {}).get(contract["index"])
            or contract["index"] in effective_settings.get("additional_indices", [])
        )
        symbol = str(order.get("tradingsymbol") or "").upper()
        tag = str(order.get("tag") or "").upper()
        not_exempted = not (
            symbol in effective_settings.get("allowlisted_symbols", [])
            or tag in effective_settings.get("allowlisted_tags", [])
        )
        within_atm_band = (
            distance is not None
            and distance <= float(effective_settings["atm_exclusion_percentage"])
        )
        checks.extend([
            {"name": "admin_index_policy", "passed": index_enabled},
            {
                "name": "admin_order_type_policy",
                "passed": order_type in effective_settings.get("order_types", []),
            },
            {"name": "not_allowlisted", "passed": not_exempted},
            {"name": "within_atm_band", "passed": within_atm_band, "detail": distance},
        ])
        if not eligible:
            reasons = [
                check["name"] for check in checks if not check["passed"]
            ]
            await self._record_attempt(
                monitor.owner_id, "kill_switch",
                f"order:{order.get('order_id') or symbol}",
                {
                    "event_type": "kill_switch_check",
                    "stage": "eligibility",
                    "status": "SKIPPED",
                    "broker_order_id": str(order.get("order_id") or "") or None,
                    "tradingsymbol": symbol,
                    "underlying_spot": spot,
                    "atm_distance_percentage": distance,
                    "error": "Order did not qualify: " + ", ".join(reasons),
                    "checks": checks,
                },
            )
            return False
        checks.append({"name": "kill_switch_eligibility", "passed": True})
        key = order_event_key(monitor.owner_id, order)
        event_key = f"ks:{key}"
        event = {
            "event_key": event_key,
            "owner_id": monitor.owner_id,
            "feature": "kill_switch",
            "checks": checks,
            "broker_order_id": str(order.get("order_id") or ""),
            "trading_symbol": symbol,
            "index": contract["index"],
            "strike": contract["strike"],
            "option_type": contract["option_type"],
            "expiry": str(contract["expiry"]),
            "exchange": exchange,
            "underlying_spot": spot,
            "atm_distance_percentage": distance,
            "original_quantity": int(order.get("quantity") or 0),
            "filled_quantity": int(order.get("filled_quantity") or 0),
            "remaining_quantity": int(order.get("pending_quantity") or 0),
            "order_status": str(order.get("status") or ""),
            "broker_event_received_at": order.get("_event_received_at")
            or datetime.now(timezone.utc),
            "processing_started_at": datetime.now(timezone.utc),
            "created_at": datetime.now(timezone.utc),
            "status": "RECEIVED",
            "checks": checks,
        }
        started_mono = time.monotonic()
        try:
            await self.db.order_execution_events.insert_one(event)
        except DuplicateKeyError:
            previous = await self.db.order_execution_events.find_one(
                {"event_key": event_key},
                {
                    "_id": 0,
                    "status": 1,
                    "square_off_retry_count": 1,
                    "square_off_order_id": 1,
                },
            )
            # Re-enter the guarded executor to reconcile a late-visible broker order; it will not resubmit while absent.
            if not previous or previous.get("status") not in (
                "RECEIVED",
                "DEGRADED",
                "EXIT_SUBMITTED",
                "ACTION_UNKNOWN",
            ):
                return False
            event.update(previous)
        except Exception:
            logger.exception("Could not persist Kill Switch order event")
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "DEGRADED",
                error="Could not persist the order event",
            )
            return True

        if settings["mode"] != "live" or not self.live_gate(global_settings, monitor.role):
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {
                    "status": "MONITORED",
                    "would_cancel": bool(order.get("pending_quantity")),
                    "checks": checks,
                }},
            )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "MONITORING",
                last_event_at=datetime.now(timezone.utc),
                last_action="Near-ATM BUY monitored; no broker action was sent",
            )
            await self._publish(
                monitor.owner_id,
                {"type": "order_event", "feature": "kill_switch", "event_key": event_key},
            )
            return False

        await self._execute_kill_switch_event(
            monitor,
            order,
            {**event, "_started_mono": started_mono},
            event_key,
            positions,
            trades,
            orders,
            settings,
        )
        return False

    async def _execute_kill_switch_event(
        self,
        monitor: _AccountMonitor,
        order: Mapping[str, Any],
        event: dict[str, Any],
        event_key: str,
        positions: list[dict],
        trades: list[dict],
        orders: list[dict],
        settings: Mapping[str, Any],
    ) -> None:
        order_id = str(order.get("order_id") or "")
        order_trades = [trade for trade in trades if str(trade.get("order_id")) == order_id]
        filled = sum(
            int(trade.get("quantity") or 0)
            for trade in order_trades
            if str(trade.get("transaction_type") or "").upper() == "BUY"
        )
        reported_filled = int(order.get("filled_quantity") or 0)
        if filled < reported_filled:
            await self._mark_kill_event_degraded(
                monitor.owner_id, event_key, "Broker trade fills are not reconciled yet"
            )
            return
        net_before = self._net_before_order(order, trades, positions)
        if net_before is None:
            await self._mark_kill_event_degraded(
                monitor.owner_id, event_key, "Cannot establish opening versus closing intent"
            )
            return
        pending = int(order.get("pending_quantity") or 0)
        filled = int(order.get("filled_quantity") or 0)
        possible_opening = opening_buy_quantity(
            net_before,
            filled + pending,
            net_before + filled + pending,
        )
        # A near-ATM buy that can only close a short is never cancelled as a new long.
        if possible_opening <= 0:
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {
                    "status": "EXEMPTED_CLOSING",
                    "filled_quantity": filled,
                    "remaining_quantity": pending,
                    "last_action": "BUY order only reduces existing short exposure",
                    "updated_at": datetime.now(timezone.utc),
                }},
            )
            return
        current_order = dict(order)
        if pending > 0 and not settings["cancel_pending_buy_orders"]:
            await self._mark_kill_event_degraded(
                monitor.owner_id,
                event_key,
                "Pending BUY cancellation is disabled; no safe exit can be confirmed",
            )
            return
        if pending > 0 and settings["cancel_pending_buy_orders"]:
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {"cancellation_requested_at": datetime.now(timezone.utc)}},
            )
            try:
                await asyncio.to_thread(
                    monitor.context["kite"].cancel_order,
                    variety=str(order.get("variety") or "regular"),
                    order_id=order_id,
                )
            except Exception as exc:
                await self._mark_kill_event_degraded(
                    monitor.owner_id, event_key, f"Cancellation failed: {type(exc).__name__}"
                )
                return
            try:
                orders = await asyncio.to_thread(monitor.context["kite"].orders)
            except Exception as exc:
                await self._mark_kill_event_degraded(
                    monitor.owner_id,
                    event_key,
                    f"Cancellation could not be reconciled: {type(exc).__name__}",
                )
                return
            current_order = next(
                (row for row in orders if str(row.get("order_id")) == order_id), {}
            )
            status = str(current_order.get("status") or "").upper()
            if status not in ("CANCELLED", "COMPLETE", "REJECTED"):
                await self._mark_kill_event_degraded(
                    monitor.owner_id, event_key, "Broker has not confirmed cancellation"
                )
                return
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {"cancellation_confirmed_at": datetime.now(timezone.utc)}},
            )
        try:
            trades = await asyncio.to_thread(monitor.context["kite"].trades)
            positions_payload = await asyncio.to_thread(monitor.context["kite"].positions)
        except Exception as exc:
            await self._mark_kill_event_degraded(
                monitor.owner_id, event_key, f"Post-cancel reconciliation failed: {type(exc).__name__}"
            )
            return
        if not isinstance(positions_payload, Mapping) or not isinstance(
            positions_payload.get("net"), list
        ):
            await self._mark_kill_event_degraded(
                monitor.owner_id, event_key, "Post-cancel broker positions are malformed"
            )
            return
        order_trades = [trade for trade in trades if str(trade.get("order_id")) == order_id]
        filled = sum(
            int(trade.get("quantity") or 0)
            for trade in order_trades
            if str(trade.get("transaction_type") or "").upper() == "BUY"
        )
        net_after = self._position_quantity(
            positions_payload["net"],
            str(order.get("exchange") or ""),
            str(order.get("tradingsymbol") or ""),
            str(order.get("product") or ""),
        )
        opened = opening_buy_quantity(net_before, filled, net_before + filled)
        if filled and not settings["square_off_partially_filled_buys"]:
            await self._mark_kill_event_degraded(
                monitor.owner_id,
                event_key,
                "A partial fill remains because square-off is disabled",
                filled_quantity=filled,
            )
            return
        exit_quantity = safe_exit_quantity(opened, net_after)
        try:
            orders = await asyncio.to_thread(monitor.context["kite"].orders)
        except Exception as exc:
            await self._mark_kill_event_degraded(
                monitor.owner_id, event_key, f"Exit idempotency check failed: {type(exc).__name__}"
            )
            return

        tag_prefix = "SLZKS" + hashlib.sha256(
            f"{monitor.owner_id}:{order_id}".encode("utf-8")
        ).hexdigest()[:13].upper()
        retry_count = int(event.get("square_off_retry_count") or 0)
        prior_order_id = str(event.get("square_off_order_id") or "")
        prior_exit = next(
            (
                row for row in orders
                if (
                    (prior_order_id and str(row.get("order_id")) == prior_order_id)
                    or (
                        str(row.get("tag") or "").startswith(tag_prefix)
                        and str(row.get("transaction_type") or "").upper() == "SELL"
                    )
                )
            ),
            None,
        )
        broker_exit_found = prior_exit is not None
        unresolved_exit = await self.db.order_execution_events.find_one(
            {
                "owner_id": monitor.owner_id,
                "feature": "kill_switch",
                "broker_order_id": order_id,
                "status": "ACTION_UNKNOWN",
            },
            {"_id": 0, "event_key": 1},
        )
        if exit_quantity <= 0 and not prior_exit:
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {
                    "status": "CANCELLED",
                    "filled_quantity": filled,
                    "remaining_quantity": int(current_order.get("pending_quantity") or 0),
                    "cancellation_status": str(current_order.get("status") or "NOT_REQUIRED"),
                    "square_off_execution_quantity": 0,
                    "updated_at": datetime.now(timezone.utc),
                }},
            )
            if unresolved_exit:
                await self.db.order_execution_events.update_one(
                    {"event_key": unresolved_exit["event_key"]},
                    {"$set": {
                        "status": "CANCELLED",
                        "error": "No confirmed opening exposure remains; no square-off was needed",
                        "reconciled_at": datetime.now(timezone.utc),
                    }},
                )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "ACTIVE",
                last_event_at=datetime.now(timezone.utc),
                last_action="Prohibited BUY cancelled; no opening long quantity remained",
            )
            return

        unresolved_exit = await self.db.order_execution_events.find_one(
            {
                "owner_id": monitor.owner_id,
                "feature": "kill_switch",
                "broker_order_id": order_id,
                "status": "ACTION_UNKNOWN",
            },
            {"_id": 0, "event_key": 1},
        )
        if unresolved_exit and not broker_exit_found:
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {
                    "status": "ACTION_UNKNOWN",
                    "error": (
                        "A prior square-off acknowledgement is still ambiguous; "
                        "no duplicate order was submitted"
                    ),
                    "updated_at": datetime.now(timezone.utc),
                }},
            )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "DEGRADED",
                error="Square-off remains ambiguous; reconcile the broker order book before retrying",
            )
            return

        if prior_exit and str(prior_exit.get("status") or "").upper() in (
            "REJECTED",
            "CANCELLED",
        ):
            retry_count += 1
            prior_exit = None

        if prior_exit:
            square_off_order_id = str(prior_exit.get("order_id") or "")
            exit_quantity = int(prior_exit.get("quantity") or exit_quantity)
        else:
            if retry_count >= 3:
                await self._mark_kill_event_degraded(
                    monitor.owner_id,
                    event_key,
                    "Square-off retry limit reached after broker-confirmed rejections",
                    square_off_retry_count=retry_count,
                )
                return
            exit_tag = f"{tag_prefix}{retry_count}"
            submitted_at = datetime.now(timezone.utc)
            try:
                square_off_order_id = str(await asyncio.to_thread(
                    monitor.context["kite"].place_order,
                    variety="regular",
                    exchange=str(order.get("exchange") or ""),
                    tradingsymbol=str(order.get("tradingsymbol") or ""),
                    transaction_type="SELL",
                    quantity=exit_quantity,
                    product=str(order.get("product") or ""),
                    order_type="MARKET",
                    validity="DAY",
                    market_protection=-1,
                    tag=exit_tag,
                ))
            except Exception as exc:
                try:
                    orders = await asyncio.to_thread(monitor.context["kite"].orders)
                    prior_exit = next(
                        (row for row in orders if row.get("tag") == exit_tag),
                        None,
                    )
                except Exception:
                    prior_exit = None
                if not prior_exit:
                    # A lost acknowledgement is not proof of rejection; never blindly resubmit.
                    await self.db.order_execution_events.update_one(
                        {"event_key": event_key},
                        {"$set": {
                            "status": "ACTION_UNKNOWN",
                            "error": f"Square-off acknowledgement is ambiguous: {type(exc).__name__}",
                            "square_off_retry_count": retry_count,
                            "broker_request_submitted_at": submitted_at,
                            "updated_at": datetime.now(timezone.utc),
                        }},
                    )
                    await self._set_feature_status(
                        monitor.owner_id,
                        "kill_switch",
                        "DEGRADED",
                        error="Square-off acknowledgement is ambiguous; manual reconciliation required",
                    )
                    return
                square_off_order_id = str(prior_exit.get("order_id") or "")
            if not prior_exit:
                await self.db.order_execution_events.update_one(
                    {"event_key": event_key},
                    {"$set": {
                        "status": "EXIT_SUBMITTED",
                        "square_off_order_id": square_off_order_id,
                        "square_off_requested_quantity": exit_quantity,
                        "square_off_retry_count": retry_count,
                        "updated_at": datetime.now(timezone.utc),
                    }},
                )
        try:
            history = await asyncio.to_thread(
                monitor.context["kite"].order_history, square_off_order_id
            )
        except Exception as exc:
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {
                    "status": "EXIT_SUBMITTED",
                    "error": f"Square-off acknowledgement could not be verified: {type(exc).__name__}",
                    "square_off_order_id": square_off_order_id,
                    "square_off_requested_quantity": exit_quantity,
                    "square_off_retry_count": retry_count,
                    "updated_at": datetime.now(timezone.utc),
                }},
            )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "DEGRADED",
                error="Square-off acknowledgement could not be verified",
            )
            return
        final = history[-1] if isinstance(history, list) and history else {}
        acknowledged_at = datetime.now(timezone.utc)
        final_status = str(final.get("status") or "").upper()
        final_filled = int(final.get("filled_quantity") or 0)
        if not final or final_status in ("REJECTED", "CANCELLED"):
            await self.db.order_execution_events.update_one(
                {"event_key": event_key},
                {"$set": {
                    "status": "DEGRADED",
                    "error": str(final.get("status_message") or "Square-off was not accepted")[:300],
                    "square_off_order_id": square_off_order_id,
                    "square_off_requested_quantity": exit_quantity,
                    "square_off_execution_quantity": final_filled,
                    "square_off_retry_count": retry_count + 1,
                    "updated_at": datetime.now(timezone.utc),
                }},
            )
            if unresolved_exit:
                await self.db.order_execution_events.update_one(
                    {"event_key": unresolved_exit["event_key"]},
                    {"$set": {
                        "status": "DEGRADED",
                        "error": str(final.get("status_message") or "Square-off was not accepted")[:300],
                        "reconciled_at": acknowledged_at,
                    }},
                )
            await self._set_feature_status(
                monitor.owner_id,
                "kill_switch",
                "DEGRADED",
                error=str(final.get("status_message") or "Square-off was not accepted"),
            )
            return
        result_status = "EXIT_SUBMITTED" if final_filled < exit_quantity else "SQUARED_OFF"
        await self.db.order_execution_events.update_one(
            {"event_key": event_key},
            {"$set": {
                "status": result_status,
                "filled_quantity": filled,
                "remaining_quantity": int(current_order.get("pending_quantity") or 0),
                "cancellation_status": str(current_order.get("status") or "NOT_REQUIRED"),
                "square_off_order_id": square_off_order_id,
                "square_off_requested_quantity": exit_quantity,
                "square_off_execution_quantity": final_filled,
                "square_off_retry_count": retry_count,
                "broker_acknowledged_at": acknowledged_at,
                "reconciled_at": acknowledged_at,
                "execution_average_price": final.get("average_price"),
                "updated_at": datetime.now(timezone.utc),
                "latency_ms": round((time.monotonic() - float(event.get("_started_mono") or time.monotonic())) * 1000, 2),
            }},
        )
        if unresolved_exit:
            await self.db.order_execution_events.update_one(
                {"event_key": unresolved_exit["event_key"]},
                {"$set": {
                    "status": result_status,
                    "square_off_order_id": square_off_order_id,
                    "square_off_requested_quantity": exit_quantity,
                    "square_off_execution_quantity": final_filled,
                    "reconciled_at": acknowledged_at,
                    "error": None,
                }},
            )
        await self._set_feature_status(
            monitor.owner_id,
            "kill_switch",
            "ACTIVE" if final_filled == exit_quantity else "DEGRADED",
            last_event_at=datetime.now(timezone.utc),
            last_action="Near-ATM BUY cancelled and exit order verified",
            error=None if final_filled == exit_quantity else "Square-off fill is incomplete",
        )
        await self._publish(
            monitor.owner_id,
            {"type": "order_event", "feature": "kill_switch", "event_key": event_key},
        )

    async def _reconcile_auto_rm(
        self,
        monitor: _AccountMonitor,
        positions: list[dict],
        trades: list[dict],
        orders: list[dict],
        global_settings: Mapping[str, Any],
    ) -> None:
        settings = monitor.account_settings["auto_rm"]
        if not settings["enabled"]:
            return
        instruments = self._instrument_map()
        protections = await self.db.order_execution_protections.find(
            {"owner_id": monitor.owner_id}, {"_id": 0}
        ).to_list(length=500)
        by_key = {
            (row.get("tradingsymbol"), row.get("product")): row for row in protections
        }
        summaries = []
        desired_keys = set()
        live = settings["mode"] == "live" and self.live_gate(global_settings, monitor.role)
        activation = await self.db.order_execution_accounts.find_one(
            {"owner_id": monitor.owner_id},
            {"auto_rm_activated_at": 1},
        )
        activated_at = activation.get("auto_rm_activated_at") if activation else None
        for position in positions:
            exchange = str(position.get("exchange") or "").upper()
            symbol = str(position.get("tradingsymbol") or "").upper()
            product = str(position.get("product") or "")
            instrument = instruments.get((exchange, symbol))
            contract = recognized_index_option(instrument or {}, self.index_config_provider())
            if not contract:
                try:
                    quantity = int(float(position.get("quantity") or 0))
                except (TypeError, ValueError):
                    quantity = 0
                is_candidate_short = (
                    quantity < 0
                    and exchange in settings["eligible_exchanges"]
                    and symbol.endswith(("CE", "PE"))
                )
                if is_candidate_short:
                    instrument, metadata_error = await self._refresh_account_instrument(
                        monitor, exchange, symbol, instrument
                    )
                    contract = recognized_index_option(
                        instrument or {}, self.index_config_provider()
                    )
                else:
                    metadata_error = None
                if not contract:
                    # Keep unresolved contracts visible; never infer strike data from a symbol.
                    if is_candidate_short:
                        error = metadata_error or (
                            "Kite instrument metadata is incomplete or does not match the "
                            "configured index; no protection action was taken"
                        )
                        summaries.append({
                            "tradingsymbol": symbol,
                            "exchange": exchange,
                            "product": product,
                            "quantity": abs(quantity),
                            "status": "DEGRADED",
                            "error": error,
                        })
                    continue
            if not is_eligible_short_option(position, contract, settings):
                continue
            quantity = abs(int(float(position.get("quantity") or 0)))
            if not quantity:
                continue
            position_summary = {
                "tradingsymbol": symbol,
                "exchange": exchange,
                "product": product,
                "quantity": quantity,
                "strike": contract["strike"],
                "option_type": contract["option_type"],
                "expiry": str(contract["expiry"]),
            }
            average_price = float(position.get("average_price") or 0)
            if not math.isfinite(average_price) or average_price <= 0:
                summaries.append({
                    **position_summary,
                    "status": "DEGRADED",
                    "error": "Broker average sell price is unavailable",
                })
                continue
            key = (symbol, product)
            desired_keys.add(key)
            mapping = by_key.get(key)
            if not mapping and not settings["adopt_existing_positions"]:
                is_new = self._has_sell_since(
                    trades, exchange, symbol, product, activated_at
                )
                if not is_new:
                    summaries.append({
                        **position_summary,
                        "status": "NOT_ADOPTED",
                    })
                    continue
            elif mapping and mapping.get("status") == "NOT_ADOPTED":
                if not self._has_sell_since(trades, exchange, symbol, product, activated_at):
                    summaries.append({
                        **position_summary,
                        "status": "NOT_ADOPTED",
                    })
                    continue

            tick = float((instrument or {}).get("tick_size") or 0)
            try:
                trigger, limit = protective_prices(
                    average_price,
                    settings["multiplier"],
                    settings["additional_premium"],
                    tick,
                    settings["limit_offset_ticks"],
                )
            except ValueError as exc:
                summaries.append({
                    "tradingsymbol": symbol,
                    "quantity": quantity,
                    "status": "DEGRADED",
                    "error": str(exc),
                })
                continue
            tag = protective_order_tag(monitor.owner_id, symbol, product)
            existing_order = self._find_protective_order(
                orders, mapping, tag, symbol, exchange
            )
            if (
                existing_order is None
                and mapping
                and mapping.get("broker_order_id")
            ):
                try:
                    history = await asyncio.to_thread(
                        monitor.context["kite"].order_history,
                        str(mapping["broker_order_id"]),
                    )
                except Exception as exc:
                    summaries.append({
                        **position_summary,
                        "average_sell_price": average_price,
                        "status": "DEGRADED",
                        "error": (
                            "Mapped protective order is missing from today's order book "
                            f"and its broker history is unavailable: {type(exc).__name__}"
                        ),
                    })
                    continue
                if isinstance(history, list) and history:
                    existing_order = dict(history[-1])
            if (
                mapping
                and mapping.get("status") == "PAUSED_BY_USER"
            ):
                summaries.append({
                    **position_summary,
                    "average_sell_price": average_price,
                    "trigger_price": mapping.get("trigger_price"),
                    "limit_price": mapping.get("limit_price"),
                    "protective_order_id": mapping.get("broker_order_id"),
                    "status": "PAUSED_BY_USER",
                    "error": (
                        "Protective stop was cancelled manually; resume protection "
                        "explicitly or close this position"
                    ),
                })
                continue
            mapping_status = str((mapping or {}).get("status") or "")
            if (
                existing_order
                and str(existing_order.get("status") or "").upper() == "CANCELLED"
                and not (mapping or {}).get("replacement_pending")
                and mapping_status not in ("CLOSED", "NOT_ADOPTED", "REARM_REQUESTED")
            ):
                # Treat user cancellation as intent to pause, not a retryable broker failure.
                cancelled_order_id = str(existing_order.get("order_id") or "")
                await self._store_protection(
                    monitor.owner_id,
                    symbol,
                    product,
                    {
                        "exchange": exchange,
                        "order_tag": tag,
                        "broker_order_id": cancelled_order_id,
                        "status": "PAUSED_BY_USER",
                        "replacement_pending": False,
                        "suppressed_by_user_at": datetime.now(timezone.utc),
                        "error": "Protective stop cancelled manually; automatic replacement paused",
                        "updated_at": datetime.now(timezone.utc),
                    },
                )
                await self._record_event(
                    monitor.owner_id,
                    "auto_rm",
                    f"auto-rm-manual-cancel:{monitor.owner_id}:{symbol}:{product}:{cancelled_order_id}",
                    {
                        "event_type": "protection_paused_by_user",
                        "trading_symbol": symbol,
                        "product": product,
                        "broker_order_id": cancelled_order_id,
                        "status": "PAUSED_BY_USER",
                        "created_at": datetime.now(timezone.utc),
                    },
                )
                summaries.append({
                    **position_summary,
                    "average_sell_price": average_price,
                    "trigger_price": mapping.get("trigger_price") if mapping else None,
                    "limit_price": mapping.get("limit_price") if mapping else None,
                    "protective_order_id": cancelled_order_id,
                    "status": "PAUSED_BY_USER",
                    "error": (
                        "Protective stop was cancelled manually; resume protection "
                        "explicitly or close this position"
                    ),
                })
                continue
            if not live:
                await self._store_protection(
                    monitor.owner_id,
                    symbol,
                    product,
                    {
                        "exchange": exchange,
                        "quantity": quantity,
                        "average_sell_price": average_price,
                        "trigger_price": trigger,
                        "limit_price": limit,
                        "order_tag": tag,
                        "status": "MONITORING",
                        "broker_order_id": (existing_order or {}).get("order_id"),
                        "replacement_pending": False,
                        "updated_at": datetime.now(timezone.utc),
                    },
                )
                summaries.append({
                    **position_summary,
                    "average_sell_price": average_price,
                    "trigger_price": trigger,
                    "limit_price": limit,
                    "protective_order_id": (existing_order or {}).get("order_id"),
                    "pending_stop_quantity": int(
                        (existing_order or {}).get("pending_quantity") or 0
                    ),
                    "status": "MONITORING",
                })
                continue
            result = await self._ensure_protective_order(
                monitor,
                position,
                quantity,
                average_price,
                trigger,
                limit,
                tag,
                existing_order,
                mapping,
                settings,
            )
            summaries.append({
                **position_summary,
                "average_sell_price": average_price,
                "trigger_price": trigger,
                "limit_price": limit,
                "protective_order_id": result.get("broker_order_id")
                or (existing_order or {}).get("order_id")
                or (mapping or {}).get("broker_order_id"),
                "pending_stop_quantity": result.get("quantity")
                or int((existing_order or {}).get("pending_quantity") or 0),
                "status": result["status"],
                **({"error": result["error"]} if result.get("error") else {}),
            })

        for key, mapping in by_key.items():
            if key in desired_keys or mapping.get("status") in ("CLOSED", "NOT_ADOPTED"):
                continue
            mapped_position = next(
                (
                    row for row in positions
                    if (
                        not mapping.get("exchange")
                        or str(row.get("exchange") or "").upper()
                        == str(mapping.get("exchange") or "").upper()
                    )
                    and str(row.get("tradingsymbol") or "").upper()
                    == str(mapping.get("tradingsymbol") or "").upper()
                    and str(row.get("product") or "")
                    == str(mapping.get("product") or "")
                ),
                None,
            )
            try:
                mapped_quantity = float((mapped_position or {}).get("quantity") or 0)
            except (TypeError, ValueError):
                mapped_quantity = math.nan
            error = (
                "A mapped protective BUY no longer corresponds to a net short; "
                "manual position review is required"
            )
            if not math.isfinite(mapped_quantity):
                await self._store_protection_degraded(
                    monitor.owner_id,
                    str(mapping.get("tradingsymbol") or ""),
                    str(mapping.get("product") or ""),
                    mapping,
                    str(mapping.get("order_tag") or ""),
                    "Mapped broker position quantity is unavailable",
                    str(mapping.get("broker_order_id") or ""),
                )
                summaries.append({
                    "tradingsymbol": mapping.get("tradingsymbol"),
                    "status": "DEGRADED",
                    "error": "Mapped broker position quantity is unavailable",
                })
                continue
            order = self._find_protective_order(
                orders,
                mapping,
                mapping.get("order_tag"),
                mapping.get("tradingsymbol"),
                mapping.get("exchange"),
            )
            if mapped_quantity < 0:
                if order and int(order.get("pending_quantity") or 0) > 0:
                    summaries.append({
                        "tradingsymbol": mapping.get("tradingsymbol"),
                        "quantity": int(abs(mapped_quantity)),
                        "status": "PROTECTED",
                    })
                    continue
                await self._store_protection_degraded(
                    monitor.owner_id,
                    str(mapping.get("tradingsymbol") or ""),
                    str(mapping.get("product") or ""),
                    mapping,
                    str(mapping.get("order_tag") or ""),
                    "A net short remains without a confirmed protective order",
                    str(mapping.get("broker_order_id") or ""),
                )
                summaries.append({
                    "tradingsymbol": mapping.get("tradingsymbol"),
                    "status": "DEGRADED",
                    "error": "A net short remains without a confirmed protective order",
                })
                continue
            if order and int(order.get("pending_quantity") or 0) > 0:
                try:
                    await asyncio.to_thread(
                        monitor.context["kite"].cancel_order,
                        variety=str(order.get("variety") or "regular"),
                        order_id=str(order.get("order_id")),
                    )
                    latest = await asyncio.to_thread(monitor.context["kite"].orders)
                except Exception as exc:
                    summaries.append({
                        "tradingsymbol": mapping.get("tradingsymbol"),
                        "status": "DEGRADED",
                        "error": f"Closed-position SL cancellation failed: {type(exc).__name__}",
                    })
                    continue
                cancelled = next(
                    (row for row in latest if str(row.get("order_id")) == str(order.get("order_id"))),
                    {},
                )
                if str(cancelled.get("status") or "").upper() != "CANCELLED":
                    summaries.append({
                        "tradingsymbol": mapping.get("tradingsymbol"),
                        "status": "DEGRADED",
                        "error": "Broker has not confirmed protective-order cancellation",
                    })
                    continue
            if mapped_quantity > 0:
                await self._store_protection_degraded(
                    monitor.owner_id,
                    str(mapping.get("tradingsymbol") or ""),
                    str(mapping.get("product") or ""),
                    mapping,
                    str(mapping.get("order_tag") or ""),
                    error,
                    str(mapping.get("broker_order_id") or ""),
                )
                summaries.append({
                    "tradingsymbol": mapping.get("tradingsymbol"),
                    "status": "DEGRADED",
                    "error": error,
                })
                continue
            await self._store_protection(
                monitor.owner_id,
                str(mapping.get("tradingsymbol") or ""),
                str(mapping.get("product") or ""),
                {
                    "status": "CLOSED",
                    "quantity": 0,
                    "updated_at": datetime.now(timezone.utc),
                },
            )

        statuses = {row["status"] for row in summaries}
        feature_status = (
            "ACTIVE"
            if live
            else "DEGRADED"
            if settings["mode"] == "live"
            else "MONITORING"
        )
        if live and statuses.intersection(
            {"DEGRADED", "REJECTED", "PAUSED_BY_USER", "DEFERRED"}
        ):
            feature_status = "DEGRADED"
        pending_sell_orders = self._pending_short_sell_orders(
            orders, instruments, settings
        )
        reconciled_at = datetime.now(timezone.utc)
        for summary in summaries:
            symbol = str(summary.get("tradingsymbol") or "").upper()
            if not symbol:
                continue
            result_status = str(summary.get("status") or "UNKNOWN").upper()
            detail = summary.get("error")
            if not detail:
                detail = (
                    "Protective stop confirmed by Kite"
                    if result_status == "PROTECTED"
                    else "Monitor-only; no broker order was submitted"
                    if result_status == "MONITORING"
                    else f"Reconciliation result: {result_status}"
                )
            await self._record_attempt(
                monitor.owner_id,
                "auto_rm",
                (
                    f"position:{summary.get('exchange') or ''}:"
                    f"{symbol}:{summary.get('product') or ''}"
                ),
                {
                    "event_type": "auto_rm_attempt",
                    "stage": "position_reconciliation",
                    "status": result_status,
                    "tradingsymbol": symbol,
                    "exchange": summary.get("exchange"),
                    "product": summary.get("product"),
                    "quantity": summary.get("quantity"),
                    "broker_order_id": summary.get("protective_order_id"),
                    "error": _sanitize_audit_detail(detail),
                    "checks": [{
                        "name": "protective_order_state",
                        "passed": result_status == "PROTECTED",
                        "result": (
                            "PASS"
                            if result_status == "PROTECTED"
                            else "FAIL"
                            if result_status in ("DEGRADED", "REJECTED")
                            else "INFO"
                        ),
                        "detail": result_status,
                    }],
                    "last_action": (
                        "Protective stop confirmed"
                        if result_status == "PROTECTED"
                        else "No protective stop action confirmed"
                    ),
                    "created_at": reconciled_at,
                },
            )
        await self.db.order_execution_states.update_one(
            {"owner_id": monitor.owner_id},
            {"$set": {
                "features.auto_rm.positions": summaries,
                "features.auto_rm.protected_positions": sum(
                    row["status"] == "PROTECTED" for row in summaries
                ),
                "features.auto_rm.pending_stop_orders": sum(
                    row["status"] in ("PROTECTED", "PENDING") for row in summaries
                ),
                "features.auto_rm.pending_sell_orders": pending_sell_orders,
                "features.auto_rm.rejected_stop_orders": sum(
                    row["status"] == "REJECTED" for row in summaries
                ),
                "features.auto_rm.protection_status": feature_status,
                "features.auto_rm.last_event_at": reconciled_at,
                "features.auto_rm.last_reconciled_at": reconciled_at,
            }},
            upsert=True,
        )
        await self._publish(
            monitor.owner_id,
            {"type": "status", "feature": "auto_rm", "status": feature_status},
        )

    async def _store_protection_degraded(
        self,
        owner_id: str,
        symbol: str,
        product: str,
        mapping: dict | None,
        tag: str,
        error: str,
        broker_order_id: str,
    ) -> dict[str, Any]:
        await self._store_protection(
            owner_id,
            symbol,
            product,
            {
                "order_tag": tag,
                "broker_order_id": broker_order_id or (mapping or {}).get("broker_order_id"),
                "status": "DEGRADED",
                "retry_count": int((mapping or {}).get("retry_count") or 0),
                "error": error[:300],
                "updated_at": datetime.now(timezone.utc),
            },
        )
        await self._record_event(
            owner_id,
            "auto_rm",
            f"auto-rm-reconcile:{owner_id}:{symbol}:{product}:{broker_order_id or 'unknown'}",
            {
                "event_type": "protection_reconciliation_failed",
                "trading_symbol": symbol,
                "product": product,
                "broker_order_id": broker_order_id or None,
                "status": "DEGRADED",
                "error": error[:300],
                "created_at": datetime.now(timezone.utc),
            },
        )
        return {"status": "DEGRADED", "error": error[:300]}

    async def _refresh_position_after_stop_change(
        self,
        monitor: _AccountMonitor,
        position: Mapping[str, Any],
        changed_order: Mapping[str, Any],
        settings: Mapping[str, Any],
        mapping: dict | None,
        tag: str,
    ) -> dict[str, Any]:
        symbol = str(position.get("tradingsymbol") or "")
        exchange = str(position.get("exchange") or "")
        product = str(position.get("product") or "")
        order_id = str(changed_order.get("order_id") or "")
        try:
            positions_payload = await asyncio.to_thread(monitor.context["kite"].positions)
            trades = await asyncio.to_thread(monitor.context["kite"].trades)
        except Exception as exc:
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                f"Post-stop position reconciliation failed: {type(exc).__name__}", order_id,
            )
        if (
            not isinstance(positions_payload, Mapping)
            or not isinstance(positions_payload.get("net"), list)
            or not isinstance(trades, list)
        ):
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                "Post-stop broker positions or trades are malformed", order_id,
            )

        try:
            reported_filled = int(changed_order.get("filled_quantity") or 0)
            confirmed_filled = sum(
                int(trade.get("quantity") or 0)
                for trade in trades
                if str(trade.get("order_id") or "") == order_id
                and str(trade.get("transaction_type") or "").upper() == "BUY"
            )
        except (TypeError, ValueError):
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                "Protective-order fills could not be reconciled", order_id,
            )
        if confirmed_filled < reported_filled:
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                "Protective-order fills are not yet reflected in broker trades", order_id,
            )

        matching_positions = [
            row for row in positions_payload["net"]
            if str(row.get("exchange") or "").upper() == exchange.upper()
            and str(row.get("tradingsymbol") or "").upper() == symbol.upper()
            and str(row.get("product") or "") == product
        ]
        if len(matching_positions) > 1:
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                "Broker returned duplicate matching option positions", order_id,
            )
        current_position = matching_positions[0] if matching_positions else None
        try:
            current_quantity = float((current_position or {}).get("quantity") or 0)
        except (TypeError, ValueError):
            current_quantity = math.nan
        if not math.isfinite(current_quantity):
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                "Post-stop broker position quantity is invalid", order_id,
            )
        if current_quantity == 0:
            await self._store_protection(
                monitor.owner_id,
                symbol,
                product,
                {
                    "quantity": 0,
                    "broker_order_id": order_id,
                    "order_tag": tag,
                    "status": "CLOSED",
                    "replacement_pending": False,
                    "suppressed_by_user_at": None,
                    "error": None,
                    "updated_at": datetime.now(timezone.utc),
                },
            )
            return {"status": "CLOSED"}
        if current_quantity > 0 or current_quantity != int(current_quantity):
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                "Post-stop reconciliation found a non-short or fractional position", order_id,
            )

        try:
            average_price = float((current_position or {}).get("average_price") or 0)
            instrument = self._instrument_for(exchange, symbol)
            tick_size = float((instrument or {}).get("tick_size") or 0)
        except (TypeError, ValueError):
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                "Updated average price or tick size is invalid", order_id,
            )
        try:
            trigger, limit = protective_prices(
                average_price,
                float(settings["multiplier"]),
                float(settings["additional_premium"]),
                tick_size,
                int(settings["limit_offset_ticks"]),
            )
        except (KeyError, TypeError, ValueError) as exc:
            return await self._store_protection_degraded(
                monitor.owner_id, symbol, product, mapping, tag,
                f"Updated protective price could not be calculated: {type(exc).__name__}",
                order_id,
            )
        return {
            "status": "READY",
            "position": current_position,
            "quantity": int(abs(current_quantity)),
            "average_price": average_price,
            "trigger": trigger,
            "limit": limit,
        }

    async def _ensure_protective_order(
        self,
        monitor: _AccountMonitor,
        position: Mapping[str, Any],
        quantity: int,
        average_price: float,
        trigger: float,
        limit: float,
        tag: str,
        existing: dict | None,
        mapping: dict | None,
        settings: Mapping[str, Any],
    ) -> dict[str, Any]:
        symbol = str(position.get("tradingsymbol") or "")
        exchange = str(position.get("exchange") or "")
        product = str(position.get("product") or "")
        retry_count = int((mapping or {}).get("retry_count") or 0)
        changed_order: Mapping[str, Any] | None = None
        mapping_status = str((mapping or {}).get("status") or "")
        if mapping_status == "PAUSED_BY_USER":
            return {
                "status": "PAUSED_BY_USER",
                "error": "Protective stop was cancelled manually; resume protection explicitly",
            }
        if (
            (
                mapping_status in ("SUBMITTING", "ACTION_UNKNOWN", "REARM_REQUESTED")
                or (mapping or {}).get("replacement_pending")
            )
            and existing is None
        ):
            return {
                "status": "DEGRADED",
                "error": "A prior protective-order submission is unresolved",
            }
        if (
            mapping_status == "PROTECTED"
            and (mapping or {}).get("broker_order_id")
            and existing is None
        ):
            return {
                "status": "DEGRADED",
                "error": "Mapped protective order is missing from broker order history",
            }
        if existing and str(existing.get("status") or "").upper() in (
            "REJECTED",
            "CANCELLED",
            "COMPLETE",
            "EXPIRED",
        ):
            existing_status = str(existing.get("status") or "").upper()
            if (
                existing_status == "CANCELLED"
                and not (mapping or {}).get("replacement_pending")
                and mapping_status not in (
                    "CLOSED", "NOT_ADOPTED", "REARM_REQUESTED"
                )
            ):
                return {
                    "status": "PAUSED_BY_USER",
                    "error": "Protective stop was cancelled manually; resume protection explicitly",
                }
            if (
                existing_status == "REJECTED"
                and settings.get("rejection_behavior") == "stop_new_protection"
            ):
                return {
                    "status": "REJECTED",
                    "error": "Admin policy stops replacement after a protective-order rejection",
                }
            if existing_status in ("REJECTED", "CANCELLED"):
                retry_count += 1
            changed_order = existing
            existing = None
        if existing:
            remaining = int(existing.get("pending_quantity") or 0)
            same_trigger = abs(float(existing.get("trigger_price") or 0) - trigger) < 1e-8
            if remaining == quantity and same_trigger and str(existing.get("status", "")).upper() in (
                "OPEN", "TRIGGER PENDING"
            ):
                await self._store_protection(
                    monitor.owner_id,
                    symbol,
                    product,
                    {
                        "quantity": quantity,
                        "exchange": exchange,
                        "average_sell_price": average_price,
                        "trigger_price": trigger,
                        "limit_price": limit,
                        "order_tag": tag,
                        "broker_order_id": existing.get("order_id"),
                        "status": "PROTECTED",
                        "retry_count": int((mapping or {}).get("retry_count") or 0),
                        "replacement_pending": False,
                        "updated_at": datetime.now(timezone.utc),
                    },
                )
                return {
                    "status": "PROTECTED",
                    "broker_order_id": str(existing.get("order_id") or ""),
                    "quantity": quantity,
                }
            if not self.order_session_open_provider():
                # DAY stops can only be placed or resized during the NSE F&O session.
                await self._store_protection(
                    monitor.owner_id,
                    symbol,
                    product,
                    {
                        "quantity": quantity,
                        "exchange": exchange,
                        "average_sell_price": average_price,
                        "trigger_price": trigger,
                        "limit_price": limit,
                        "order_tag": tag,
                        "broker_order_id": existing.get("order_id"),
                        "status": "DEFERRED",
                        "replacement_pending": False,
                        "updated_at": datetime.now(timezone.utc),
                    },
                )
                return {
                    "status": "DEFERRED",
                    "error": "NSE F&O is closed; the existing stop was left unchanged",
                    "broker_order_id": str(existing.get("order_id") or ""),
                    "quantity": remaining,
                }
            await self._store_protection(
                monitor.owner_id,
                symbol,
                product,
                {
                    "quantity": quantity,
                    "exchange": exchange,
                    "average_sell_price": average_price,
                    "trigger_price": trigger,
                    "limit_price": limit,
                    "order_tag": tag,
                    "broker_order_id": str(existing.get("order_id") or ""),
                    "status": "RESIZING",
                    "replacement_pending": True,
                    "updated_at": datetime.now(timezone.utc),
                },
            )
            try:
                await asyncio.to_thread(
                    monitor.context["kite"].cancel_order,
                    variety=str(existing.get("variety") or "regular"),
                    order_id=str(existing.get("order_id")),
                )
                latest = await asyncio.to_thread(monitor.context["kite"].orders)
            except Exception as exc:
                return await self._store_protection_failure(
                    monitor.owner_id, symbol, product, mapping, tag, type(exc).__name__
                )
            cancelled = next(
                (row for row in latest if str(row.get("order_id")) == str(existing.get("order_id"))),
                {},
            )
            if str(cancelled.get("status") or "").upper() != "CANCELLED":
                return await self._store_protection_failure(
                    monitor.owner_id,
                    symbol,
                    product,
                    mapping,
                    tag,
                    "Broker has not confirmed protective-order cancellation",
                )
            changed_order = cancelled
        if changed_order:
            changed_order_id = str(changed_order.get("order_id") or "")
            await self._store_protection(
                monitor.owner_id,
                symbol,
                product,
                {
                    "quantity": quantity,
                    "exchange": exchange,
                    "average_sell_price": average_price,
                    "trigger_price": trigger,
                    "limit_price": limit,
                    "order_tag": tag,
                    "broker_order_id": changed_order_id,
                    "status": "RECONCILING",
                    "replacement_pending": True,
                    "updated_at": datetime.now(timezone.utc),
                },
            )
            # Cancellation can race with fills; replacement sizing uses a fresh broker snapshot.
            refreshed = await self._refresh_position_after_stop_change(
                monitor, position, changed_order, settings, mapping, tag
            )
            if refreshed.get("status") != "READY":
                return refreshed
            refreshed_position = refreshed.get("position")
            if not isinstance(refreshed_position, Mapping):
                return await self._store_protection_degraded(
                    monitor.owner_id,
                    symbol,
                    product,
                    mapping,
                    tag,
                    "Post-stop position reconciliation returned no position",
                    changed_order_id,
                )
            position = refreshed_position
            quantity = int(refreshed["quantity"])
            average_price = float(refreshed["average_price"])
            trigger = float(refreshed["trigger"])
            limit = float(refreshed["limit"])
        if not self.order_session_open_provider():
            await self._store_protection(
                monitor.owner_id,
                symbol,
                product,
                {
                    "quantity": quantity,
                    "exchange": exchange,
                    "average_sell_price": average_price,
                    "trigger_price": trigger,
                    "limit_price": limit,
                    "order_tag": tag,
                    "broker_order_id": (
                        str(changed_order.get("order_id") or "")
                        if changed_order
                        else (mapping or {}).get("broker_order_id")
                    ),
                    "status": "DEFERRED",
                    "replacement_pending": False,
                    "updated_at": datetime.now(timezone.utc),
                },
            )
            return {
                "status": "DEFERRED",
                "error": "NSE F&O is closed; protective-order changes wait for the next session",
                "broker_order_id": (
                    str(changed_order.get("order_id") or "")
                    if changed_order
                    else (mapping or {}).get("broker_order_id")
                ),
                "quantity": quantity,
            }
        failure_mapping = {**(mapping or {}), "retry_count": retry_count}
        if retry_count >= 3:
            return {
                "status": "REJECTED",
                "error": "Protective-order retry limit reached",
            }
        submitted_at = datetime.now(timezone.utc)
        await self._store_protection(
            monitor.owner_id,
            symbol,
            product,
            {
                "quantity": quantity,
                "exchange": exchange,
                "average_sell_price": average_price,
                "trigger_price": trigger,
                "limit_price": limit,
                "order_tag": tag,
                "status": "SUBMITTING",
                "retry_count": retry_count,
                "replacement_pending": False,
                "broker_request_submitted_at": submitted_at,
                "updated_at": submitted_at,
            },
        )
        try:
            order_id = await asyncio.to_thread(
                monitor.context["kite"].place_order,
                variety="regular",
                exchange=exchange,
                tradingsymbol=symbol,
                transaction_type="BUY",
                quantity=quantity,
                product=product,
                order_type="SL",
                price=limit,
                trigger_price=trigger,
                validity="DAY",
                tag=tag,
            )
        except Exception as exc:
            # Keep ambiguous broker submissions unresolved until order-book reconciliation.
            return await self._store_protection_uncertain(
                monitor.owner_id,
                symbol,
                product,
                quantity,
                exchange,
                trigger,
                limit,
                tag,
                type(exc).__name__,
            )
        try:
            history = await asyncio.to_thread(
                monitor.context["kite"].order_history, str(order_id)
            )
        except Exception as exc:
            return await self._store_protection_uncertain(
                monitor.owner_id,
                symbol,
                product,
                quantity,
                exchange,
                trigger,
                limit,
                tag,
                type(exc).__name__,
                broker_order_id=str(order_id),
            )
        latest = history[-1] if isinstance(history, list) and history else {}
        status = str(latest.get("status") or "").upper()
        if status in ("REJECTED", "CANCELLED"):
            return await self._store_protection_failure(
                monitor.owner_id,
                symbol,
                product,
                failure_mapping,
                tag,
                str(latest.get("status_message") or "Broker did not accept the protective order"),
                broker_order_id=str(order_id),
            )
        if status not in ("OPEN", "TRIGGER PENDING"):
            return await self._store_protection_uncertain(
                monitor.owner_id,
                symbol,
                product,
                quantity,
                exchange,
                trigger,
                limit,
                tag,
                f"Broker returned an unverified protective-order state: {status or 'UNKNOWN'}",
                broker_order_id=str(order_id),
            )
        await self._store_protection(
            monitor.owner_id,
            symbol,
            product,
            {
                "quantity": quantity,
                "exchange": exchange,
                "average_sell_price": average_price,
                "trigger_price": trigger,
                "limit_price": limit,
                "order_tag": tag,
                "broker_order_id": str(order_id),
                "status": "PROTECTED",
                "retry_count": retry_count,
                "replacement_pending": False,
                "broker_acknowledged_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
            },
        )
        return {
            "status": "PROTECTED",
            "broker_order_id": str(order_id),
            "quantity": quantity,
        }

    async def _store_protection_uncertain(
        self,
        owner_id: str,
        symbol: str,
        product: str,
        quantity: int,
        exchange: str,
        trigger: float,
        limit: float,
        tag: str,
        error: str,
        broker_order_id: str | None = None,
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        await self._store_protection(
            owner_id,
            symbol,
            product,
            {
                "quantity": quantity,
                "exchange": exchange,
                "trigger_price": trigger,
                "limit_price": limit,
                "order_tag": tag,
                "broker_order_id": broker_order_id,
                "status": "ACTION_UNKNOWN",
                "error": error[:300],
                "updated_at": now,
            },
        )
        await self._record_event(
            owner_id,
            "auto_rm",
            f"auto-rm-unknown:{owner_id}:{symbol}:{product}",
            {
                "event_type": "protective_order_state_unknown",
                "trading_symbol": symbol,
                "product": product,
                "broker_order_id": broker_order_id,
                "status": "ACTION_UNKNOWN",
                "error": error[:300],
                "created_at": now,
            },
        )
        return {"status": "DEGRADED", "error": error[:300]}

    async def _store_protection_failure(
        self,
        owner_id: str,
        symbol: str,
        product: str,
        mapping: dict | None,
        tag: str,
        error: str,
        broker_order_id: str | None = None,
    ) -> dict[str, Any]:
        attempts = int((mapping or {}).get("retry_count") or 0) + 1
        await self._store_protection(
            owner_id,
            symbol,
            product,
            {
                "order_tag": tag,
                "broker_order_id": broker_order_id or (mapping or {}).get("broker_order_id"),
                "status": "REJECTED",
                "retry_count": attempts,
                "error": error[:300],
                "updated_at": datetime.now(timezone.utc),
            },
        )
        await self._record_event(
            owner_id,
            "auto_rm",
            f"auto-rm:{owner_id}:{symbol}:{product}:{attempts}",
            {
                "event_type": "protective_order_failed",
                "trading_symbol": symbol,
                "product": product,
                "status": "REJECTED",
                "error": error[:300],
                "created_at": datetime.now(timezone.utc),
            },
        )
        return {"status": "REJECTED", "error": error[:300]}

    async def _store_protection(
        self, owner_id: str, symbol: str, product: str, values: Mapping[str, Any]
    ) -> None:
        await self.db.order_execution_protections.update_one(
            {
                "owner_id": owner_id,
                "tradingsymbol": symbol,
                "product": product,
            },
            {"$set": {
                "owner_id": owner_id,
                "tradingsymbol": symbol,
                "product": product,
                **dict(values),
            }},
            upsert=True,
        )

    def _pending_short_sell_orders(
        self,
        orders: list[dict],
        instruments: Mapping[tuple[str, str], Mapping[str, Any]],
        settings: Mapping[str, Any],
    ) -> list[dict[str, Any]]:
        pending = []
        for order in orders:
            if str(order.get("transaction_type") or "").upper() != "SELL":
                continue
            try:
                pending_quantity = int(order.get("pending_quantity") or 0)
                quantity = int(order.get("quantity") or 0)
                filled_quantity = int(order.get("filled_quantity") or 0)
            except (TypeError, ValueError):
                continue
            if pending_quantity <= 0:
                continue
            exchange = str(order.get("exchange") or "").upper()
            symbol = str(order.get("tradingsymbol") or "").upper()
            instrument = instruments.get((exchange, symbol))
            contract = recognized_index_option(
                instrument or {}, self.index_config_provider()
            )
            if (
                not contract
                or exchange not in settings["eligible_exchanges"]
                or contract["segment"] not in settings["segments"]
                or contract["option_type"] not in settings["option_types"]
            ):
                continue
            pending.append({
                "order_id": str(order.get("order_id") or ""),
                "tradingsymbol": symbol,
                "exchange": exchange,
                "product": str(order.get("product") or ""),
                "index": contract["index"],
                "strike": contract["strike"],
                "option_type": contract["option_type"],
                "expiry": str(contract["expiry"]),
                "quantity": quantity,
                "filled_quantity": filled_quantity,
                "pending_quantity": pending_quantity,
                "status": str(order.get("status") or ""),
            })
        return pending

    def _find_protective_order(
        self,
        orders: list[dict],
        mapping: dict | None,
        tag: str | None,
        symbol: str | None,
        exchange: str | None,
    ) -> dict | None:
        broker_id = str((mapping or {}).get("broker_order_id") or "")
        if broker_id:
            mapped_order = next(
                (order for order in orders if str(order.get("order_id")) == broker_id),
                None,
            )
            if mapped_order:
                return mapped_order
        matching_orders = []
        for order in orders:
            if (
                tag
                and order.get("tag") == tag
                and str(order.get("tradingsymbol") or "") == str(symbol or "")
                and str(order.get("exchange") or "") == str(exchange or "")
                and str(order.get("transaction_type") or "").upper() == "BUY"
                and str(order.get("order_type") or "").upper() == "SL"
            ):
                matching_orders.append(order)
        if not matching_orders:
            return None
        return next(
            (
                order for order in matching_orders
                if str(order.get("status") or "").upper()
                in ("OPEN", "TRIGGER PENDING")
            ),
            matching_orders[0],
        )

    def _instrument_map(self) -> dict[tuple[str, str], dict[str, Any]]:
        now = time.monotonic()
        cached = self._instrument_map_cache
        if cached and now - cached[0] < INSTRUMENT_MAP_CACHE_SECONDS:
            return cached[1]
        # Reconciliation runs frequently; avoid converting the full Kite dump on every pass.
        instruments = {
            (
                str(row.get("exchange") or "").upper(),
                str(row.get("tradingsymbol") or "").upper(),
            ): row
            for row in self.instrument_provider()
            if row.get("exchange") and row.get("tradingsymbol")
        }
        self._instrument_map_cache = (now, instruments)
        return instruments

    def _instrument_for(self, exchange: str, symbol: str) -> dict[str, Any] | None:
        return self._instrument_map().get((exchange.upper(), symbol.upper()))

    async def _refresh_account_instrument(
        self,
        monitor: _AccountMonitor,
        exchange: str,
        symbol: str,
        current: dict[str, Any] | None,
    ) -> tuple[dict[str, Any] | None, str | None]:
        """Refresh a missing contract from this account's Kite session, never another account."""
        # The shared daily dump can lag new listings; refresh once per account/exchange before refusing protection.
        cache_key = (monitor.owner_id, exchange)
        instrument_key = (exchange, symbol)
        now = time.monotonic()
        cached = self._account_instrument_rows.get(cache_key)
        if cached and now - cached[0] < INSTRUMENT_FALLBACK_CACHE_SECONDS:
            refreshed = cached[1].get(instrument_key)
            return (
                refreshed or current,
                None if refreshed else cached[2],
            )

        lock = self._account_instrument_locks.setdefault(cache_key, asyncio.Lock())
        async with lock:
            now = time.monotonic()
            cached = self._account_instrument_rows.get(cache_key)
            if cached and now - cached[0] < INSTRUMENT_FALLBACK_CACHE_SECONDS:
                refreshed = cached[1].get(instrument_key)
                return refreshed or current, None if refreshed else cached[2]
            try:
                kite = monitor.context.get("kite")
                instruments_method = getattr(kite, "instruments", None)
                if not callable(instruments_method):
                    raise RuntimeError("Account Kite client cannot load instruments")
                rows = await asyncio.wait_for(
                    asyncio.to_thread(instruments_method, exchange),
                    timeout=30,
                )
                refreshed = {
                    (
                        str(row.get("exchange") or "").upper(),
                        str(row.get("tradingsymbol") or "").upper(),
                    ): dict(row)
                    for row in rows or []
                    if isinstance(row, Mapping)
                    and row.get("exchange")
                    and row.get("tradingsymbol")
                }
                found = refreshed.get(instrument_key)
                error = None if found else (
                    "Kite instrument metadata is missing from the connected account's "
                    "refreshed instrument master; no protection action was taken"
                )
                self._account_instrument_rows[cache_key] = (
                    time.monotonic(), refreshed, error
                )
                return found or current, error
            except Exception as exc:
                logger.warning(
                    "Auto RM could not refresh %s instruments for account %s (%s)",
                    exchange,
                    monitor.owner_id,
                    type(exc).__name__,
                )
                error = (
                    "Kite instrument metadata is missing and could not be refreshed; "
                    "no protection action was taken"
                )
                self._account_instrument_rows[cache_key] = (
                    time.monotonic(), {}, error
                )
                return current, error

    def _net_before_order(
        self,
        order: Mapping[str, Any],
        trades: list[dict],
        positions: list[dict],
    ) -> int | None:
        exchange = str(order.get("exchange") or "").upper()
        symbol = str(order.get("tradingsymbol") or "").upper()
        product = str(order.get("product") or "")
        order_id = str(order.get("order_id") or "")
        current = self._position_quantity(positions, exchange, symbol, product)
        matching = [
            trade
            for trade in trades
            if str(trade.get("exchange") or "").upper() == exchange
            and str(trade.get("tradingsymbol") or "").upper() == symbol
            and str(trade.get("product") or "") == product
        ]
        own = [trade for trade in matching if str(trade.get("order_id")) == order_id]
        if not own and int(order.get("filled_quantity") or 0) > 0:
            return None
        total_day_change = sum(self._signed_trade_quantity(trade) for trade in matching)
        day_start = current - total_day_change
        order_time = self._event_time(order.get("order_timestamp"))
        if order_time is None and own:
            order_time = self._event_time(own[0].get("exchange_timestamp"))
        if order_time is None:
            if matching:
                return None
            return day_start
        previous_change = 0
        for trade in matching:
            if str(trade.get("order_id")) == order_id:
                continue
            trade_time = self._event_time(
                trade.get("exchange_timestamp") or trade.get("order_timestamp")
            )
            if trade_time is None:
                return None
            if trade_time <= order_time:
                previous_change += self._signed_trade_quantity(trade)
        return day_start + previous_change

    def _position_quantity(
        self, positions: list[dict], exchange: str, symbol: str, product: str
    ) -> int:
        for position in positions:
            if (
                str(position.get("exchange") or "").upper() == exchange.upper()
                and str(position.get("tradingsymbol") or "").upper() == symbol.upper()
                and str(position.get("product") or "") == product
            ):
                return int(float(position.get("quantity") or 0))
        return 0

    def _signed_trade_quantity(self, trade: Mapping[str, Any]) -> int:
        quantity = int(trade.get("quantity") or 0)
        transaction = str(trade.get("transaction_type") or "").upper()
        return quantity if transaction == "BUY" else -quantity if transaction == "SELL" else 0

    def _event_time(self, value: Any) -> datetime | None:
        if isinstance(value, datetime):
            return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value
        if not isinstance(value, str) or not value:
            return None
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed

    def _has_sell_since(
        self,
        trades: list[dict],
        exchange: str,
        symbol: str,
        product: str,
        activated_at: Any,
    ) -> bool:
        cutoff = self._event_time(activated_at)
        if cutoff is None:
            return False
        for trade in trades:
            if (
                str(trade.get("exchange") or "").upper() != exchange
                or str(trade.get("tradingsymbol") or "").upper() != symbol
                or str(trade.get("product") or "") != product
                or str(trade.get("transaction_type") or "").upper() != "SELL"
            ):
                continue
            trade_time = self._event_time(
                trade.get("exchange_timestamp") or trade.get("order_timestamp")
            )
            if trade_time and trade_time >= cutoff:
                return True
        return False

    async def _set_feature_statuses(
        self,
        monitor: _AccountMonitor,
        global_settings: Mapping[str, Any],
        latency: float | None,
        *,
        degraded_features: set[str] | frozenset[str] = frozenset(),
    ) -> None:
        for feature in ("kill_switch", "auto_rm"):
            if feature == "auto_rm" and monitor.account_settings[feature]["enabled"]:
                continue
            settings = monitor.account_settings[feature]
            if not settings["enabled"] or not feature_is_available(
                feature, monitor.role, global_settings
            ):
                status = "DISABLED"
            elif settings["mode"] == "live" and self.live_gate(
                global_settings, monitor.role
            ):
                status = "ACTIVE"
            elif settings["mode"] == "live":
                status = "DEGRADED"
            else:
                status = "MONITORING"
            unresolved = 0
            if status in ("ACTIVE", "MONITORING"):
                unresolved = await self.db.order_execution_events.count_documents({
                    "owner_id": monitor.owner_id,
                    "feature": "kill_switch",
                    "status": {"$in": ["DEGRADED", "ACTION_UNKNOWN", "EXIT_SUBMITTED"]},
                })
                if unresolved:
                    status = "DEGRADED"
            if feature in degraded_features:
                status = "DEGRADED"
            update = {"protection_status": status, "last_reconciled_at": datetime.now(timezone.utc)}
            if latency is not None:
                update["average_latency_ms"] = latency
                update["recent_latency_ms"] = latency
            if feature not in degraded_features and not unresolved:
                update["error"] = None
            await self._set_feature_status(monitor.owner_id, feature, status, **update)

    async def _set_starting(self, owner_id: str, features: list[str]) -> None:
        for feature in features:
            await self._set_feature_status(owner_id, feature, "STARTING")

    async def _set_disabled(self, owner_id: str) -> None:
        for feature in ("kill_switch", "auto_rm"):
            await self._set_feature_status(owner_id, feature, "DISABLED")
        await self._set_broker(owner_id, False, "DISCONNECTED")

    async def _set_unavailable(self, owner_id: str, features: list[str]) -> None:
        await self._set_broker(owner_id, False, "DISCONNECTED", "Broker session is unavailable")
        await self._set_degraded(owner_id, features, "Broker session is unavailable")

    async def _set_degraded(
        self, owner_id: str, features: list[str] | tuple[str, ...], error: str
    ) -> None:
        for feature in features:
            await self._set_feature_status(owner_id, feature, "DEGRADED", error=error[:300])

    async def _set_broker(
        self, owner_id: str, connected: bool, status: str, error: str | None = None
    ) -> None:
        values = {
            "connected": connected,
            "status": status,
            "last_event_at": datetime.now(timezone.utc),
        }
        if error:
            values["error"] = error[:300]
        else:
            values["error"] = None
        await self.db.order_execution_states.update_one(
            {"owner_id": owner_id},
            {"$set": {"owner_id": owner_id, "broker": values}},
            upsert=True,
        )
        await self._publish(owner_id, {"type": "broker", **values})

    async def _set_feature_status(
        self, owner_id: str, feature: str, status: str, **values: Any
    ) -> None:
        await self.db.order_execution_states.update_one(
            {"owner_id": owner_id},
            {"$set": {
                "owner_id": owner_id,
                f"features.{feature}.protection_status": status,
                **{f"features.{feature}.{key}": value for key, value in values.items()},
            }},
            upsert=True,
        )
        await self._publish(
            owner_id,
            {"type": "status", "feature": feature, "status": status},
        )

    async def _mark_kill_event_degraded(
        self, owner_id: str, event_key: str, error: str, **details: Any
    ) -> None:
        await self.db.order_execution_events.update_one(
            {"event_key": event_key},
            {"$set": {
                "status": "DEGRADED",
                "error": error[:300],
                "updated_at": datetime.now(timezone.utc),
                **details,
            }},
        )
        await self._set_feature_status(owner_id, "kill_switch", "DEGRADED", error=error[:300])
        await self._publish(
            owner_id,
            {"type": "order_event", "feature": "kill_switch", "event_key": event_key},
        )

    async def _record_event(
        self, owner_id: str, feature: str, key: str, values: Mapping[str, Any]
    ) -> None:
        try:
            await self.db.order_execution_events.update_one(
                {"event_key": key},
                {"$setOnInsert": {
                    "event_key": key,
                    "owner_id": owner_id,
                    "feature": feature,
                    **dict(values),
                }},
                upsert=True,
            )
        except Exception:
            logger.exception("Could not persist Order Execution event")

    async def _record_attempt(
        self,
        owner_id: str,
        feature: str,
        identity: str,
        values: Mapping[str, Any],
    ) -> None:
        now = datetime.now(timezone.utc)
        day = now_ist().date().isoformat()
        key_digest = hashlib.sha256(
            f"{day}\x1f{owner_id}\x1f{feature}\x1f{identity}".encode("utf-8")
        ).hexdigest()
        record = dict(values)
        if record.get("error"):
            record["error"] = _sanitize_audit_detail(record["error"])
        record["created_at"] = now
        record["last_attempt_at"] = now
        # Collapse frequent polling into one daily subject record while retaining the latest outcome and count.
        try:
            await self.db.order_execution_events.update_one(
                {"event_key": f"attempt:{key_digest}"},
                {
                    "$setOnInsert": {
                        "event_key": f"attempt:{key_digest}",
                        "owner_id": owner_id,
                        "feature": feature,
                    },
                    "$set": record,
                    "$inc": {"attempt_count": 1},
                },
                upsert=True,
            )
        except Exception:
            logger.exception(
                "Could not persist %s attempt audit for account %s", feature, owner_id
            )

    async def _persist_unmonitored_update(
        self,
        owner_id: str,
        order: Mapping[str, Any],
        *,
        unverified: bool = False,
    ) -> None:
        try:
            event_order = {"order_id": order.get("order_id")} if unverified else order
            key = order_event_key(owner_id, event_order)
        except ValueError:
            logger.warning("Ignoring broker update without an account/order ID")
            return
        await self._record_event(
            owner_id,
            "broker",
            f"broker:{key}",
            {
                "event_type": "order_update",
                "broker_order_id": str(order.get("order_id") or ""),
                **(
                    {}
                    if unverified
                    else {
                        "trading_symbol": str(order.get("tradingsymbol") or ""),
                        "order_status": str(order.get("status") or ""),
                    }
                ),
                "created_at": datetime.now(timezone.utc),
                "status": "UNVERIFIED_POSTBACK" if unverified else "RECEIVED",
            },
        )

    async def _publish(self, owner_id: str, event: Mapping[str, Any]) -> None:
        from order_execution import order_execution_hub

        order_execution_hub.publish(owner_id, event)
