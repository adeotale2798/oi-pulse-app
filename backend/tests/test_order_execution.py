import asyncio
from copy import deepcopy
import hashlib
from types import SimpleNamespace
from typing import cast

import pytest

from order_execution import (
    DEFAULT_ACCOUNT_SETTINGS,
    DEFAULT_GLOBAL_SETTINGS,
    normalize_runtime_error,
    atm_distance_percentage,
    is_eligible_short_option,
    is_near_atm_index_buy,
    load_account_settings,
    load_global_settings,
    normalize_account_settings,
    normalize_global_settings,
    opening_buy_quantity,
    order_event_key,
    protective_order_tag,
    protective_prices,
    feature_is_available,
    recognized_index_option,
    safe_exit_quantity,
    valid_kite_postback_checksum,
)
from order_execution_runtime import (
    OrderExecutionRuntime,
    _AccountMonitor,
    _next_rate_limit_cooldown,
    _order_update_for_source,
    runtime_error_message,
)
from universe import desk_index_config


INDEX_CONFIGS = {
    "NIFTY": {
        "name": "NIFTY",
        "quote_kind": "index",
        "exchange": "NFO",
        "segment": "NFO-OPT",
    },
    "CRUDEOIL": {
        "name": "CRUDEOIL",
        "quote_kind": "mcx_fut",
        "exchange": "MCX",
        "segment": "MCX-OPT",
    },
}


def test_runtime_errors_show_actionable_safe_messages():
    assert "ValueError" not in runtime_error_message(ValueError("secret broker detail"))
    assert "reconnect Kite" in runtime_error_message(ValueError("secret broker detail"))
    assert "ValueError" not in normalize_runtime_error("ValueError")
    assert "reconnect Kite" in normalize_runtime_error("ValueError")
    assert runtime_error_message(ConnectionError("broker unavailable")) == (
        "Broker connection failed; reconnect Kite and retry."
    )

    class NetworkException(Exception):
        code = 429

    rate_limit_message = runtime_error_message(NetworkException("Too many requests"))
    assert "HTTP 429" in rate_limit_message
    assert "DEGRADED" in rate_limit_message
    assert "Too many requests" not in rate_limit_message
    assert "HTTP 429" not in runtime_error_message(RuntimeError("Too many requests"))


def test_kite_rate_limit_cooldown_is_bounded_and_exponential():
    assert _next_rate_limit_cooldown(0) == 30
    assert _next_rate_limit_cooldown(30) == 60
    assert _next_rate_limit_cooldown(60) == 120
    assert _next_rate_limit_cooldown(120) == 120


def test_default_settings_separate_availability_from_activation():
    assert DEFAULT_GLOBAL_SETTINGS["public_rollout_enabled"] is False
    assert DEFAULT_GLOBAL_SETTINGS["availability"]["kill_switch"] == {
        "admin": True,
        "public": False,
    }
    assert DEFAULT_GLOBAL_SETTINGS["availability"]["auto_rm"] == {
        "admin": True,
        "public": False,
    }
    assert DEFAULT_ACCOUNT_SETTINGS["kill_switch"]["enabled"] is False
    assert DEFAULT_ACCOUNT_SETTINGS["auto_rm"]["enabled"] is False
    assert DEFAULT_ACCOUNT_SETTINGS["auto_rm"]["mode"] == "monitor"
    assert DEFAULT_GLOBAL_SETTINGS["live_execution_allowed"] is False
    assert DEFAULT_GLOBAL_SETTINGS["operator_readiness_confirmed"] is False
    assert "enabled_for_new_users" not in DEFAULT_GLOBAL_SETTINGS["auto_rm"]


def test_legacy_admin_auto_rm_default_cannot_enable_new_accounts():
    legacy = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    legacy["auto_rm"]["enabled_for_new_users"] = True
    assert load_account_settings(None, load_global_settings(legacy))[
        "auto_rm"
    ]["enabled"] is False


def test_legacy_public_availability_is_preserved_by_rollout_migration():
    legacy = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    legacy.pop("public_rollout_enabled")
    legacy["availability"]["auto_rm"]["public"] = True

    migrated = load_global_settings(legacy)

    assert migrated["public_rollout_enabled"] is True
    assert migrated["availability"]["auto_rm"]["public"] is True


def test_public_rollout_master_gates_feature_specific_availability():
    settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    settings["availability"]["kill_switch"]["public"] = True
    settings["public_rollout_enabled"] = False
    assert not feature_is_available("kill_switch", "member", settings)

    settings["public_rollout_enabled"] = True
    assert feature_is_available("kill_switch", "member", settings)
    assert not feature_is_available("auto_rm", "member", settings)


def test_global_settings_validate_defaults_and_reject_unbounded_atm():
    assert normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS)) == DEFAULT_GLOBAL_SETTINGS
    invalid = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    invalid["kill_switch"]["maximum_atm_exclusion_percentage"] = 0.4
    with pytest.raises(ValueError, match="cannot exceed"):
        normalize_global_settings(invalid)


@pytest.mark.parametrize(
    ("path", "value", "message"),
    [
        (("availability", "kill_switch", "public"), 1, "must be booleans"),
        (("kill_switch", "order_types"), ["STOP"], "unsupported"),
        (("auto_rm", "order_type"), "SL-M", "must be SL"),
        (("auto_rm", "limit_offset_ticks"), 0, "from 1 to 20"),
        (("egress_ip_confirmed",), "yes", "must be booleans"),
        (("operator_readiness_confirmed",), "yes", "must be booleans"),
    ],
)
def test_global_settings_reject_invalid_values(path, value, message):
    payload = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    cursor = payload
    for key in path[:-1]:
        cursor = cursor[key]
    cursor[path[-1]] = value
    with pytest.raises(ValueError, match=message):
        normalize_global_settings(payload)


def test_account_settings_accept_defaults_and_live_intent_but_keep_caps():
    global_settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    payload = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    payload["kill_switch"]["mode"] = "live"
    payload["auto_rm"]["mode"] = "live"
    payload["auto_rm"]["multiplier"] = 3.0
    payload["auto_rm"]["additional_premium"] = 2.5

    normalized = normalize_account_settings(payload, global_settings)
    assert normalized["kill_switch"]["mode"] == "live"
    assert normalized["auto_rm"]["multiplier"] == 3.0
    assert normalized["auto_rm"]["additional_premium"] == 2.5
    assert normalized["auto_rm"]["enabled"] is False

    payload["auto_rm"]["multiplier"] = 11
    with pytest.raises(ValueError, match="Admin maximum"):
        normalize_account_settings(payload, global_settings)


def test_account_settings_reject_invalid_activation_and_unknown_orders():
    global_settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    payload = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    payload["kill_switch"]["enabled"] = "true"
    with pytest.raises(ValueError, match="must be a boolean"):
        normalize_account_settings(payload, global_settings)

    payload = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    payload["kill_switch"]["order_types"] = ["STOP"]
    with pytest.raises(ValueError, match="unsupported"):
        normalize_account_settings(payload, global_settings)


def test_saved_account_settings_are_revalidated_against_tightened_admin_limits():
    global_settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    global_settings["kill_switch"]["maximum_atm_exclusion_percentage"] = 0.4
    global_settings["kill_switch"]["atm_exclusion_percentage"] = 0.4
    global_settings = normalize_global_settings(global_settings)
    stored = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    stored["kill_switch"]["atm_exclusion_percentage"] = 0.5

    with pytest.raises(ValueError, match="cannot exceed the Admin maximum"):
        load_account_settings(stored, global_settings)


def test_instrument_resolution_uses_master_fields_not_symbol_spelling():
    option = {
        "name": "NIFTY",
        "exchange": "NFO",
        "segment": "NFO-OPT",
        "instrument_type": "CE",
        "strike": 25000,
        "expiry": "2026-10-29",
        "instrument_token": 123,
        "tradingsymbol": "UNUSUAL-SYMBOL",
        "tick_size": 0.05,
    }
    resolved = recognized_index_option(option, INDEX_CONFIGS)
    assert resolved == {
        "index": "NIFTY",
        "strike": 25000.0,
        "option_type": "CE",
        "expiry": "2026-10-29",
        "exchange": "NFO",
        "segment": "NFO-OPT",
        "instrument_token": 123,
        "tradingsymbol": "UNUSUAL-SYMBOL",
        "tick_size": 0.05,
    }
    assert recognized_index_option({**option, "instrument_type": "FUT"}, INDEX_CONFIGS) is None
    assert recognized_index_option({**option, "name": "CRUDEOIL"}, INDEX_CONFIGS) is None
    assert recognized_index_option({**option, "instrument_token": 0}, INDEX_CONFIGS) is None
    assert recognized_index_option({**option, "expiry": None}, INDEX_CONFIGS) is None


def test_sensex_option_resolves_against_live_desk_configuration():
    option = {
        "name": "",
        "exchange": "BFO",
        "segment": "BFO-OPT",
        "instrument_type": "PE",
        "strike": 82500,
        "expiry": "2026-11-26",
        "instrument_token": 123,
        "tradingsymbol": "SENSEX26NOV82500PE",
    }

    resolved = recognized_index_option(option, desk_index_config())

    assert resolved is not None
    assert resolved["index"] == "SENSEX"
    assert resolved["exchange"] == "BFO"
    assert resolved["segment"] == "BFO-OPT"
    assert resolved["strike"] == 82500
    assert resolved["option_type"] == "PE"


def test_unnamed_index_option_uses_longest_configured_symbol_prefix():
    option = {
        "name": "",
        "exchange": "NFO",
        "segment": "NFO-OPT",
        "instrument_type": "CE",
        "strike": 52000,
        "expiry": "2026-11-26",
        "instrument_token": 456,
        "tradingsymbol": "BANKNIFTY26NOV52000CE",
    }

    resolved = recognized_index_option(option, desk_index_config())

    assert resolved is not None
    assert resolved["index"] == "BANKNIFTY"
    assert recognized_index_option(
        {**option, "tradingsymbol": "UNRELATED26NOV52000CE"},
        desk_index_config(),
    ) is None


def test_atm_math_and_kill_switch_eligibility_use_spot_and_config():
    assert atm_distance_percentage(24875, 25000) == pytest.approx(0.5)
    contract = {"index": "NIFTY", "strike": 25125}
    settings = DEFAULT_ACCOUNT_SETTINGS["kill_switch"]
    order = {"transaction_type": "BUY", "order_type": "MARKET", "tradingsymbol": "NIFTY"}
    assert is_near_atm_index_buy(order=order, contract=contract, spot=25000, settings=settings) == (
        True,
        pytest.approx(0.5),
    )
    assert is_near_atm_index_buy(
        order={**order, "transaction_type": "SELL"},
        contract=contract,
        spot=25000,
        settings=settings,
    ) == (False, None)
    assert is_near_atm_index_buy(
        order={**order, "tradingsymbol": "NIFTY", "tag": "HEDGE"},
        contract=contract,
        spot=25000,
        settings={**settings, "allowlisted_tags": ["HEDGE"]},
    ) == (False, None)
    assert is_near_atm_index_buy(
        order=order,
        contract={**contract, "index": "SENSEX"},
        spot=25000,
        settings={**settings, "indices": {**settings["indices"], "SENSEX": False}},
    ) == (False, None)


@pytest.mark.parametrize(
    ("before", "filled", "after", "expected"),
    [
        (-50, 30, -20, 0),
        (-50, 70, 20, 20),
        (-325, 250, -75, 0),
        (-325, 600, 275, 275),
        (-100, 150, 50, 50),
        (50, 20, 70, 20),
        (100, 100, 200, 100),
        (0, 40, 35, 35),
        (0, 10, -5, 0),
    ],
)
def test_opening_quantity_excludes_buybacks_and_caps_exit(before, filled, after, expected):
    assert opening_buy_quantity(before, filled, after) == expected


def test_exit_quantity_never_exceeds_confirmed_long_position():
    assert safe_exit_quantity(25, 12) == 12
    assert safe_exit_quantity(25, 0) == 0
    assert safe_exit_quantity(25, -1) == 0


def test_protective_prices_round_buy_trigger_down_and_limit_up():
    assert protective_prices(19, 2, 0, 0.05) == (38.0, 38.05)
    assert protective_prices(19, 2, 3, 0.05) == (41.0, 41.05)
    assert protective_prices(19.03, 2, 0.02, 0.05, 2) == (38.05, 38.15)
    with pytest.raises(ValueError, match="tick size"):
        protective_prices(19, 2, 0, 0)


def test_auto_rm_only_accepts_recognized_short_index_options():
    settings = DEFAULT_ACCOUNT_SETTINGS["auto_rm"]
    contract = {
        "option_type": "CE",
        "segment": "NFO-OPT",
        "exchange": "NFO",
    }
    assert is_eligible_short_option({"quantity": -50}, contract, settings)
    assert not is_eligible_short_option({"quantity": 50}, contract, settings)
    assert not is_eligible_short_option({"quantity": -50}, None, settings)
    assert not is_eligible_short_option(
        {"quantity": -50}, {**contract, "segment": "NFO-FUT"}, settings
    )


def test_idempotency_key_and_protective_tag_are_account_scoped():
    order = {
        "order_id": "123",
        "status": "OPEN",
        "filled_quantity": 0,
        "pending_quantity": 50,
        "average_price": 0,
        "exchange_update_timestamp": "2026-10-01 09:20:00",
    }
    assert order_event_key("member-a", order) == order_event_key("member-a", dict(order))
    assert order_event_key("member-a", order) != order_event_key("member-b", order)
    with pytest.raises(ValueError, match="identifiers"):
        order_event_key("member-a", {"status": "OPEN"})
    assert len(protective_order_tag("member-a", "NIFTY", "NRML")) <= 20
    assert protective_order_tag("member-a", "NIFTY", "NRML") != protective_order_tag(
        "member-b", "NIFTY", "NRML"
    )


def test_kite_postback_checksum_rejects_tampering_and_missing_fields():
    fields = {
        "order_id": "order-1",
        "order_timestamp": "2026-10-01 09:20:00",
    }
    secret = "test-api-secret"
    checksum = hashlib.sha256(
        f"{fields['order_id']}{fields['order_timestamp']}{secret}".encode()
    ).hexdigest()

    assert valid_kite_postback_checksum({**fields, "checksum": checksum}, secret)
    assert not valid_kite_postback_checksum({**fields, "checksum": "0" * 64}, secret)
    assert not valid_kite_postback_checksum({"checksum": checksum}, secret)


def test_postback_order_metadata_is_taken_from_the_broker_order_book():
    event_order = {
        "order_id": "order-1",
        "tradingsymbol": "FORGED",
        "status": "COMPLETE",
        "filled_quantity": 1000,
    }
    broker_order = {
        "order_id": "order-1",
        "tradingsymbol": "NIFTY26OCT25000CE",
        "status": "OPEN",
        "filled_quantity": 0,
    }

    assert _order_update_for_source(
        event_order, [broker_order], from_postback=True
    ) is broker_order
    assert _order_update_for_source(
        event_order, [], from_postback=True
    ) is None
    assert _order_update_for_source(
        event_order, [], from_postback=False
    ) is event_order


def test_unmonitored_postback_history_does_not_trust_unsigned_fields():
    class Events:
        update = None

        async def update_one(self, query, update, upsert):
            self.update = (query, update, upsert)

    events = Events()
    runtime = OrderExecutionRuntime(
        SimpleNamespace(order_execution_events=events),
        None,
        None,
        None,
        None,
        None,
    )
    payload = {
        "order_id": "signed-order-id",
        "tradingsymbol": "UNSIGNED-SYMBOL",
        "status": "COMPLETE",
    }

    asyncio.run(runtime._persist_unmonitored_update("member:1", payload, unverified=True))

    values = events.update[1]["$setOnInsert"]
    assert values["status"] == "UNVERIFIED_POSTBACK"
    assert values["broker_order_id"] == "signed-order-id"
    assert "trading_symbol" not in values
    assert "order_status" not in values


class _MemoryCollection:
    def __init__(self):
        self.updates = []

    async def update_one(self, query, update, upsert=False):
        self.updates.append((query, update, upsert))


class _MemoryKiteRequestLimits:
    def __init__(self):
        self.rows = {}

    async def update_one(self, query, update, upsert=False):
        key = query["_id"]
        row = self.rows.get(key)
        if row is None:
            if not upsert:
                return SimpleNamespace(matched_count=0)
            row = {"_id": key}
            self.rows[key] = row
            for name, value in (update.get("$setOnInsert") or {}).items():
                row[name] = deepcopy(value)
        row.update(deepcopy(update.get("$set") or {}))
        for name in (update.get("$unset") or {}):
            row.pop(name, None)
        return SimpleNamespace(matched_count=1)

    async def find_one_and_update(self, query, update, return_document=None):
        row = self.rows.get(query["_id"])
        if row is None or row["lock_expires_at"] > query["lock_expires_at"]["$lte"]:
            return None
        row.update(deepcopy(update.get("$set") or {}))
        return deepcopy(row)


class _FakeKite:
    def __init__(self, history_status="OPEN", place_error=False):
        self.history_status = history_status
        self.place_error = place_error
        self.placed = []
        self.cancelled = []

    def place_order(self, **kwargs):
        self.placed.append(kwargs)
        if self.place_error:
            raise TimeoutError("ambiguous request timeout")
        return f"sl-{len(self.placed)}"

    def order_history(self, order_id):
        return [{
            "order_id": order_id,
            "status": self.history_status,
            "status_message": "test rejection" if self.history_status == "REJECTED" else "",
        }]

    def cancel_order(self, **kwargs):
        self.cancelled.append(kwargs)

    def positions(self):
        return {
            "net": [{
                "exchange": "NFO",
                "tradingsymbol": "NIFTY-TEST",
                "product": "NRML",
                "quantity": -25,
                "average_price": 20,
            }]
        }

    def trades(self):
        return []

    def orders(self):
        return []


def _runtime_for_fake_kite(kite):
    db = SimpleNamespace(
        order_execution_protections=_MemoryCollection(),
        order_execution_events=_MemoryCollection(),
        order_execution_request_limits=_MemoryKiteRequestLimits(),
    )

    async def account_provider(_owner):
        return None

    async def settings_provider():
        return {}

    runtime = OrderExecutionRuntime(
        db,
        account_provider=account_provider,
        settings_provider=settings_provider,
        instrument_provider=lambda: [{
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "tick_size": 0.05,
        }],
        index_config_provider=lambda: {},
        live_gate=lambda _settings, _role: False,
        order_session_open_provider=lambda: True,
    )
    monitor = cast(
        _AccountMonitor,
        SimpleNamespace(owner_id="member:one", context={"kite": kite}),
    )
    return runtime, db, monitor


def test_instrument_master_map_is_cached_between_reconciliations():
    provider_calls = 0

    def instruments():
        nonlocal provider_calls
        provider_calls += 1
        return [{
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "tick_size": 0.05,
        }]

    async def account_provider(_owner):
        return None

    async def settings_provider():
        return {}

    runtime = OrderExecutionRuntime(
        SimpleNamespace(),
        account_provider=account_provider,
        settings_provider=settings_provider,
        instrument_provider=instruments,
        index_config_provider=lambda: {},
        live_gate=lambda _settings, _role: False,
        order_session_open_provider=lambda: True,
    )

    first = runtime._instrument_map()
    second = runtime._instrument_map()

    assert first is second
    assert provider_calls == 1


def test_auto_rm_places_confirmed_account_scoped_stop_for_actual_short_quantity():
    kite = _FakeKite()
    runtime, db, monitor = _runtime_for_fake_kite(kite)
    settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"])

    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        50,
        19,
        38,
        38.05,
        "SLZRMTEST",
        None,
        None,
        settings,
    ))

    assert result["status"] == "PROTECTED"
    assert len(kite.placed) == 1
    assert kite.placed[0]["transaction_type"] == "BUY"
    assert kite.placed[0]["quantity"] == 50
    assert kite.placed[0]["product"] == "NRML"
    assert kite.placed[0]["order_type"] == "SL"
    assert kite.placed[0]["trigger_price"] == 38
    assert db.order_execution_protections.updates[-1][1]["$set"]["broker_order_id"] == "sl-1"


def test_auto_rm_does_not_duplicate_a_matching_open_protective_order():
    kite = _FakeKite()
    runtime, _, monitor = _runtime_for_fake_kite(kite)

    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        50,
        19,
        38,
        38.05,
        "SLZRMTEST",
        {
            "order_id": "sl-existing",
            "status": "OPEN",
            "pending_quantity": 50,
            "trigger_price": 38,
            "variety": "regular",
        },
        {"retry_count": 0},
        deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"]),
    ))

    assert result["status"] == "PROTECTED"
    assert kite.placed == []
    assert kite.cancelled == []


def test_auto_rm_keeps_matching_open_pending_stop_without_claiming_protection():
    kite = _FakeKite()
    runtime, db, monitor = _runtime_for_fake_kite(kite)

    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        50,
        19,
        38,
        38.05,
        "SLZRMTEST",
        {
            "order_id": "sl-pending",
            "status": "OPEN PENDING",
            "quantity": 50,
            "filled_quantity": 0,
            "trigger_price": 38,
            "variety": "regular",
        },
        {"retry_count": 0},
        deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"]),
    ))

    assert result["status"] == "PENDING"
    assert "confirmation is still pending" in result["error"]
    assert kite.placed == []
    assert kite.cancelled == []
    assert db.order_execution_protections.updates[-1][1]["$set"]["status"] == "PENDING"


def test_auto_rm_resizes_changed_open_pending_stop_only_after_cancel_confirmation():
    kite = _FakeKite()
    runtime, db, monitor = _runtime_for_fake_kite(kite)

    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        75,
        19,
        38,
        38.05,
        "SLZRMTEST",
        {
            "order_id": "sl-pending",
            "status": "OPEN PENDING",
            "quantity": 50,
            "pending_quantity": 50,
            "trigger_price": 38,
            "variety": "regular",
        },
        {"retry_count": 0},
        deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"]),
    ))

    assert result["status"] == "REJECTED"
    assert result["error"] == "Broker has not confirmed protective-order cancellation"
    assert kite.cancelled == [{"variety": "regular", "order_id": "sl-pending"}]
    assert kite.placed == []


def test_auto_rm_replaces_a_rejected_order_once_and_obeys_retry_bound():
    kite = _FakeKite()
    runtime, _, monitor = _runtime_for_fake_kite(kite)
    settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"])

    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        25,
        20,
        40,
        40.05,
        "SLZRMTEST",
        {"order_id": "sl-rejected", "status": "REJECTED", "pending_quantity": 0},
        {"retry_count": 0},
        settings,
    ))
    assert result["status"] == "PROTECTED"
    assert len(kite.placed) == 1

    stopped = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        25,
        20,
        40,
        40.05,
        "SLZRMTEST",
        None,
        {"retry_count": 3},
        settings,
    ))
    assert stopped["status"] == "REJECTED"
    assert len(kite.placed) == 1


def test_auto_rm_does_not_retry_an_ambiguous_submission_without_reconciliation():
    kite = _FakeKite(place_error=True)
    runtime, db, monitor = _runtime_for_fake_kite(kite)
    args = (
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        25,
        20,
        40,
        40.05,
        "SLZRMTEST",
    )
    settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"])

    first = asyncio.run(runtime._ensure_protective_order(
        *args,
        None,
        None,
        settings,
    ))
    assert first["status"] == "DEGRADED"
    assert db.order_execution_protections.updates[-1][1]["$set"]["status"] == "ACTION_UNKNOWN"

    second = asyncio.run(runtime._ensure_protective_order(
        *args,
        None,
        {"status": "ACTION_UNKNOWN", "retry_count": 0},
        settings,
    ))
    assert second["status"] == "DEGRADED"
    assert len(kite.placed) == 1


def test_auto_rm_reconciles_partial_stop_fill_before_replacing_quantity():
    class PartialFillKite(_FakeKite):
        def __init__(self):
            super().__init__()
            self.current_quantity = -25
            self.order_rows = [{
                "order_id": "sl-old",
                "status": "OPEN",
                "quantity": 50,
                "filled_quantity": 25,
                "pending_quantity": 25,
                "trigger_price": 38,
                "variety": "regular",
            }]

        def cancel_order(self, **kwargs):
            super().cancel_order(**kwargs)
            self.order_rows[0]["status"] = "CANCELLED"
            self.order_rows[0]["pending_quantity"] = 0

        def orders(self):
            return [dict(row) for row in self.order_rows]

        def positions(self):
            return {
                "net": [{
                    "exchange": "NFO",
                    "tradingsymbol": "NIFTY-TEST",
                    "product": "NRML",
                    "quantity": self.current_quantity,
                    "average_price": 20,
                }]
            }

        def trades(self):
            return [{
                "order_id": "sl-old",
                "transaction_type": "BUY",
                "quantity": 25,
            }]

    kite = PartialFillKite()
    runtime, _, monitor = _runtime_for_fake_kite(kite)
    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        50,
        19,
        38,
        38.05,
        "SLZRMTEST",
        kite.order_rows[0],
        {"broker_order_id": "sl-old", "retry_count": 0},
        deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"]),
    ))

    assert result["status"] == "PROTECTED"
    assert len(kite.placed) == 1
    assert kite.placed[0]["quantity"] == 25
    assert kite.placed[0]["trigger_price"] == 40

    flat_kite = PartialFillKite()
    flat_kite.current_quantity = 0
    flat_runtime, _, flat_monitor = _runtime_for_fake_kite(flat_kite)
    closed = asyncio.run(flat_runtime._ensure_protective_order(
        flat_monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        50,
        19,
        38,
        38.05,
        "SLZRMTEST",
        flat_kite.order_rows[0],
        {"broker_order_id": "sl-old", "retry_count": 0},
        deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"]),
    ))

    assert closed == {"status": "CLOSED"}
    assert flat_kite.placed == []


def test_auto_rm_resizes_scale_in_from_reconciled_weighted_average():
    class ScaleInKite(_FakeKite):
        def __init__(self):
            super().__init__()
            self.old_order = {
                "order_id": "sl-old",
                "status": "OPEN",
                "quantity": 325,
                "filled_quantity": 0,
                "pending_quantity": 325,
                "trigger_price": 40,
                "variety": "regular",
            }

        def cancel_order(self, **kwargs):
            super().cancel_order(**kwargs)
            self.old_order["status"] = "CANCELLED"
            self.old_order["pending_quantity"] = 0

        def orders(self):
            return [dict(self.old_order)]

        def positions(self):
            return {
                "net": [{
                    "exchange": "NFO",
                    "tradingsymbol": "NIFTY-TEST",
                    "product": "NRML",
                    "quantity": -390,
                    "average_price": ((19 * 325) + (23 * 65)) / 390,
                }]
            }

    kite = ScaleInKite()
    runtime, _, monitor = _runtime_for_fake_kite(kite)
    weighted_average = ((19 * 325) + (23 * 65)) / 390
    trigger, limit = protective_prices(weighted_average, 2, 2, 0.05, 1)
    auto_rm_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"])
    auto_rm_settings["additional_premium"] = 2

    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        390,
        weighted_average,
        trigger,
        limit,
        "SLZRMTEST",
        dict(kite.old_order),
        {
            "broker_order_id": "sl-old",
            "status": "PROTECTED",
            "retry_count": 0,
            "quantity": 325,
        },
        auto_rm_settings,
    ))

    assert result == {
        "status": "PROTECTED",
        "broker_order_id": "sl-1",
        "quantity": 390,
    }
    assert kite.cancelled == [{"variety": "regular", "order_id": "sl-old"}]
    assert len(kite.placed) == 1
    assert kite.placed[0]["quantity"] == 390
    assert kite.placed[0]["trigger_price"] == 41.3
    assert kite.placed[0]["price"] == 41.35


def test_auto_rm_reconciles_reopened_cycle_basis_from_complete_fills():
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -325,
        "average_price": 6.89,
    }
    orders = [
        {
            "order_id": "buy-close",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 520,
        },
        {
            "order_id": "sell-reopen",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 325,
        },
    ]
    trades = [
        {
            "trade_id": "trade-buy-close",
            "order_id": "buy-close",
            "exchange_timestamp": "2026-12-01T12:17:14+05:30",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "transaction_type": "BUY",
            "quantity": 520,
            "price": 11.35,
        },
        {
            "trade_id": "trade-sell-reopen",
            "order_id": "sell-reopen",
            "exchange_timestamp": "2026-12-01T12:17:51+05:30",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "transaction_type": "SELL",
            "quantity": 325,
            "price": 9.05,
        },
    ]

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "RECONCILED"
    assert basis["average_sell_price"] == 9.05
    assert basis["broker_average_sell_price"] == 6.89
    assert basis["basis_source"] == "trade_fills_after_flat"
    assert basis["basis_cycle_id"]
    assert "differs from the verified reopened-cycle fill VWAP" in basis["warning"]
    trigger, _ = protective_prices(basis["average_sell_price"], 2, 0, 0.05, 1)
    assert trigger == 18.1


def test_auto_rm_does_not_mix_fills_from_another_product():
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -325,
        "average_price": 6.89,
    }
    orders = [{
        "order_id": "mis-sell",
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "MIS",
        "filled_quantity": 325,
    }]
    trades = [{
        "trade_id": "mis-sell-fill",
        "order_id": "mis-sell",
        "exchange_timestamp": "2026-12-01T12:17:51+05:30",
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "MIS",
        "transaction_type": "SELL",
        "quantity": 325,
        "price": 9.05,
    }]

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "BROKER_AVERAGE"
    assert basis["average_sell_price"] == 6.89
    assert basis["basis_source"] == "kite_net_average"


@pytest.mark.parametrize("reopen_quantity", [325, 520, 600])
def test_auto_rm_replays_reopen_smaller_same_and_larger_than_closed_cycle(
    reopen_quantity,
):
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -reopen_quantity,
        "average_price": 9.05,
    }
    orders = [
        {
            "order_id": "buy-close",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 520,
        },
        {
            "order_id": "sell-reopen",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": reopen_quantity,
        },
    ]
    trades = [
        {
            "trade_id": "trade-buy-close",
            "order_id": "buy-close",
            "exchange_timestamp": "2026-12-01T12:17:14+05:30",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "transaction_type": "BUY",
            "quantity": 520,
            "price": 11.35,
        },
        {
            "trade_id": "trade-sell-reopen",
            "order_id": "sell-reopen",
            "exchange_timestamp": "2026-12-01T12:17:51+05:30",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "transaction_type": "SELL",
            "quantity": reopen_quantity,
            "price": 9.05,
        },
    ]

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "RECONCILED"
    assert basis["average_sell_price"] == 9.05
    assert basis["basis_fill_count"] == 1


def test_auto_rm_uses_only_post_reversal_short_fills_as_new_basis():
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -325,
        "average_price": 9.05,
    }
    fills = [
        ("buy-reverse", "buy-reverse-fill", "BUY", 600, 11.35, "12:17:14"),
        ("sell-reverse", "sell-reverse-fill", "SELL", 600, 9.05, "12:18:00"),
    ]
    orders = [{
        "order_id": order_id,
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "filled_quantity": quantity,
    } for order_id, _, _, quantity, _, _ in fills]
    trades = [{
        "trade_id": trade_id,
        "order_id": order_id,
        "exchange_timestamp": f"2026-12-01T{timestamp}+05:30",
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "transaction_type": side,
        "quantity": quantity,
        "price": price,
    } for order_id, trade_id, side, quantity, price, timestamp in fills]

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "RECONCILED"
    assert basis["average_sell_price"] == 9.05
    assert basis["basis_fill_count"] == 1


def test_auto_rm_weights_opening_fills_after_reopen_and_partial_close():
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -360,
        "average_price": 9.09,
    }
    fills = [
        ("close", "close-fill", "BUY", 520, 11.35, "12:17:14"),
        ("open-one", "open-fill-one", "SELL", 390, 9.05, "12:17:51"),
        ("reduce", "reduce-fill", "BUY", 130, 10.00, "12:18:10"),
        ("open-two", "open-fill-two", "SELL", 100, 9.20, "12:18:30"),
    ]
    orders = [{
        "order_id": order_id,
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "filled_quantity": quantity,
    } for order_id, _, _, quantity, _, _ in fills]
    trades = [{
        "trade_id": trade_id,
        "order_id": order_id,
        "exchange_timestamp": f"2026-12-01T{timestamp}+05:30",
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "transaction_type": side,
        "quantity": quantity,
        "price": price,
    } for order_id, trade_id, side, quantity, price, timestamp in fills]

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "RECONCILED"
    assert basis["average_sell_price"] == pytest.approx(
        ((260 * 9.05) + (100 * 9.20)) / 360
    )
    assert basis["basis_fill_count"] == 2


@pytest.mark.parametrize("field", ["trade_id", "exchange_timestamp", "price"])
def test_auto_rm_rejects_reopen_when_fill_identity_or_ordering_is_missing(
    field
):
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -325,
        "average_price": 9.05,
    }
    orders = [
        {
            "order_id": "buy-close",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 520,
        },
        {
            "order_id": "sell-reopen",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 325,
        },
    ]
    trades = [
        {
            "trade_id": "trade-buy-close",
            "order_id": "buy-close",
            "exchange_timestamp": "2026-12-01T12:17:14+05:30",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "transaction_type": "BUY",
            "quantity": 520,
            "price": 11.35,
        },
        {
            "trade_id": "trade-sell-reopen",
            "order_id": "sell-reopen",
            "exchange_timestamp": "2026-12-01T12:17:51+05:30",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "transaction_type": "SELL",
            "quantity": 325,
            "price": 9.05,
        },
    ]
    trades[-1].pop(field)

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "DEGRADED"


def test_auto_rm_rejects_opposing_fills_with_ambiguous_same_timestamp():
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -325,
        "average_price": 9.05,
    }
    timestamp = "2026-12-01T12:17:14+05:30"
    orders = [
        {
            "order_id": order_id,
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": quantity,
        }
        for order_id, quantity in (("buy-close", 520), ("sell-reopen", 325))
    ]
    trades = [
        {
            "trade_id": trade_id,
            "order_id": order_id,
            "exchange_timestamp": timestamp,
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "transaction_type": side,
            "quantity": quantity,
            "price": price,
        }
        for trade_id, order_id, side, quantity, price in (
            ("trade-buy-close", "buy-close", "BUY", 520, 11.35),
            ("trade-sell-reopen", "sell-reopen", "SELL", 325, 9.05),
        )
    ]

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "DEGRADED"
    assert "share a timestamp" in basis["error"]


def test_auto_rm_rejects_reopen_basis_when_trade_book_is_incomplete():
    runtime, _, _ = _runtime_for_fake_kite(_FakeKite())
    position = {
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -325,
        "average_price": 6.89,
    }
    orders = [
        {
            "order_id": "buy-close",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 520,
        },
        {
            "order_id": "sell-reopen",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 325,
        },
    ]
    trades = [{
        "trade_id": "trade-buy-close",
        "order_id": "buy-close",
        "exchange_timestamp": "2026-12-01T12:17:14+05:30",
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "transaction_type": "BUY",
        "quantity": 520,
        "price": 11.35,
    }]

    basis = runtime._resolve_auto_rm_basis(
        "member:one", position, trades, orders, 0.05, None
    )

    assert basis["status"] == "DEGRADED"
    assert "filled quantities do not match" in basis["error"]


def test_auto_rm_does_not_change_stops_when_reopen_fills_are_incomplete():
    kite = _FakeKite()
    runtime, db, monitor = _runtime_for_fake_kite(kite)
    instrument = {
        "exchange": "NFO",
        "segment": "NFO-OPT",
        "name": "NIFTY",
        "tradingsymbol": "NIFTY-TEST",
        "instrument_type": "PE",
        "strike": 22000,
        "instrument_token": 123,
        "expiry": "2026-12-31",
        "tick_size": 0.05,
    }
    runtime.instrument_provider = lambda: [instrument]
    runtime.index_config_provider = lambda: {
        "NIFTY": {
            "name": "NIFTY",
            "quote_kind": "index",
            "exchange": "NFO",
            "segment": "NFO-OPT",
        }
    }
    runtime._instrument_map_cache = None
    settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    settings["auto_rm"]["enabled"] = True
    settings["auto_rm"]["mode"] = "live"
    settings["auto_rm"]["adopt_existing_positions"] = True
    monitor.account_settings = settings
    monitor.role = "member"
    runtime.live_gate = lambda _settings, _role: True

    async def empty_protections(_length):
        return []

    async def no_account(_query, _projection):
        return None

    class _Cursor:
        async def to_list(self, length):
            return await empty_protections(length)

    db.order_execution_protections.find = lambda *_args, **_kwargs: _Cursor()
    db.order_execution_accounts = SimpleNamespace(find_one=no_account)
    db.order_execution_states = _MemoryCollection()
    ensure_calls = []

    async def ensure_protective_order(*args, **kwargs):
        ensure_calls.append((args, kwargs))
        return {"status": "PROTECTED", "broker_order_id": "unexpected"}

    async def publish(*_args, **_kwargs):
        return None

    runtime._ensure_protective_order = ensure_protective_order
    runtime._publish = publish
    orders = [
        {
            "order_id": "buy-close",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 520,
            "status": "COMPLETE",
            "transaction_type": "BUY",
        },
        {
            "order_id": "sell-reopen",
            "exchange": "NFO",
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "filled_quantity": 325,
            "status": "COMPLETE",
            "transaction_type": "SELL",
        },
    ]
    trades = [{
        "trade_id": "trade-buy-close",
        "order_id": "buy-close",
        "exchange_timestamp": "2026-12-01T12:17:14+05:30",
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "transaction_type": "BUY",
        "quantity": 520,
        "price": 11.35,
    }]
    positions = [{
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -325,
        "average_price": 6.89,
    }]

    asyncio.run(runtime._reconcile_auto_rm(
        monitor, positions, trades, orders, DEFAULT_GLOBAL_SETTINGS
    ))

    reconciled = db.order_execution_states.updates[-1][1]["$set"][
        "features.auto_rm.positions"
    ]
    assert reconciled[0]["status"] == "DEGRADED"
    assert "filled quantities do not match" in reconciled[0]["error"]
    assert ensure_calls == []
    assert kite.placed == []
    assert kite.cancelled == []


def test_auto_rm_does_not_replace_an_expired_day_stop_after_market_close():
    kite = _FakeKite()
    runtime, db, monitor = _runtime_for_fake_kite(kite)
    runtime.order_session_open_provider = lambda: False
    expired = {
        "order_id": "sl-expired",
        "status": "EXPIRED",
        "quantity": 25,
        "filled_quantity": 0,
        "pending_quantity": 0,
        "trigger_price": 38,
        "variety": "regular",
    }

    result = asyncio.run(runtime._ensure_protective_order(
        monitor,
        {"tradingsymbol": "NIFTY-TEST", "exchange": "NFO", "product": "NRML"},
        25,
        20,
        40,
        40.05,
        "SLZRMTEST",
        expired,
        {"broker_order_id": "sl-expired", "status": "PROTECTED", "retry_count": 0},
        deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"]),
    ))

    assert result["status"] == "DEFERRED"
    assert kite.placed == []
    assert db.order_execution_protections.updates[-1][1]["$set"]["status"] == "DEFERRED"


def test_auto_rm_lists_exact_pending_sell_entries_without_protecting_unfilled_quantity():
    runtime, _, _monitor = _runtime_for_fake_kite(_FakeKite())
    settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"])
    instruments = {
        ("NFO", "NIFTY-TEST"): {
            "exchange": "NFO",
            "segment": "NFO-OPT",
            "name": "NIFTY",
            "tradingsymbol": "NIFTY-TEST",
            "instrument_type": "PE",
            "strike": 22000,
            "instrument_token": 123,
            "expiry": "2026-12-31",
            "tick_size": 0.05,
        }
    }
    runtime.index_config_provider = lambda: {
        "NIFTY": {
            "name": "NIFTY",
            "quote_kind": "index",
            "exchange": "NFO",
            "segment": "NFO-OPT",
        }
    }

    pending = runtime._pending_short_sell_orders(
        [{
            "order_id": "entry-1",
            "tradingsymbol": "NIFTY-TEST",
            "exchange": "NFO",
            "product": "NRML",
            "transaction_type": "SELL",
            "status": "OPEN",
            "quantity": 390,
            "filled_quantity": 325,
            "pending_quantity": 65,
        }],
        instruments,
        settings,
    )

    assert pending == [{
        "order_id": "entry-1",
        "tradingsymbol": "NIFTY-TEST",
        "exchange": "NFO",
        "product": "NRML",
        "index": "NIFTY",
        "strike": 22000.0,
        "option_type": "PE",
        "expiry": "2026-12-31",
        "quantity": 390,
        "filled_quantity": 325,
        "pending_quantity": 65,
        "status": "OPEN",
    }]


def test_auto_rm_pauses_on_manual_stop_cancellation_until_explicit_resume_or_flat():
    class Cursor:
        def __init__(self, rows):
            self.rows = rows

        async def to_list(self, length):
            return self.rows[:length]

    class Protections:
        def __init__(self, mapping):
            self.mapping = mapping

        def find(self, _query, _projection=None):
            return Cursor([dict(self.mapping)])

    class Accounts:
        async def find_one(self, *_args, **_kwargs):
            return None

    class States:
        def __init__(self):
            self.updates = []

        async def update_one(self, query, update, upsert=False):
            self.updates.append((query, update, upsert))

    mapping = {
        "owner_id": "member:one",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "exchange": "NFO",
        "broker_order_id": "sl-old",
        "order_tag": "SLZRMTEST",
        "quantity": 325,
        "average_sell_price": 19,
        "trigger_price": 40,
        "limit_price": 40.05,
        "status": "PROTECTED",
        "replacement_pending": False,
    }
    kite = _FakeKite()
    kite.orders = lambda: [{
        "order_id": "sl-old",
        "tradingsymbol": "NIFTY-TEST",
        "exchange": "NFO",
        "product": "NRML",
        "transaction_type": "BUY",
        "order_type": "SL",
        "status": "CANCELLED",
        "quantity": 325,
        "filled_quantity": 0,
        "pending_quantity": 0,
        "trigger_price": 40,
        "variety": "regular",
        "tag": "SLZRMTEST",
    }]
    kite.order_history = lambda _order_id: kite.orders()
    states = States()
    runtime = OrderExecutionRuntime(
        SimpleNamespace(
            order_execution_protections=Protections(mapping),
            order_execution_accounts=Accounts(),
            order_execution_states=states,
            order_execution_events=SimpleNamespace(),
        ),
        account_provider=lambda _owner: None,
        settings_provider=lambda: {},
        instrument_provider=lambda: [{
            "exchange": "NFO",
            "segment": "NFO-OPT",
            "name": "NIFTY",
            "tradingsymbol": "NIFTY-TEST",
            "instrument_type": "PE",
            "strike": 22000,
            "instrument_token": 123,
            "expiry": "2026-12-31",
            "tick_size": 0.05,
        }],
        index_config_provider=lambda: {
            "NIFTY": {
                "name": "NIFTY",
                "quote_kind": "index",
                "exchange": "NFO",
                "segment": "NFO-OPT",
            }
        },
        live_gate=lambda _settings, _role: True,
        order_session_open_provider=lambda: True,
    )
    saved_protections = []
    recorded_events = []

    async def save_protection(_owner, _symbol, _product, values):
        mapping.update(values)
        saved_protections.append(dict(values))

    async def record_event(_owner, _feature, _key, values):
        recorded_events.append(dict(values))

    async def publish(_owner, _event):
        return None

    runtime._store_protection = save_protection
    runtime._record_event = record_event
    runtime._publish = publish
    account_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    account_settings["auto_rm"].update({"enabled": True, "mode": "live"})
    monitor = cast(
        _AccountMonitor,
        SimpleNamespace(
            owner_id="member:one",
            role="member",
            context={"kite": kite},
            account_settings=account_settings,
        ),
    )

    async def reconcile():
        await runtime._reconcile_auto_rm(
            monitor,
            [{
                "exchange": "NFO",
                "tradingsymbol": "NIFTY-TEST",
                "product": "NRML",
                "quantity": -325,
                "average_price": 19,
            }],
            [],
            kite.orders(),
            normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS)),
        )

    asyncio.run(reconcile())
    asyncio.run(reconcile())

    assert mapping["status"] == "PAUSED_BY_USER"
    assert mapping["replacement_pending"] is False
    assert saved_protections[0]["status"] == "PAUSED_BY_USER"
    assert recorded_events[0]["event_type"] == "protection_paused_by_user"
    assert kite.placed == []
    assert kite.cancelled == []
    assert states.updates[-1][1]["$set"]["features.auto_rm.positions"][0]["status"] == "PAUSED_BY_USER"


class _LeaseCollection:
    def __init__(self):
        self.rows = {}

    async def find_one_and_update(self, query, update, upsert, return_document):
        owner_id = query["owner_id"]
        row = self.rows.get(owner_id)
        lease_owner = update["$set"]["lease_owner"]
        now = update["$set"]["updated_at"]
        if row and row["lease_owner"] != lease_owner and row["lease_expires_at"] > now:
            from pymongo.errors import DuplicateKeyError

            raise DuplicateKeyError("lease is already held")
        self.rows[owner_id] = dict(update["$set"])
        return dict(self.rows[owner_id])

    async def update_many(self, query, update):
        for row in self.rows.values():
            if row["lease_owner"] == query["lease_owner"]:
                row.update(update["$set"])


class _ConnectionLeaseCollection:
    def __init__(self):
        self.rows = {}

    async def find_one_and_update(self, query, update, upsert, return_document):
        key = (query["api_key_hash"], query["slot"])
        row = self.rows.get(key)
        values = update["$set"]
        now = values["updated_at"]
        if (
            row
            and (row["owner_id"], row["lease_owner"])
            != (values["owner_id"], values["lease_owner"])
            and row["lease_expires_at"] > now
        ):
            from pymongo.errors import DuplicateKeyError

            raise DuplicateKeyError("connection slot is already held")
        self.rows[key] = dict(values)
        return dict(self.rows[key])

    async def update_one(self, query, update):
        key = (query["api_key_hash"], query["slot"])
        if key in self.rows and self.rows[key]["owner_id"] == query["owner_id"]:
            self.rows[key].update(update["$set"])


def test_account_monitor_lease_is_exclusive_between_runtime_instances():
    leases = _LeaseCollection()
    db = SimpleNamespace(order_execution_leases=leases)

    def make_runtime():
        async def account_provider(_owner):
            return None

        async def settings_provider():
            return {}

        return OrderExecutionRuntime(
            db,
            account_provider=account_provider,
            settings_provider=settings_provider,
            instrument_provider=lambda: [],
            index_config_provider=lambda: {},
            live_gate=lambda _settings, _role: False,
        )

    first, second = make_runtime(), make_runtime()
    assert asyncio.run(first._acquire_lease("member:one"))
    assert not asyncio.run(second._acquire_lease("member:one"))


def test_shared_kite_api_key_uses_a_global_bounded_connection_slot_pool():
    leases = _ConnectionLeaseCollection()
    db = SimpleNamespace(order_execution_connection_leases=leases)

    def make_runtime():
        async def account_provider(_owner):
            return None

        async def settings_provider():
            return {}

        return OrderExecutionRuntime(
            db,
            account_provider=account_provider,
            settings_provider=settings_provider,
            instrument_provider=lambda: [],
            index_config_provider=lambda: {},
            live_gate=lambda _settings, _role: False,
        )

    runtimes = [make_runtime() for _ in range(4)]
    assert asyncio.run(runtimes[0]._acquire_connection_slot("guest:1", "shared-key"))
    assert asyncio.run(runtimes[1]._acquire_connection_slot("guest:2", "shared-key"))
    assert not asyncio.run(runtimes[2]._acquire_connection_slot("guest:3", "shared-key"))
    assert not asyncio.run(runtimes[3]._acquire_connection_slot("guest:4", "shared-key"))
    asyncio.run(runtimes[1]._release_connection_slot("guest:2"))
    assert asyncio.run(runtimes[2]._acquire_connection_slot("guest:3", "shared-key"))
