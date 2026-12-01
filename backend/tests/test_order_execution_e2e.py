import asyncio
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
from types import ModuleType, SimpleNamespace
import time

import pytest

from order_execution import (
    DEFAULT_ACCOUNT_SETTINGS,
    DEFAULT_GLOBAL_SETTINGS,
    protective_order_tag,
)
import order_execution_runtime as runtime_module
from order_execution_runtime import OrderExecutionRuntime, audit_error_detail, runtime_error_message
from universe import desk_index_config


OWNER_ID = "oe:test-member:test-kite-account"
BUY_SYMBOL = "NIFTY-BUY-TEST"
SHORT_SYMBOL = "NIFTY-SHORT-TEST"
QUOTE_SYMBOL = "NSE:NIFTY 50"


def test_network_exception_audit_detail_keeps_cause_but_redacts_credentials():
    class NetworkException(Exception):
        pass

    detail = audit_error_detail(NetworkException(
        "request failed access_token=broker-token api_key=broker-key "
        "Authorization: Bearer auth-header-secret"
    ))

    assert detail.startswith("NetworkException: request failed")
    assert "broker-token" not in detail
    assert "broker-key" not in detail
    assert "auth-header-secret" not in detail
    assert "Kite reported a network failure" in runtime_error_message(
        NetworkException("request failed")
    )


@pytest.mark.asyncio
async def test_kill_switch_session_skip_is_audited_before_contract_lookup(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    account_settings["kill_switch"]["session_restriction"]["enabled"] = True
    monitor = SimpleNamespace(
        owner_id=OWNER_ID,
        account_settings={"kill_switch": account_settings["kill_switch"]},
    )
    monkeypatch.setattr(runtime_module, "is_within_session_window", lambda *_args: False)
    monkeypatch.setattr(
        runtime,
        "_instrument_for",
        lambda *_args: pytest.fail("contract metadata must not be checked outside the session"),
    )

    handled = await runtime._handle_kill_switch_order(
        monitor, kite.order_rows[0], [], [], [], {}
    )

    event = db.order_execution_events.rows[0]
    assert handled is False
    assert event["status"] == "SKIPPED"
    assert event["checks"] == [{"name": "session_window", "passed": False}]


@pytest.mark.asyncio
async def test_kill_switch_never_manages_auto_rm_tag_when_mapping_is_missing(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    monitor = SimpleNamespace(
        owner_id=OWNER_ID,
        account_settings={"kill_switch": account_settings["kill_switch"]},
    )
    order = {
        **kite.order_rows[0],
        "tag": "SLZRM-PROTECTIVE",
        "order_type": "SL",
    }

    handled = await runtime._handle_kill_switch_order(
        monitor, order, [], [], [], {}
    )

    event = db.order_execution_events.rows[0]
    assert handled is False
    assert event["status"] == "SKIPPED"
    assert event["checks"] == [{"name": "not_auto_rm_order", "passed": False}]
    assert kite.cancelled == []
    assert kite.placed == []


class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length):
        return deepcopy(self.rows[:length])


class _MemoryCollection:
    def __init__(self, rows=None):
        self.rows = deepcopy(rows or [])

    @staticmethod
    def _matches(row, query):
        for key, expected in query.items():
            if key == "$or":
                if not any(_MemoryCollection._matches(row, branch) for branch in expected):
                    return False
                continue
            actual = row.get(key)
            if isinstance(expected, dict):
                if "$in" in expected and actual not in expected["$in"]:
                    return False
                if "$nin" in expected and actual in expected["$nin"]:
                    return False
                if "$exists" in expected and (key in row) != expected["$exists"]:
                    return False
                if "$lte" in expected and (
                    actual is None or actual > expected["$lte"]
                ):
                    return False
            elif actual != expected:
                return False
        return True

    @staticmethod
    def _set_path(row, key, value):
        parts = key.split(".")
        target = row
        for part in parts[:-1]:
            target = target.setdefault(part, {})
        target[parts[-1]] = deepcopy(value)

    async def find_one(self, query, _projection=None):
        row = next((item for item in self.rows if self._matches(item, query)), None)
        return deepcopy(row) if row is not None else None

    async def insert_one(self, values):
        row = deepcopy(values)
        if row.get("event_key") and any(
            item.get("event_key") == row["event_key"] for item in self.rows
        ):
            from pymongo.errors import DuplicateKeyError

            raise DuplicateKeyError("duplicate event key")
        self.rows.append(row)

    async def update_one(self, query, update, upsert=False):
        row = next((item for item in self.rows if self._matches(item, query)), None)
        inserted = row is None
        if inserted and not upsert:
            return SimpleNamespace(matched_count=0)
        if inserted:
            row = {
                key: deepcopy(value)
                for key, value in query.items()
                if not key.startswith("$") and not isinstance(value, dict)
            }
            self.rows.append(row)
        if inserted:
            for key, value in (update.get("$setOnInsert") or {}).items():
                self._set_path(row, key, value)
        for key, value in (update.get("$set") or {}).items():
            self._set_path(row, key, value)
        for key, value in (update.get("$inc") or {}).items():
            self._set_path(row, key, row.get(key, 0) + value)
        for key in (update.get("$unset") or {}):
            row.pop(key, None)
        return SimpleNamespace(matched_count=1)

    async def find_one_and_update(self, query, update, return_document=None):
        row = next((item for item in self.rows if self._matches(item, query)), None)
        if row is None:
            return None
        for key, value in (update.get("$set") or {}).items():
            self._set_path(row, key, value)
        for key in (update.get("$unset") or {}):
            row.pop(key, None)
        return deepcopy(row)

    async def count_documents(self, query):
        return sum(self._matches(row, query) for row in self.rows)

    def find(self, query, _projection=None):
        return _Cursor([
            row for row in self.rows if self._matches(row, query)
        ])


class _FakeKite:
    def __init__(self):
        self.order_rows = [{
            "order_id": "buy-1",
            "order_timestamp": "2026-11-24 10:00:00",
            "exchange": "NFO",
            "tradingsymbol": BUY_SYMBOL,
            "product": "NRML",
            "transaction_type": "BUY",
            "order_type": "MARKET",
            "status": "OPEN",
            "quantity": 100,
            "filled_quantity": 25,
            "pending_quantity": 75,
            "average_price": 20,
            "variety": "regular",
            "tag": "",
        }]
        self.trade_rows = [{
            "order_id": "buy-1",
            "exchange_timestamp": "2026-11-24 10:00:00",
            "exchange": "NFO",
            "tradingsymbol": BUY_SYMBOL,
            "product": "NRML",
            "transaction_type": "BUY",
            "quantity": 25,
        }]
        self.position_rows = [
            {
                "exchange": "NFO",
                "tradingsymbol": BUY_SYMBOL,
                "product": "NRML",
                "quantity": 25,
                "average_price": 20,
            },
            {
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "quantity": -325,
                "average_price": 19,
            },
        ]
        self.order_history_rows = {}
        self.cancelled = []
        self.placed = []
        self.fail_reads = False
        self.fail_cancel = False
        self.ambiguous_exit_ack = False
        self.accept_ambiguous_exit = False
        self.malformed_positions = False
        self.quote_error = None
        self.order_reads = 0

    def _check_reads(self):
        if self.fail_reads:
            raise ConnectionError("simulated broker disconnect")

    def orders(self):
        self._check_reads()
        self.order_reads += 1
        return deepcopy(self.order_rows)

    def trades(self):
        self._check_reads()
        return deepcopy(self.trade_rows)

    def positions(self):
        self._check_reads()
        if self.malformed_positions:
            return {"net": None}
        return {"net": deepcopy(self.position_rows)}

    def quote(self, instruments):
        self._check_reads()
        if self.quote_error:
            raise self.quote_error
        assert instruments == [QUOTE_SYMBOL]
        return {QUOTE_SYMBOL: {"last_price": 25000}}

    def cancel_order(self, *, variety, order_id):
        self.cancelled.append({"variety": variety, "order_id": order_id})
        if self.fail_cancel:
            raise TimeoutError("simulated broker cancellation timeout")
        order = next(row for row in self.order_rows if row["order_id"] == order_id)
        order.update({"status": "CANCELLED", "pending_quantity": 0})

    def place_order(self, **values):
        self.placed.append(deepcopy(values))
        ambiguous_exit = (
            self.ambiguous_exit_ack
            and values["transaction_type"] == "SELL"
            and values["order_type"] == "MARKET"
        )
        if ambiguous_exit and not self.accept_ambiguous_exit:
            raise TimeoutError("simulated lost square-off acknowledgement")
        order_id = f"placed-{len(self.placed)}"
        is_exit = values["order_type"] == "MARKET"
        row = {
            **deepcopy(values),
            "order_id": order_id,
            "status": "COMPLETE" if is_exit else "OPEN",
            "quantity": values["quantity"],
            "filled_quantity": values["quantity"] if is_exit else 0,
            "pending_quantity": 0 if is_exit else values["quantity"],
            "average_price": values.get("price", 20) if is_exit else 0,
        }
        self.order_rows.append(row)
        self.order_history_rows[order_id] = [deepcopy(row)]
        if is_exit:
            self.trade_rows.append({
                "order_id": order_id,
                "exchange_timestamp": "2026-11-24 10:01:00",
                "exchange": values["exchange"],
                "tradingsymbol": values["tradingsymbol"],
                "product": values["product"],
                "transaction_type": values["transaction_type"],
                "quantity": values["quantity"],
            })
            position = next(
                item for item in self.position_rows
                if item["tradingsymbol"] == values["tradingsymbol"]
            )
            position["quantity"] -= values["quantity"]
        if ambiguous_exit:
            raise TimeoutError("simulated lost square-off acknowledgement")
        return order_id

    def order_history(self, order_id):
        self._check_reads()
        return deepcopy(self.order_history_rows.get(order_id, []))


class _FakeTicker:
    instances = []
    fail_connect = False

    def __init__(self, *_args, **_kwargs):
        self.closed = False
        self.connected = False
        self.__class__.instances.append(self)

    def connect(self, *, threaded):
        assert threaded is True
        if self.__class__.fail_connect:
            raise TimeoutError("simulated Kite connection timeout")
        self.connected = True
        self.on_connect(self, {})

    def close(self):
        self.closed = True
        self.connected = False

    def emit_disconnect(self, code=1006, reason="simulated disconnect"):
        self.connected = False
        self.on_close(self, code, reason)

    def emit_reconnect(self):
        self.connected = True
        self.on_connect(self, {})

    def emit_order_update(self, order):
        self.on_order_update(self, order)


def _build_simulator(monkeypatch, mode, *, live_allowed=True):
    _FakeTicker.instances = []
    _FakeTicker.fail_connect = False
    kiteconnect = ModuleType("kiteconnect")
    kiteconnect.KiteTicker = _FakeTicker
    monkeypatch.setitem(__import__("sys").modules, "kiteconnect", kiteconnect)

    account_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    account_settings["kill_switch"].update({"enabled": True, "mode": mode})
    account_settings["auto_rm"].update({
        "enabled": True,
        "mode": mode,
        "adopt_existing_positions": True,
        "additional_premium": 2,
    })
    global_settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    global_settings["public_rollout_enabled"] = True
    global_settings["availability"]["kill_switch"]["public"] = True
    global_settings["availability"]["auto_rm"]["public"] = True
    global_settings["live_execution_allowed"] = True
    global_settings["egress_ip_confirmed"] = True
    global_settings["operator_readiness_confirmed"] = True
    account_row = {
        "owner_id": OWNER_ID,
        "user_id": "member:test-user",
        "broker_account_id": "KITE-TEST",
        "role": "member",
        "settings_version": 1,
        **deepcopy(account_settings),
    }
    db = SimpleNamespace(
        order_execution_accounts=_MemoryCollection([account_row]),
        order_execution_events=_MemoryCollection(),
        order_execution_protections=_MemoryCollection(),
        order_execution_request_limits=_MemoryCollection(),
        order_execution_states=_MemoryCollection(),
    )
    kite = _FakeKite()
    runtime = OrderExecutionRuntime(
        db,
        account_provider=lambda _owner: _async_value(None),
        settings_provider=lambda: _async_value(global_settings),
        instrument_provider=lambda: [
            {
                "name": "NIFTY",
                "exchange": "NFO",
                "segment": "NFO-OPT",
                "tradingsymbol": BUY_SYMBOL,
                "instrument_type": "CE",
                "strike": 25000,
                "instrument_token": 101,
                "expiry": "2026-12-31",
                "tick_size": 0.05,
            },
            {
                "name": "NIFTY",
                "exchange": "NFO",
                "segment": "NFO-OPT",
                "tradingsymbol": SHORT_SYMBOL,
                "instrument_type": "PE",
                "strike": 25000,
                "instrument_token": 102,
                "expiry": "2026-12-31",
                "tick_size": 0.05,
            },
        ],
        index_config_provider=lambda: {
            "NIFTY": {
                "name": "NIFTY",
                "quote_kind": "index",
                "exchange": "NFO",
                "segment": "NFO-OPT",
                "quote_symbol": QUOTE_SYMBOL,
            }
        },
        live_gate=lambda _settings, _role: live_allowed,
        order_session_open_provider=lambda: True,
    )
    runtime._loop = asyncio.get_running_loop()
    return runtime, db, kite, account_settings


async def _async_value(value):
    return value


async def _wait_until(predicate):
    for _ in range(200):
        if predicate():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("simulated broker workflow did not reach the expected state")


@pytest.mark.asyncio
async def test_live_broker_stream_runs_kill_switch_and_auto_rm_then_recovers(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_events.rows
            and db.order_execution_protections.rows
            and db.order_execution_protections.rows[0].get("status") == "PROTECTED"
        ))

        kill_event = next(
            event for event in db.order_execution_events.rows
            if event.get("feature") == "kill_switch"
        )
        exit_orders = [
            order for order in kite.order_rows
            if order.get("transaction_type") == "SELL"
            and order.get("tradingsymbol") == BUY_SYMBOL
        ]
        protective_orders = [
            order for order in kite.order_rows
            if order.get("transaction_type") == "BUY"
            and order.get("order_type") == "SL"
            and order.get("tradingsymbol") == SHORT_SYMBOL
        ]

        assert ticker.connected is True
        assert kill_event["owner_id"] == OWNER_ID
        assert kill_event["status"] == "SQUARED_OFF"
        assert kite.cancelled == [{"variety": "regular", "order_id": "buy-1"}]
        assert len(exit_orders) == 1
        assert exit_orders[0]["quantity"] == 25
        assert len(protective_orders) == 1
        assert protective_orders[0]["quantity"] == 325
        assert protective_orders[0]["trigger_price"] == 40
        assert protective_orders[0]["price"] == 40.05
        assert db.order_execution_protections.rows[0]["owner_id"] == OWNER_ID
        assert db.order_execution_protections.rows[0]["broker_order_id"] == protective_orders[0]["order_id"]

        state = db.order_execution_states.rows[0]
        assert state["broker"]["status"] == "CONNECTED"
        assert state["features"]["auto_rm"]["protection_status"] == "ACTIVE"

        ticker.emit_disconnect()
        await _wait_until(lambda: (
            db.order_execution_states.rows[0]["broker"]["status"] == "DEGRADED"
            and db.order_execution_states.rows[0]["features"]["kill_switch"]["protection_status"] == "DEGRADED"
        ))

        ticker.emit_reconnect()
        await _wait_until(lambda: (
            db.order_execution_states.rows[0]["broker"]["status"] == "CONNECTED"
            and db.order_execution_states.rows[0]["features"]["auto_rm"]["protection_status"] == "ACTIVE"
        ))
        assert len([
            order for order in kite.order_rows
            if order.get("transaction_type") == "SELL"
            and order.get("tradingsymbol") == BUY_SYMBOL
        ]) == 1
        assert len([
            order for order in kite.order_rows
            if order.get("order_type") == "SL"
            and order.get("tradingsymbol") == SHORT_SYMBOL
        ]) == 1
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("stop_multiplier", "expected_trigger", "expected_limit"),
    [(1.0, 9.05, 9.1), (2.0, 18.1, 18.15), (10.0, 90.5, 90.55)],
)
async def test_auto_rm_replaces_stale_stop_from_verified_reopened_cycle(
    monkeypatch, stop_multiplier, expected_trigger, expected_limit
):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    account_settings["kill_switch"]["enabled"] = False
    account_settings["auto_rm"]["additional_premium"] = 0
    account_settings["auto_rm"]["multiplier"] = stop_multiplier
    db.order_execution_accounts.rows[0]["kill_switch"]["enabled"] = False
    db.order_execution_accounts.rows[0]["auto_rm"] = deepcopy(
        account_settings["auto_rm"]
    )
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_protections.rows
            and db.order_execution_protections.rows[0].get("status") == "PROTECTED"
        ))
        old_stop_id = db.order_execution_protections.rows[0]["broker_order_id"]
        old_stop = next(
            order for order in kite.order_rows if order.get("order_id") == old_stop_id
        )
        assert old_stop["trigger_price"] == 19 * stop_multiplier

        short_position = next(
            row for row in kite.position_rows if row["tradingsymbol"] == SHORT_SYMBOL
        )
        short_position.update({"quantity": -325, "average_price": 6.89})
        close_order = {
            "order_id": "buy-close-cycle",
            "order_timestamp": "2026-12-01 10:00:00",
            "exchange": "NFO",
            "tradingsymbol": SHORT_SYMBOL,
            "product": "NRML",
            "transaction_type": "BUY",
            "order_type": "MARKET",
            "status": "COMPLETE",
            "quantity": 520,
            "filled_quantity": 520,
            "pending_quantity": 0,
            "variety": "regular",
            "tag": "",
        }
        reopen_order = {
            "order_id": "sell-reopen-cycle",
            "order_timestamp": "2026-12-01 10:01:00",
            "exchange": "NFO",
            "tradingsymbol": SHORT_SYMBOL,
            "product": "NRML",
            "transaction_type": "SELL",
            "order_type": "MARKET",
            "status": "COMPLETE",
            "quantity": 325,
            "filled_quantity": 325,
            "pending_quantity": 0,
            "variety": "regular",
            "tag": "",
        }
        kite.order_rows.extend([close_order, reopen_order])
        kite.trade_rows.extend([
            {
                "trade_id": "trade-buy-close-cycle",
                "order_id": close_order["order_id"],
                "exchange_timestamp": close_order["order_timestamp"],
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "transaction_type": "BUY",
                "quantity": 520,
                "price": 11.35,
            },
            {
                "trade_id": "trade-sell-reopen-cycle",
                "order_id": reopen_order["order_id"],
                "exchange_timestamp": reopen_order["order_timestamp"],
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "transaction_type": "SELL",
                "quantity": 325,
                "price": 9.05,
            },
        ])

        ticker.emit_order_update(reopen_order)
        await _wait_until(lambda: (
            db.order_execution_protections.rows[0].get("broker_order_id") != old_stop_id
            and db.order_execution_protections.rows[0].get("status") == "DEGRADED"
        ))

        active_stops = [
            order for order in kite.order_rows
            if order.get("tradingsymbol") == SHORT_SYMBOL
            and order.get("order_type") == "SL"
            and order.get("status") == "OPEN"
        ]
        assert len(active_stops) == 1
        assert active_stops[0]["trigger_price"] == expected_trigger
        assert active_stops[0]["price"] == expected_limit
        assert active_stops[0]["quantity"] == 325
        assert old_stop["status"] == "CANCELLED"
        assert kite.cancelled == [{"variety": "regular", "order_id": old_stop_id}]

        mapping = db.order_execution_protections.rows[0]
        assert mapping["average_sell_price"] == 9.05
        assert mapping["broker_average_sell_price"] == 6.89
        assert mapping["basis_source"] == "trade_fills_after_flat"
        assert mapping["basis_cycle_id"]
        assert "differs from the verified reopened-cycle fill VWAP" in mapping["error"]
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_order_update_burst_uses_one_broker_snapshot(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "monitor")
    account_settings["auto_rm"]["enabled"] = False
    db.order_execution_accounts.rows[0]["auto_rm"]["enabled"] = False
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_states.rows
            and db.order_execution_states.rows[0].get("broker", {}).get("status")
            == "CONNECTED"
        ))
        prior_order_reads = kite.order_reads
        ticker.emit_order_update({
            "order_id": "sell-burst-1",
            "transaction_type": "SELL",
            "order_type": "MARKET",
            "status": "COMPLETE",
        })
        ticker.emit_order_update({
            "order_id": "sell-burst-2",
            "transaction_type": "SELL",
            "order_type": "MARKET",
            "status": "COMPLETE",
        })

        await _wait_until(lambda: kite.order_reads == prior_order_reads + 1)
        await asyncio.sleep(0.15)

        assert kite.order_reads == prior_order_reads + 1
        assert kite.cancelled == []
        assert kite.placed == []
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_live_auto_rm_protects_unnamed_bfo_sensex_contract_with_fake_kite(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    account_settings["kill_switch"]["enabled"] = False
    db.order_execution_accounts.rows[0]["kill_switch"]["enabled"] = False
    db.order_execution_accounts.rows[0]["auto_rm"] = deepcopy(account_settings["auto_rm"])
    instrument = {
        "name": "",
        "exchange": "BFO",
        "segment": "BFO-OPT",
        "tradingsymbol": "SENSEX26NOV82500PE",
        "instrument_type": "PE",
        "strike": 82500,
        "instrument_token": 123,
        "expiry": "2026-11-26",
        "tick_size": 0.05,
    }
    runtime.instrument_provider = lambda: [instrument]
    runtime.index_config_provider = desk_index_config
    kite.order_rows = []
    kite.trade_rows = []
    kite.position_rows = [{
        "exchange": "BFO",
        "tradingsymbol": instrument["tradingsymbol"],
        "product": "NRML",
        "quantity": -200,
        "average_price": 100,
    }]

    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_protections.rows
            and db.order_execution_protections.rows[0].get("status") == "PROTECTED"
        ))

        assert ticker.connected is True
        assert len(kite.placed) == 1
        placed = kite.placed[0]
        assert {key: value for key, value in placed.items() if key != "tag"} == {
            "variety": "regular",
            "exchange": "BFO",
            "tradingsymbol": "SENSEX26NOV82500PE",
            "transaction_type": "BUY",
            "quantity": 200,
            "product": "NRML",
            "order_type": "SL",
            "price": 202.05,
            "trigger_price": 202.0,
            "validity": "DAY",
        }
        stable_tag = protective_order_tag(
            OWNER_ID, "SENSEX26NOV82500PE", "NRML"
        )
        assert placed["tag"] != stable_tag
        assert placed["tag"].startswith(stable_tag[:11])
        assert len(placed["tag"]) <= 20
        assert len(kite.order_history_rows) == 1
        assert next(iter(kite.order_history_rows.values()))[0]["status"] == "OPEN"
        assert db.order_execution_protections.rows[0]["broker_order_id"] == "placed-1"
        assert kite.cancelled == []
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_live_kill_switch_stays_degraded_when_underlying_quote_fails(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    account_settings["auto_rm"]["enabled"] = False
    db.order_execution_accounts.rows[0]["auto_rm"]["enabled"] = False
    kite.quote_error = ValueError("simulated invalid underlying quote")
    runtime._loop = asyncio.get_running_loop()
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch"],
    )

    try:
        await _wait_until(lambda: (
            db.order_execution_states.rows
            and db.order_execution_states.rows[0]
            .get("features", {})
            .get("kill_switch", {})
            .get("protection_status") == "DEGRADED"
        ))
        await runtime._process_order_update(
            runtime._monitors[OWNER_ID], kite.order_rows[0]
        )
        feature = db.order_execution_states.rows[0]["features"]["kill_switch"]
        assert feature["error"]
        check_event = next(
            event for event in db.order_execution_events.rows
            if event.get("event_type") == "kill_switch_check"
        )
        assert check_event["status"] == "FAILED"
        assert check_event["stage"] == "underlying_quote"
        assert "ValueError: simulated invalid underlying quote" in check_event["error"]
        assert check_event["checks"][-1] == {
            "name": "underlying_quote",
            "passed": False,
        }
        assert check_event["attempt_count"] >= 1
        assert kite.cancelled == []
        assert kite.placed == []

        kite.quote_error = None
        await runtime._reconcile_account(runtime._monitors[OWNER_ID])
        feature = db.order_execution_states.rows[0]["features"]["kill_switch"]
        assert feature["protection_status"] == "ACTIVE"
        assert feature.get("error") is None
        assert kite.cancelled == [{"variety": "regular", "order_id": "buy-1"}]
        assert any(order["transaction_type"] == "SELL" for order in kite.placed)
    finally:
        await runtime._stop_monitor(OWNER_ID)


@pytest.mark.asyncio
async def test_monitor_only_stream_records_simulated_actions_without_broker_mutations(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "monitor")
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_events.rows
            and db.order_execution_protections.rows
        ))
        kill_event = next(
            event for event in db.order_execution_events.rows
            if event.get("feature") == "kill_switch"
        )
        auto_rm_attempt = next(
            event for event in db.order_execution_events.rows
            if event.get("event_type") == "auto_rm_attempt"
        )
        assert kill_event["status"] == "MONITORED"
        assert kill_event["would_cancel"] is True
        assert auto_rm_attempt["status"] == "MONITORING"
        assert auto_rm_attempt["checks"][0]["result"] == "INFO"
        assert auto_rm_attempt["attempt_count"] >= 1
        assert kite.cancelled == []
        assert kite.placed == []
        assert db.order_execution_protections.rows[0]["status"] == "MONITORING"
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_live_preferences_cannot_bypass_a_closed_global_live_gate(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(
        monkeypatch, "live", live_allowed=False
    )
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_events.rows
            and db.order_execution_protections.rows
        ))
        kill_event = next(
            event for event in db.order_execution_events.rows
            if event.get("feature") == "kill_switch"
        )
        assert kill_event["status"] == "MONITORED"
        assert kite.cancelled == []
        assert kite.placed == []
        assert db.order_execution_protections.rows[0]["status"] == "MONITORING"
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_failed_broker_reconciliation_degrades_without_submitting_orders(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    kite.fail_reads = True
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_states.rows
            and db.order_execution_states.rows[0].get("features", {}).get("kill_switch", {}).get(
                "protection_status"
            ) == "DEGRADED"
        ))
        assert db.order_execution_states.rows[0]["broker"]["status"] == "DEGRADED"
        assert db.order_execution_states.rows[0]["broker"]["connected"] is True
        assert kite.cancelled == []
        assert kite.placed == []
        assert {
            event.get("event_type") for event in db.order_execution_events.rows
        } == {"runtime_processing_error"}
        assert {
            event.get("feature") for event in db.order_execution_events.rows
        } == {"kill_switch", "auto_rm"}
        assert db.order_execution_protections.rows == []
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_kite_429_pauses_broker_reads_then_recovers_on_full_reconciliation(monkeypatch):
    class NetworkException(Exception):
        code = 429

    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "monitor")
    original_trades = kite.trades

    def rate_limited_trades():
        raise NetworkException("Too many requests")

    kite.trades = rate_limited_trades
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    monitor = runtime._monitors[OWNER_ID]
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_states.rows
            and db.order_execution_states.rows[0].get("broker", {}).get("status")
            == "DEGRADED"
            and monitor.rate_limit_retry_at is not None
        ))
        assert monitor.rate_limit_backoff_seconds == 30
        assert kite.order_reads == 1
        assert kite.cancelled == []
        assert kite.placed == []

        monitor.queue.put_nowait({"type": "order", "order": {"order_id": "buy-1"}})
        await _wait_until(monitor.queue.empty)
        assert kite.order_reads == 1
        assert kite.cancelled == []
        assert kite.placed == []

        kite.trades = original_trades
        monitor.rate_limit_retry_at = 0
        lane = runtime._kite_request_lanes[runtime._kite_api_key_hash(monitor)]
        lane.blocked_until = 0
        db.order_execution_request_limits.rows[0]["blocked_until"] = datetime.now(timezone.utc)
        monitor.queue.put_nowait({"type": "reconcile"})
        await _wait_until(lambda: (
            kite.order_reads == 2
            and db.order_execution_states.rows[0].get("broker", {}).get("status")
            == "CONNECTED"
        ))
        await asyncio.sleep(0)
        assert monitor.rate_limit_retry_at is None
        assert monitor.rate_limit_backoff_seconds == 0
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_kite_request_queue_paces_calls_across_runtime_instances(monkeypatch):
    runtime, db, _kite, _account_settings = _build_simulator(monkeypatch, "monitor")
    other_runtime = OrderExecutionRuntime(
        db,
        account_provider=lambda _owner: _async_value(None),
        settings_provider=lambda: _async_value({}),
        instrument_provider=lambda: [],
        index_config_provider=lambda: {},
        live_gate=lambda _settings, _role: False,
    )
    starts = []

    class _RecordedKite:
        def orders(self):
            starts.append(time.monotonic())
            return []

    api_key = "shared-rate-limit-test-key"
    first_monitor = SimpleNamespace(
        owner_id="member:first",
        context={"api_key": api_key, "kite": _RecordedKite()},
    )
    second_monitor = SimpleNamespace(
        owner_id="member:second",
        context={"api_key": api_key, "kite": _RecordedKite()},
    )

    try:
        await asyncio.gather(
            runtime._kite_request(first_monitor, "orders"),
            other_runtime._kite_request(second_monitor, "orders"),
            runtime._kite_request(first_monitor, "orders"),
        )
        starts.sort()
        assert len(starts) == 3
        assert all(
            later - earlier >= 0.08
            for earlier, later in zip(starts, starts[1:])
        )
    finally:
        for active_runtime in (runtime, other_runtime):
            for lane in tuple(active_runtime._kite_request_lanes.values()):
                await active_runtime._stop_kite_request_lane(lane)
            active_runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_publisher_quote_queue_batches_same_client_requests(monkeypatch):
    runtime, _db, _kite, _account_settings = _build_simulator(monkeypatch, "monitor")
    calls = []

    class _QuoteKite:
        def quote(self, instruments):
            requested = instruments if isinstance(instruments, list) else [instruments]
            calls.append(list(requested))
            return {
                str(instrument): {"last_price": 25000}
                for instrument in requested
            }

    kite = _QuoteKite()
    api_key = "publisher-quote-batch-key"
    try:
        first, second = await asyncio.gather(
            runtime.read_publisher_quote(api_key, kite, "NSE:NIFTY 50"),
            runtime.read_publisher_quote(api_key, kite, "BSE:SENSEX"),
        )

        assert calls == [["NSE:NIFTY 50", "BSE:SENSEX"]]
        assert first == {"NSE:NIFTY 50": {"last_price": 25000}}
        assert second == {"BSE:SENSEX": {"last_price": 25000}}
    finally:
        for lane in tuple(runtime._kite_request_lanes.values()):
            await runtime._stop_kite_request_lane(lane)
        runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_quote_batch_limit_is_500_unique_instruments(monkeypatch):
    runtime, _db, _kite, _account_settings = _build_simulator(monkeypatch, "monitor")
    kite = object()
    context = SimpleNamespace(
        owner_id="publisher:test",
        context={"kite": kite},
    )
    loop = asyncio.get_running_loop()
    first = runtime_module._KiteRequest(
        context, "quote", (list(range(300)),), {}, loop.create_future(), False
    )
    fits = runtime_module._KiteRequest(
        context, "quote", (list(range(200, 500)),), {}, loop.create_future(), False
    )
    exceeds = runtime_module._KiteRequest(
        context, "quote", (list(range(300, 501)),), {}, loop.create_future(), False
    )

    first_keys = {str(i) for i in range(300)}
    assert runtime._can_batch_quote_requests(first, fits, first_keys)
    assert not runtime._can_batch_quote_requests(
        first, exceeds, first_keys
    )


@pytest.mark.asyncio
async def test_cancelled_publisher_quote_is_not_dispatched_after_cooldown(monkeypatch):
    runtime, db, _kite, _account_settings = _build_simulator(monkeypatch, "monitor")
    calls = []

    class _QuoteKite:
        api_key = "publisher-cancel-key"

        def quote(self, instrument):
            calls.append(instrument)
            return {}

    api_key = "publisher-cancel-key"
    key_hash = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
    db.order_execution_request_limits.rows.append({
        "_id": key_hash,
        "lock_expires_at": datetime(1970, 1, 1, tzinfo=timezone.utc),
        "next_request_at": datetime.now(timezone.utc),
        "next_quote_at": datetime.now(timezone.utc),
        "blocked_until": datetime.now(timezone.utc) + timedelta(seconds=0.2),
        "backoff_seconds": 30,
        "order_action_times": [],
    })
    try:
        pending = asyncio.create_task(
            runtime.read_publisher_quote(api_key, _QuoteKite(), "NSE:NIFTY 50")
        )
        await asyncio.sleep(0.02)
        pending.cancel()
        with pytest.raises(asyncio.CancelledError):
            await pending
        await asyncio.sleep(0.25)
        assert calls == []
    finally:
        for lane in tuple(runtime._kite_request_lanes.values()):
            await runtime._stop_kite_request_lane(lane)
        runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_publisher_quotes_share_api_key_pacing_with_order_execution(monkeypatch):
    runtime, db, _kite, _account_settings = _build_simulator(monkeypatch, "monitor")
    other_runtime = OrderExecutionRuntime(
        db,
        account_provider=lambda _owner: _async_value(None),
        settings_provider=lambda: _async_value({}),
        instrument_provider=lambda: [],
        index_config_provider=lambda: {},
        live_gate=lambda _settings, _role: False,
    )
    starts = []

    class _RecordedQuoteKite:
        def quote(self, _instruments):
            starts.append(time.monotonic())
            return {}

    api_key = "shared-publisher-order-quote-key"
    publisher_kite = _RecordedQuoteKite()
    account_kite = _RecordedQuoteKite()
    account_monitor = SimpleNamespace(
        owner_id="member:shared-key",
        context={"api_key": api_key, "kite": account_kite},
    )

    try:
        await asyncio.gather(
            runtime.read_publisher_quote(api_key, publisher_kite, "NSE:NIFTY 50"),
            other_runtime._kite_request(
                account_monitor, "quote", "NSE:BANKNIFTY"
            ),
        )
        starts.sort()
        assert len(starts) == 2
        assert starts[1] - starts[0] >= 1.0
    finally:
        for active_runtime in (runtime, other_runtime):
            for lane in tuple(active_runtime._kite_request_lanes.values()):
                await active_runtime._stop_kite_request_lane(lane)
            active_runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_publisher_quote_429_records_shared_cooldown_without_retry(monkeypatch):
    class NetworkException(Exception):
        code = 429

    runtime, db, _kite, _account_settings = _build_simulator(monkeypatch, "monitor")

    class _RateLimitedKite:
        def __init__(self):
            self.calls = []

        def quote(self, instrument):
            self.calls.append(instrument)
            raise NetworkException("Too many requests")

    kite = _RateLimitedKite()
    try:
        with pytest.raises(NetworkException):
            await runtime.read_publisher_quote(
                "publisher-429-key", kite, "NSE:NIFTY 50"
            )

        assert kite.calls == ["NSE:NIFTY 50"]
        limit = db.order_execution_request_limits.rows[0]
        assert limit["backoff_seconds"] == 30
        assert limit["blocked_until"] > datetime.now(timezone.utc)
    finally:
        for lane in tuple(runtime._kite_request_lanes.values()):
            await runtime._stop_kite_request_lane(lane)
        runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_admin_audit_broker_reads_use_shared_kite_request_queue(monkeypatch):
    runtime, db, kite, _account_settings = _build_simulator(monkeypatch, "monitor")

    orders = await runtime.read_audit_broker_method(
        "admin-owner",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        "orders",
    )
    trades = await runtime.read_audit_broker_method(
        "admin-owner",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        "trades",
    )

    assert orders == kite.order_rows
    assert trades == kite.trade_rows
    assert kite.order_reads == 1
    assert db.order_execution_request_limits.rows[0]["_id"] == runtime._kite_api_key_hash(
        SimpleNamespace(owner_id="admin-owner", context={"api_key": "test-key"})
    )
    with pytest.raises(ValueError, match="limited to orders and trades"):
        await runtime.read_audit_broker_method(
            "admin-owner",
            {"api_key": "test-key", "kite": kite},
            "positions",
        )
    for lane in tuple(runtime._kite_request_lanes.values()):
        await runtime._stop_kite_request_lane(lane)
    runtime._kite_request_lanes.clear()


@pytest.mark.parametrize("accepted_before_429", [False, True])
@pytest.mark.asyncio
async def test_order_placement_429_retries_only_after_order_book_check(
    monkeypatch, accepted_before_429
):
    class NetworkException(Exception):
        code = 429

    runtime, _db, kite, account_settings = _build_simulator(monkeypatch, "monitor")
    original_place_order = kite.place_order
    placement_calls = 0

    def rate_limited_once(**order):
        nonlocal placement_calls
        placement_calls += 1
        if placement_calls == 1:
            if accepted_before_429:
                original_place_order(**order)
            raise NetworkException("Too many requests")
        return original_place_order(**order)

    async def skip_cooldown_for_test(_lane, _monitor, **_kwargs):
        return None

    kite.place_order = rate_limited_once
    monkeypatch.setattr(runtime, "_record_kite_rate_limit", skip_cooldown_for_test)
    monitor = SimpleNamespace(
        owner_id=OWNER_ID,
        context={"api_key": "test-key", "kite": kite},
        account_settings=account_settings,
    )
    order = {
        "variety": "regular",
        "exchange": "NFO",
        "tradingsymbol": BUY_SYMBOL,
        "transaction_type": "BUY",
        "quantity": 25,
        "product": "NRML",
        "order_type": "SL",
        "price": 20,
        "trigger_price": 19.95,
        "validity": "DAY",
        "tag": "SLZTEST429",
    }

    try:
        order_id = await runtime._place_order_with_rate_limit_retry(
            monitor, max_attempts=3, **order
        )
        assert order_id == "placed-1"
        assert placement_calls == (1 if accepted_before_429 else 2)
        assert len(kite.placed) == 1
    finally:
        for lane in tuple(runtime._kite_request_lanes.values()):
            await runtime._stop_kite_request_lane(lane)
        runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_auto_rm_429_does_not_adopt_a_previous_stop_submission(monkeypatch):
    class NetworkException(Exception):
        code = 429

    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    stable_tag = protective_order_tag(OWNER_ID, BUY_SYMBOL, "NRML")
    old_stop = {
        "order_id": "closed-prior-stop",
        "tag": stable_tag,
        "exchange": "NFO",
        "tradingsymbol": BUY_SYMBOL,
        "transaction_type": "BUY",
        "product": "NRML",
        "order_type": "SL",
        "quantity": 25,
        "filled_quantity": 0,
        "pending_quantity": 0,
        "price": 21.05,
        "trigger_price": 21,
        "status": "CANCELLED",
        "variety": "regular",
    }
    kite.order_rows = [old_stop]
    kite.trade_rows = []
    kite.position_rows[0].update({"quantity": -25, "average_price": 20})
    original_place_order = kite.place_order
    placement_calls = 0

    def rate_limited_once(**order):
        nonlocal placement_calls
        placement_calls += 1
        if placement_calls == 1:
            raise NetworkException("Too many requests")
        return original_place_order(**order)

    async def skip_cooldown_for_test(_lane, _monitor, **_kwargs):
        return None

    kite.place_order = rate_limited_once
    monkeypatch.setattr(runtime, "_record_kite_rate_limit", skip_cooldown_for_test)
    monitor = SimpleNamespace(
        owner_id=OWNER_ID,
        context={"api_key": "test-key", "kite": kite},
        account_settings=account_settings,
    )
    mapping = {
        "broker_order_id": old_stop["order_id"],
        "order_tag": stable_tag,
        "status": "CLOSED",
        "retry_count": 0,
    }

    try:
        existing = runtime._find_protective_order(
            kite.order_rows, mapping, stable_tag, BUY_SYMBOL, "NFO", "NRML"
        )
        result = await runtime._ensure_protective_order(
            monitor,
            kite.position_rows[0],
            25,
            20,
            21,
            21.05,
            stable_tag,
            existing,
            mapping,
            account_settings["auto_rm"],
        )

        assert result["status"] == "PROTECTED"
        assert placement_calls == 2
        submitted_tag = kite.placed[0]["tag"]
        assert submitted_tag != stable_tag
        assert submitted_tag.startswith(stable_tag[:11])
        assert len(submitted_tag) <= 20
        saved = db.order_execution_protections.rows[0]
        assert saved["order_tag"] == submitted_tag
        adopted = runtime._find_protective_order(
            kite.order_rows, None, stable_tag, BUY_SYMBOL, "NFO", "NRML"
        )
        assert adopted["order_id"] == result["broker_order_id"]
    finally:
        for lane in tuple(runtime._kite_request_lanes.values()):
            await runtime._stop_kite_request_lane(lane)
        runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_order_placement_429_retries_are_bounded(monkeypatch):
    class NetworkException(Exception):
        code = 429

    runtime, _db, kite, account_settings = _build_simulator(monkeypatch, "monitor")
    placement_calls = 0

    def always_rate_limited(**_order):
        nonlocal placement_calls
        placement_calls += 1
        raise NetworkException("Too many requests")

    async def skip_cooldown_for_test(_lane, _monitor, **_kwargs):
        return None

    kite.place_order = always_rate_limited
    monkeypatch.setattr(runtime, "_record_kite_rate_limit", skip_cooldown_for_test)
    monitor = SimpleNamespace(
        owner_id=OWNER_ID,
        context={"api_key": "test-key", "kite": kite},
        account_settings=account_settings,
    )
    order = {
        "variety": "regular",
        "exchange": "NFO",
        "tradingsymbol": BUY_SYMBOL,
        "transaction_type": "BUY",
        "quantity": 25,
        "product": "NRML",
        "order_type": "SL",
        "price": 20,
        "trigger_price": 19.95,
        "validity": "DAY",
        "tag": "SLZTEST429",
    }

    try:
        with pytest.raises(runtime_module._KitePlacementRateLimitError) as error:
            await runtime._place_order_with_rate_limit_retry(
                monitor, max_attempts=3, **order
            )
        assert error.value.attempts == 3
        assert placement_calls == 3
        assert kite.placed == []
    finally:
        for lane in tuple(runtime._kite_request_lanes.values()):
            await runtime._stop_kite_request_lane(lane)
        runtime._kite_request_lanes.clear()


@pytest.mark.asyncio
async def test_malformed_broker_snapshot_degrades_before_any_order_mutation(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    kite.malformed_positions = True
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_states.rows
            and db.order_execution_states.rows[0].get("features", {}).get("kill_switch", {}).get(
                "protection_status"
            ) == "DEGRADED"
        ))
        assert db.order_execution_states.rows[0]["broker"]["status"] == "DEGRADED"
        assert kite.cancelled == []
        assert kite.placed == []
        assert {
            event.get("event_type") for event in db.order_execution_events.rows
        } == {"runtime_processing_error"}
        assert {
            event.get("feature") for event in db.order_execution_events.rows
        } == {"kill_switch", "auto_rm"}
        assert db.order_execution_protections.rows == []
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_kill_switch_cancel_failure_never_submits_square_off(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    kite.fail_cancel = True
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_events.rows
            and db.order_execution_events.rows[0].get("status") == "DEGRADED"
        ))
        assert kite.cancelled == [{"variety": "regular", "order_id": "buy-1"}]
        assert kite.order_rows[0]["status"] == "OPEN"
        assert not [
            order for order in kite.placed
            if order["transaction_type"] == "SELL" and order["order_type"] == "MARKET"
        ]
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_ambiguous_kill_switch_submission_is_not_retried(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    kite.ambiguous_exit_ack = True
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_events.rows
            and db.order_execution_events.rows[0].get("status") == "ACTION_UNKNOWN"
        ))
        exit_attempts = [
            order for order in kite.placed
            if order["transaction_type"] == "SELL" and order["order_type"] == "MARKET"
        ]
        assert len(exit_attempts) == 1
        assert "square_off_order_id" not in db.order_execution_events.rows[0]

        ticker.emit_order_update(kite.order_rows[0])
        await asyncio.sleep(0.1)
        assert len([
            order for order in kite.placed
            if order["transaction_type"] == "SELL" and order["order_type"] == "MARKET"
        ]) == 1
        assert db.order_execution_events.rows[0]["status"] == "ACTION_UNKNOWN"
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_ambiguous_kill_switch_submission_reconciles_late_order_without_retry(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    account_settings["auto_rm"]["enabled"] = False
    db.order_execution_accounts.rows[0]["auto_rm"]["enabled"] = False
    account_settings["kill_switch"]["mode"] = "live"
    kite.order_rows[0].update({
        "status": "COMPLETE",
        "quantity": 25,
        "filled_quantity": 25,
        "pending_quantity": 0,
    })
    kite.ambiguous_exit_ack = True
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_events.rows
            and db.order_execution_events.rows[0].get("status") == "ACTION_UNKNOWN"
        ))
        exit_attempt = next(
            order for order in kite.placed
            if order["transaction_type"] == "SELL" and order["order_type"] == "MARKET"
        )
        late_exit = {
            **deepcopy(exit_attempt),
            "order_id": "late-visible-exit",
            "status": "COMPLETE",
            "quantity": exit_attempt["quantity"],
            "filled_quantity": exit_attempt["quantity"],
            "pending_quantity": 0,
            "average_price": 20,
        }
        kite.order_rows.append(late_exit)
        kite.order_history_rows[late_exit["order_id"]] = [deepcopy(late_exit)]
        kite.trade_rows.append({
            "order_id": late_exit["order_id"],
            "exchange_timestamp": "2026-11-24 10:01:00",
            "exchange": late_exit["exchange"],
            "tradingsymbol": late_exit["tradingsymbol"],
            "product": late_exit["product"],
            "transaction_type": "SELL",
            "quantity": late_exit["quantity"],
        })
        kite.position_rows[0]["quantity"] = 0

        ticker.emit_order_update(kite.order_rows[0])
        await _wait_until(lambda: (
            db.order_execution_events.rows[0].get("status") == "SQUARED_OFF"
        ))

        exit_attempts = [
            order for order in kite.placed
            if order["transaction_type"] == "SELL" and order["order_type"] == "MARKET"
        ]
        assert len(exit_attempts) == 1
        assert db.order_execution_events.rows[0]["square_off_order_id"] == "late-visible-exit"
        assert db.order_execution_events.rows[0]["square_off_execution_quantity"] == 25
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_ambiguous_kill_switch_ack_reconciles_accepted_order_without_retry(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    kite.ambiguous_exit_ack = True
    kite.accept_ambiguous_exit = True
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_events.rows
            and db.order_execution_events.rows[0].get("status") == "SQUARED_OFF"
        ))
        exit_orders = [
            order for order in kite.order_rows
            if order["transaction_type"] == "SELL"
            and order["order_type"] == "MARKET"
            and order["tradingsymbol"] == BUY_SYMBOL
        ]
        assert len(exit_orders) == 1
        assert exit_orders[0]["status"] == "COMPLETE"
        assert len([
            order for order in kite.placed
            if order["transaction_type"] == "SELL" and order["order_type"] == "MARKET"
        ]) == 1
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_overlapping_scale_in_updates_replace_one_protective_stop(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["kill_switch", "auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]

    try:
        await _wait_until(lambda: (
            db.order_execution_protections.rows
            and db.order_execution_protections.rows[0].get("status") == "PROTECTED"
        ))
        original_stop_id = db.order_execution_protections.rows[0]["broker_order_id"]
        scaled_quantity = 430
        scaled_average = ((19 * 325) + (23 * 65) + (21 * 40)) / scaled_quantity
        short_position = next(
            row for row in kite.position_rows if row["tradingsymbol"] == SHORT_SYMBOL
        )
        short_position.update({"quantity": -scaled_quantity, "average_price": scaled_average})
        scale_orders = [
            {
                "order_id": "scale-in-1",
                "order_timestamp": "2026-11-24 10:02:00",
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "transaction_type": "SELL",
                "order_type": "MARKET",
                "status": "COMPLETE",
                "quantity": 65,
                "filled_quantity": 65,
                "pending_quantity": 0,
                "variety": "regular",
                "tag": "",
            },
            {
                "order_id": "scale-in-2",
                "order_timestamp": "2026-11-24 10:03:00",
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "transaction_type": "SELL",
                "order_type": "MARKET",
                "status": "COMPLETE",
                "quantity": 40,
                "filled_quantity": 40,
                "pending_quantity": 0,
                "variety": "regular",
                "tag": "",
            },
        ]
        kite.order_rows.extend(scale_orders)
        kite.trade_rows.extend([
            {
                "order_id": "scale-in-1",
                "exchange_timestamp": "2026-11-24 10:02:00",
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "transaction_type": "SELL",
                "quantity": 65,
            },
            {
                "order_id": "scale-in-2",
                "exchange_timestamp": "2026-11-24 10:03:00",
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "transaction_type": "SELL",
                "quantity": 40,
            },
        ])

        prior_order_reads = kite.order_reads
        for scale_order in scale_orders:
            ticker.emit_order_update(scale_order)
        await _wait_until(lambda: (
            db.order_execution_protections.rows[0].get("quantity") == scaled_quantity
            and db.order_execution_protections.rows[0].get("status") == "PROTECTED"
            and kite.order_reads >= prior_order_reads + 2
        ))

        active_stops = [
            order for order in kite.order_rows
            if order.get("tradingsymbol") == SHORT_SYMBOL
            and order.get("order_type") == "SL"
            and order.get("status") == "OPEN"
        ]
        assert len(active_stops) == 1
        assert active_stops[0]["quantity"] == scaled_quantity
        assert active_stops[0]["trigger_price"] == 41.55
        assert active_stops[0]["price"] == 41.6
        assert db.order_execution_protections.rows[0]["broker_order_id"] != original_stop_id
        assert sum(
            order["transaction_type"] == "BUY"
            and order.get("order_type") == "SL"
            and order.get("tradingsymbol") == SHORT_SYMBOL
            for order in kite.placed
        ) == 2
        assert sum(item["order_id"] == original_stop_id for item in kite.cancelled) == 1
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "reopen_quantity",
    [200, 325, 430],
    ids=["reopen-smaller", "reopen-same", "reopen-larger"],
)
@pytest.mark.parametrize(
    "partial_close_quantity",
    [25, 105, 440],
    ids=["small-reduction", "medium-reduction", "near-flat-reduction"],
)
async def test_live_auto_rm_reconciles_multi_stage_adjustments(
    monkeypatch, reopen_quantity, partial_close_quantity
):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    account_settings["kill_switch"]["enabled"] = False
    db.order_execution_accounts.rows[0]["kill_switch"]["enabled"] = False
    await runtime._start_monitor(
        OWNER_ID,
        "member",
        {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
        account_settings,
        "fake-credential-fingerprint",
        ["auto_rm"],
    )
    ticker = _FakeTicker.instances[-1]
    short_position = next(
        row for row in kite.position_rows if row["tradingsymbol"] == SHORT_SYMBOL
    )

    def active_stops():
        return [
            order for order in kite.order_rows
            if order.get("tradingsymbol") == SHORT_SYMBOL
            and order.get("order_type") == "SL"
            and order.get("status") == "OPEN"
        ]

    def record_fill(
        order_id, side, quantity, price, timestamp, *, order_quantity=None
    ):
        existing = next(
            (row for row in kite.order_rows if row.get("order_id") == order_id),
            None,
        )
        if existing:
            assert order_quantity == existing["quantity"]
            filled_before = int(existing["filled_quantity"])
            filled_after = filled_before + quantity
            assert filled_after <= existing["quantity"]
            existing.update({
                "filled_quantity": filled_after,
                "pending_quantity": existing["quantity"] - filled_after,
                "status": (
                    "COMPLETE"
                    if filled_after == existing["quantity"]
                    else "OPEN"
                ),
            })
            fill_number = filled_after
            order = existing
        else:
            requested = order_quantity or quantity
            assert quantity <= requested
            order = {
                "order_id": order_id,
                "order_timestamp": timestamp,
                "exchange": "NFO",
                "tradingsymbol": SHORT_SYMBOL,
                "product": "NRML",
                "transaction_type": side,
                "order_type": "MARKET",
                "status": "COMPLETE" if quantity == requested else "OPEN",
                "quantity": requested,
                "filled_quantity": quantity,
                "pending_quantity": requested - quantity,
                "variety": "regular",
                "tag": "",
            }
            kite.order_rows.append(order)
            fill_number = quantity

        kite.trade_rows.append({
            "trade_id": f"{order_id}-fill-{fill_number}",
            "order_id": order_id,
            "exchange_timestamp": f"2026-12-01T{timestamp}+05:30",
            "exchange": "NFO",
            "tradingsymbol": SHORT_SYMBOL,
            "product": "NRML",
            "transaction_type": side,
            "quantity": quantity,
            "price": price,
        })

        current_quantity = int(short_position["quantity"])
        current_average = float(short_position["average_price"] or 0)
        if side == "SELL":
            if current_quantity < 0:
                total_short = abs(current_quantity) + quantity
                current_average = (
                    abs(current_quantity) * current_average + quantity * price
                ) / total_short
                current_quantity -= quantity
            elif current_quantity == 0:
                current_quantity = -quantity
                current_average = price
            else:
                closed = min(current_quantity, quantity)
                current_quantity -= closed
                if quantity > closed:
                    current_quantity = -(quantity - closed)
                    current_average = price
                elif current_quantity == 0:
                    current_average = 0
        else:
            if current_quantity < 0:
                closed = min(abs(current_quantity), quantity)
                current_quantity += closed
                if quantity > closed:
                    current_quantity = quantity - closed
                    current_average = price
                elif current_quantity == 0:
                    current_average = 0
            elif current_quantity == 0:
                current_quantity = quantity
                current_average = price
            else:
                total_long = current_quantity + quantity
                current_average = (
                    current_quantity * current_average + quantity * price
                ) / total_long
                current_quantity = total_long

        short_position.update({
            "quantity": current_quantity,
            "average_price": current_average,
        })
        return order

    async def assert_reprotected(
        order, old_stop_id, expected_quantity, expected_average,
        expected_trigger, expected_basis_source,
    ):
        ticker.emit_order_update(order)

        def protection_ready():
            mapping = db.order_execution_protections.rows[0]
            return (
                mapping.get("status") == "PROTECTED"
                and mapping.get("quantity") == expected_quantity
                and mapping.get("broker_order_id") != old_stop_id
            )

        await _wait_until(protection_ready)
        mapping = db.order_execution_protections.rows[0]
        stops = active_stops()
        assert len(stops) == 1
        assert stops[0]["quantity"] == expected_quantity
        assert stops[0]["trigger_price"] == pytest.approx(expected_trigger)
        assert stops[0]["price"] == pytest.approx(expected_trigger + 0.05)
        assert mapping["average_sell_price"] == pytest.approx(expected_average)
        assert mapping["basis_source"] == expected_basis_source
        return mapping["broker_order_id"], mapping

    try:
        await _wait_until(lambda: (
            db.order_execution_protections.rows
            and db.order_execution_protections.rows[0].get("status") == "PROTECTED"
        ))
        mapping = db.order_execution_protections.rows[0]
        stop_id = mapping["broker_order_id"]
        assert mapping["quantity"] == 325
        assert mapping["average_sell_price"] == 19
        assert active_stops()[0]["trigger_price"] == 40

        first_add = record_fill(
            "adjust-add-partial",
            "SELL",
            65,
            23,
            "10:02:00",
            order_quantity=100,
        )
        stop_id, _ = await assert_reprotected(
            first_add,
            stop_id,
            390,
            (325 * 19 + 65 * 23) / 390,
            41.3,
            "kite_net_average",
        )
        assert first_add["pending_quantity"] == 35
        assert abs(short_position["quantity"]) == 390

        completed_add = record_fill(
            "adjust-add-partial",
            "SELL",
            35,
            24,
            "10:02:30",
            order_quantity=100,
        )
        stop_id, _ = await assert_reprotected(
            completed_add,
            stop_id,
            425,
            (325 * 19 + 65 * 23 + 35 * 24) / 425,
            42.0,
            "kite_net_average",
        )
        assert completed_add["pending_quantity"] == 0

        second_add = record_fill(
            "adjust-add-again", "SELL", 40, 21, "10:03:00"
        )
        first_cycle_average = (325 * 19 + 65 * 23 + 35 * 24 + 40 * 21) / 465
        stop_id, _ = await assert_reprotected(
            second_add,
            stop_id,
            465,
            first_cycle_average,
            42.2,
            "kite_net_average",
        )

        partial_cover = record_fill(
            "adjust-partial-cover",
            "BUY",
            partial_close_quantity,
            10,
            "10:04:00",
        )
        stop_id, _ = await assert_reprotected(
            partial_cover,
            stop_id,
            465 - partial_close_quantity,
            first_cycle_average,
            42.2,
            "kite_net_average",
        )

        close_remaining = record_fill(
            "adjust-close-remaining",
            "BUY",
            465 - partial_close_quantity,
            10.5,
            "10:05:00",
        )
        ticker.emit_order_update(close_remaining)
        await _wait_until(lambda: (
            db.order_execution_protections.rows[0].get("status") == "CLOSED"
            and not active_stops()
        ))

        reopened = record_fill(
            "adjust-reopen",
            "SELL",
            reopen_quantity,
            9.05,
            "10:06:00",
        )
        stop_id, mapping = await assert_reprotected(
            reopened,
            db.order_execution_protections.rows[0].get("broker_order_id"),
            reopen_quantity,
            9.05,
            20.1,
            "trade_fills_after_flat",
        )
        reopened_cycle_id = mapping["basis_cycle_id"]
        assert mapping["basis_fill_count"] == 1

        post_reopen_add = record_fill(
            "adjust-reopen-add",
            "SELL",
            30,
            8.95,
            "10:07:00",
            order_quantity=75,
        )
        first_reopen_average = (
            reopen_quantity * 9.05 + 30 * 8.95
        ) / (reopen_quantity + 30)
        stop_id, mapping = await assert_reprotected(
            post_reopen_add,
            stop_id,
            reopen_quantity + 30,
            first_reopen_average,
            20.05,
            "trade_fills_after_flat",
        )
        assert post_reopen_add["pending_quantity"] == 45
        assert mapping["basis_cycle_id"] == reopened_cycle_id
        assert mapping["basis_fill_count"] == 2

        completed_reopen_add = record_fill(
            "adjust-reopen-add",
            "SELL",
            45,
            9.15,
            "10:07:30",
            order_quantity=75,
        )
        final_reopen_average = (
            reopen_quantity * 9.05 + 30 * 8.95 + 45 * 9.15
        ) / (reopen_quantity + 75)
        stop_id, mapping = await assert_reprotected(
            completed_reopen_add,
            stop_id,
            reopen_quantity + 75,
            final_reopen_average,
            20.1,
            "trade_fills_after_flat",
        )
        assert completed_reopen_add["pending_quantity"] == 0
        assert mapping["basis_cycle_id"] == reopened_cycle_id
        assert mapping["basis_fill_count"] == 3

        final_partial_cover = record_fill(
            "adjust-reopen-partial-cover",
            "BUY",
            20,
            10,
            "10:08:00",
        )
        _, mapping = await assert_reprotected(
            final_partial_cover,
            stop_id,
            reopen_quantity + 55,
            final_reopen_average,
            20.1,
            "trade_fills_after_flat",
        )
        assert mapping["basis_cycle_id"] == reopened_cycle_id
        assert mapping["basis_fill_count"] == 3
    finally:
        await runtime._stop_monitor(OWNER_ID)
    assert ticker.closed is True


@pytest.mark.asyncio
async def test_kite_connection_failure_stays_degraded_and_closes_fake_stream(monkeypatch):
    runtime, db, kite, account_settings = _build_simulator(monkeypatch, "live")
    _FakeTicker.fail_connect = True

    with pytest.raises(TimeoutError, match="simulated Kite connection timeout"):
        await runtime._start_monitor(
            OWNER_ID,
            "member",
            {"api_key": "test-key", "access_token": "fake-token", "kite": kite},
            account_settings,
            "fake-credential-fingerprint",
            ["kill_switch", "auto_rm"],
        )

    assert _FakeTicker.instances[-1].closed is True
    assert OWNER_ID not in runtime._monitors
    assert db.order_execution_states.rows[0]["features"]["kill_switch"]["protection_status"] == "DEGRADED"
    assert kite.cancelled == []
    assert kite.placed == []
