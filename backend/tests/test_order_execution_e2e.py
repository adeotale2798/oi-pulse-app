import asyncio
from copy import deepcopy
from types import ModuleType, SimpleNamespace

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
            return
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
        assert kite.placed == [{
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
            "tag": protective_order_tag(OWNER_ID, "SENSEX26NOV82500PE", "NRML"),
        }]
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
            and kite.order_reads >= prior_order_reads + 3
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
