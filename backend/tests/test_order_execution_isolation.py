from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
from types import SimpleNamespace
from typing import cast

import kiteconnect
import pytest
from starlette.requests import Request

import server
from order_execution import (
    DEFAULT_ACCOUNT_SETTINGS,
    DEFAULT_GLOBAL_SETTINGS,
    ensure_indexes,
    normalize_account_settings,
    normalize_global_settings,
    order_event_key,
    order_execution_scope_id,
    protective_order_tag,
)
from order_execution_runtime import OrderExecutionRuntime, _AccountMonitor
from universe import desk_index_config


class _AccountCollection:
    def __init__(self, rows=None):
        self.rows = deepcopy(rows or [])
        self.indexes = []

    async def find_one(self, query, projection=None):
        for row in self.rows:
            if self._matches(row, query):
                return deepcopy(row)
        return None

    async def update_one(self, query, update, upsert=False):
        row = next(
            (
                item for item in self.rows
                if self._matches(item, query)
            ),
            None,
        )
        if row is None and upsert:
            row = deepcopy(update.get("$setOnInsert") or {})
            self.rows.append(row)
        if row is not None:
            row.update(deepcopy(update.get("$set") or {}))
        return SimpleNamespace(upserted_id=None)

    @classmethod
    def _matches(cls, row, query):
        for key, value in query.items():
            if key == "$or":
                if not any(cls._matches(row, branch) for branch in value):
                    return False
            elif isinstance(value, dict) and "$exists" in value:
                if (key in row) != value["$exists"]:
                    return False
            elif row.get(key) != value:
                return False
        return True

    def find(self, query, projection=None):
        missing = [
            row for row in self.rows
            if self._matches(row, query)
        ]
        return _AsyncCursor(missing)

    async def create_index(self, keys, **options):
        self.indexes.append((keys, options))


class _EventCollection:
    def __init__(self):
        self.rows = []

    async def insert_one(self, row):
        self.rows.append(deepcopy(row))


class _NoopRuntime:
    async def refresh_owner(self, _owner_id):
        return None


class _AsyncCursor:
    def __init__(self, rows):
        self.rows = rows

    def __aiter__(self):
        self._iter = iter(self.rows)
        return self

    async def __anext__(self):
        try:
            return next(self._iter)
        except StopIteration:
            raise StopAsyncIteration


class _ProtectionCollection:
    def __init__(self, rows):
        self.rows = deepcopy(rows)
        self.find_queries = []
        self.updates = []

    def find(self, query, projection=None):
        self.find_queries.append(deepcopy(query))
        return _ListCursor([
            row for row in self.rows if row.get("owner_id") == query.get("owner_id")
        ])

    async def update_one(self, query, update, upsert=False):
        self.updates.append((deepcopy(query), deepcopy(update), upsert))


class _ListCursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length):
        return deepcopy(self.rows[:length])


def test_order_execution_reconciliation_health_marks_stale_and_fresh_timestamps(monkeypatch):
    monkeypatch.setattr(server, "order_execution_runtime", SimpleNamespace(reconcile_seconds=30))

    fresh = server._order_execution_reconciliation_health(
        datetime.now(timezone.utc) - timedelta(seconds=20)
    )
    stale = server._order_execution_reconciliation_health(
        datetime.now(timezone.utc) - timedelta(seconds=120)
    )
    missing = server._order_execution_reconciliation_health(None)

    assert fresh["reconciliation_stale"] is False
    assert fresh["reconciliation_age_seconds"] <= 20
    assert stale["reconciliation_stale"] is True
    assert stale["reconciliation_stale_after_seconds"] == 90
    assert missing["reconciliation_stale"] is True


@pytest.mark.asyncio
async def test_feature_visibility_uses_authenticated_role_not_opaque_owner_scope(monkeypatch):
    states = _AccountCollection()
    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_states=states))
    monkeypatch.setattr(server, "order_execution_runtime", None)
    global_settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    admin_owner_id = order_execution_scope_id("admin", "KITE-ADMIN")
    admin_account = await server._order_execution_feature_response(
        admin_owner_id,
        "kill_switch",
        global_settings,
        deepcopy(DEFAULT_ACCOUNT_SETTINGS),
        "admin",
    )
    assert admin_owner_id != "admin"
    assert admin_account["available"] is True

    member_owner_id = order_execution_scope_id("member:user-a", "KITE-MEMBER")
    member_account = await server._order_execution_feature_response(
        member_owner_id,
        "kill_switch",
        global_settings,
        deepcopy(DEFAULT_ACCOUNT_SETTINGS),
        "member",
    )
    assert member_account["available"] is False

    global_settings["public_rollout_enabled"] = True
    global_settings["availability"]["kill_switch"]["public"] = True
    public_member_account = await server._order_execution_feature_response(
        member_owner_id,
        "kill_switch",
        global_settings,
        deepcopy(DEFAULT_ACCOUNT_SETTINGS),
        "member",
    )
    assert public_member_account["available"] is True


@pytest.mark.asyncio
async def test_disabled_feature_does_not_return_stale_value_error(monkeypatch):
    states = _AccountCollection([{
        "owner_id": "admin",
        "features": {
            "kill_switch": {
                "protection_status": "DEGRADED",
                "error": "ValueError",
            },
        },
        "broker": {
            "connected": False,
            "status": "DISCONNECTED",
            "error": "ValueError",
        },
    }])
    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_states=states))
    monkeypatch.setattr(server, "order_execution_runtime", None)
    global_settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    account = deepcopy(DEFAULT_ACCOUNT_SETTINGS)

    response = await server._order_execution_feature_response(
        "admin",
        "kill_switch",
        global_settings,
        account,
        "admin",
    )

    assert response["status"] == "DISABLED"
    assert response["summary"].get("error") is None
    assert response["broker"].get("error") is None
    assert response["error"] is None


@pytest.mark.asyncio
async def test_order_execution_status_reads_shared_runtime_state_once(monkeypatch):
    class _CountingStates(_AccountCollection):
        def __init__(self):
            super().__init__()
            self.find_one_calls = 0

        async def find_one(self, query, projection=None):
            self.find_one_calls += 1
            return await super().find_one(query, projection)

    states = _CountingStates()
    global_settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    account_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    identity = {
        "owner_id": "oe:admin:KITE-ADMIN",
        "role": "admin",
    }

    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_states=states))
    monkeypatch.setattr(server, "order_execution_runtime", None)
    monkeypatch.setattr(
        server, "_order_execution_identity", lambda _request: _async_value(identity)
    )
    monkeypatch.setattr(
        server, "_load_order_execution_settings", lambda: _async_value(global_settings)
    )
    monkeypatch.setattr(
        server,
        "_load_order_execution_account",
        lambda *_args: _async_value(account_settings),
    )

    response = await server.order_execution_status(_request())

    assert response["kill_switch"]["settings"] == account_settings["kill_switch"]
    assert response["auto_rm"]["settings"] == account_settings["auto_rm"]
    assert states.find_one_calls == 1


@pytest.mark.asyncio
async def test_three_users_keep_persistent_settings_and_broker_scopes_separate(monkeypatch):
    collection = _AccountCollection()
    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_accounts=collection))
    monkeypatch.setattr(server, "_admin_from_request", _async_none)
    monkeypatch.setattr(
        server,
        "_member_session_from_request",
        lambda request: _member_session(request),
    )
    monkeypatch.setattr(server, "_member_context", _async_none)
    monkeypatch.setattr(
        server,
        "_load_user_kite_doc",
        lambda session: _async_value({"kite_user_id": session["member_id"].upper()}),
    )
    monkeypatch.setattr(server, "_guest_from_request", _async_none)

    settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    identities = []
    for member_id in ("user-a", "user-b", "user-c"):
        identity = await server._order_execution_identity(
            _request(member_id=member_id, user_id="untrusted-client-value")
        )
        identities.append(identity)
        assert identity["user_id"] == f"member:{member_id}"
        assert identity["owner_id"] == order_execution_scope_id(
            identity["user_id"], identity["broker_account_id"]
        )
        await server._load_order_execution_account(
            identity["owner_id"], settings, identity
        )

    assert len({identity["owner_id"] for identity in identities}) == 3
    order = {
        "order_id": "shared-order-id",
        "status": "OPEN",
        "filled_quantity": 0,
        "pending_quantity": 50,
        "average_price": 0,
        "exchange_update_timestamp": "2026-10-01 09:20:00",
    }
    assert len({
        order_event_key(identity["owner_id"], order) for identity in identities
    }) == 3
    assert len({
        protective_order_tag(identity["owner_id"], "NIFTY", "NRML")
        for identity in identities
    }) == 3

    preferences = (
        (0.5, 1.5),
        (1.0, 3.0),
        (1.5, 2.5),
    )
    for identity, (atm_band, sl_multiplier) in zip(identities, preferences):
        row = await collection.find_one({
            "user_id": identity["user_id"],
            "broker_account_id": identity["broker_account_id"],
        })
        assert row is not None
        saved = deepcopy(row)
        saved["kill_switch"]["atm_exclusion_percentage"] = atm_band
        saved["auto_rm"]["multiplier"] = sl_multiplier
        normalized = normalize_account_settings(saved, settings)
        await collection.update_one(
            {
                "user_id": identity["user_id"],
                "broker_account_id": identity["broker_account_id"],
            },
            {"$set": normalized},
        )

    # Admin default changes only seed new account records, never overwrite saved preferences.
    changed_defaults = deepcopy(settings)
    changed_defaults["kill_switch"]["atm_exclusion_percentage"] = 2.0
    changed_defaults["auto_rm"]["multiplier"] = 4.0
    for identity, (atm_band, sl_multiplier) in zip(identities, preferences):
        loaded = await server._load_order_execution_account(
            identity["owner_id"], changed_defaults, identity
        )
        assert loaded["kill_switch"]["atm_exclusion_percentage"] == atm_band
        assert loaded["auto_rm"]["multiplier"] == sl_multiplier
        row = await collection.find_one({
            "user_id": identity["user_id"],
            "broker_account_id": identity["broker_account_id"],
        })
        assert row is not None
        assert row["settings_version"] == 1


@pytest.mark.asyncio
async def test_public_member_and_guest_can_save_and_reload_account_settings(monkeypatch):
    accounts = _AccountCollection()
    events = _EventCollection()
    states = _AccountCollection()
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_accounts=accounts,
            order_execution_events=events,
            order_execution_states=states,
        ),
    )
    monkeypatch.setattr(server, "_order_execution_identity", lambda request: _async_value(request))
    monkeypatch.setattr(server, "_refresh_order_execution_owner", _async_none)
    monkeypatch.setattr(server, "order_execution_runtime", _NoopRuntime())

    global_settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    global_settings["public_rollout_enabled"] = True
    global_settings["availability"]["kill_switch"]["public"] = True
    global_settings["availability"]["auto_rm"]["public"] = True
    monkeypatch.setattr(
        server, "_load_order_execution_settings", lambda: _async_value(global_settings)
    )

    identities = [
        {
            "user_id": "member:user-a",
            "broker_account_id": "KITE-A",
            "role": "member",
        },
        {
            "user_id": "guest:guest-b",
            "broker_account_id": "KITE-B",
            "role": "guest",
        },
    ]
    for index, identity in enumerate(identities):
        identity["owner_id"] = order_execution_scope_id(
            identity["user_id"], identity["broker_account_id"]
        )
        account = await server._load_order_execution_account(
            identity["owner_id"], global_settings, identity
        )

        kill_settings = deepcopy(account["kill_switch"])
        kill_settings.update({
            "enabled": True,
            "atm_exclusion_percentage": 0.5 + index,
            "mode": "monitor",
        })
        await server._order_execution_put_feature(
            identity,
            "kill_switch",
            {
                "settings": kill_settings,
                "confirm_enable": True,
                "confirm_live": False,
                "confirm_adopt_existing": False,
            },
        )

        auto_settings = deepcopy(account["auto_rm"])
        auto_settings.update({
            "enabled": True,
            "multiplier": 1.5 + index,
            "mode": "monitor",
        })
        await server._order_execution_put_feature(
            identity,
            "auto_rm",
            {
                "settings": auto_settings,
                "confirm_enable": True,
                "confirm_live": False,
                "confirm_adopt_existing": False,
            },
        )

        loaded_kill = await server._order_execution_get_feature(identity, "kill_switch")
        loaded_auto = await server._order_execution_get_feature(identity, "auto_rm")
        assert loaded_kill["settings"]["enabled"] is True
        assert loaded_kill["settings"]["atm_exclusion_percentage"] == 0.5 + index
        assert loaded_auto["settings"]["enabled"] is True
        assert loaded_auto["settings"]["multiplier"] == 1.5 + index

    assert len(accounts.rows) == 2
    assert len(events.rows) == 4
    assert accounts.rows[0]["user_id"] != accounts.rows[1]["user_id"]
    assert accounts.rows[0]["broker_account_id"] != accounts.rows[1]["broker_account_id"]


@pytest.mark.asyncio
async def test_broker_account_switch_creates_a_new_settings_scope(monkeypatch):
    collection = _AccountCollection()
    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_accounts=collection))
    monkeypatch.setattr(server, "_admin_from_request", _async_none)
    monkeypatch.setattr(
        server,
        "_member_session_from_request",
        lambda request: _member_session(request),
    )
    monkeypatch.setattr(server, "_member_context", _async_none)
    monkeypatch.setattr(
        server,
        "_load_user_kite_doc",
        lambda session: _async_value({"kite_user_id": session["broker_account_id"]}),
    )
    monkeypatch.setattr(server, "_guest_from_request", _async_none)

    settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))
    first_request = _request(
        member_id="user-a", broker_account_id="KITE-A", user_id="forged"
    )
    first_identity = await server._order_execution_identity(first_request)
    await server._load_order_execution_account(
        first_identity["owner_id"], settings, first_identity
    )
    row = await collection.find_one({
        "user_id": first_identity["user_id"],
        "broker_account_id": "KITE-A",
    })
    assert row is not None
    auto_rm = deepcopy(row["auto_rm"])
    auto_rm["multiplier"] = 3.5
    await collection.update_one(
        {
            "user_id": first_identity["user_id"],
            "broker_account_id": "KITE-A",
        },
        {"$set": {"auto_rm": auto_rm}},
    )

    second_request = _request(
        member_id="user-a", broker_account_id="KITE-B", user_id="forged"
    )
    second_identity = await server._order_execution_identity(second_request)
    second = await server._load_order_execution_account(
        second_identity["owner_id"], settings, second_identity
    )

    assert first_identity["owner_id"] != second_identity["owner_id"]
    assert second["auto_rm"]["multiplier"] == settings["auto_rm"]["multiplier"]
    old = await collection.find_one({
        "user_id": first_identity["user_id"],
        "broker_account_id": "KITE-A",
    })
    assert old is not None
    assert old["auto_rm"]["multiplier"] == 3.5


@pytest.mark.asyncio
async def test_legacy_account_settings_keep_owner_key_and_preferences(monkeypatch):
    legacy = {
        "owner_id": "member:user-a",
        "broker_user_id": "KITE-A",
        "role": "member",
        "kill_switch": deepcopy(DEFAULT_ACCOUNT_SETTINGS["kill_switch"]),
        "auto_rm": deepcopy(DEFAULT_ACCOUNT_SETTINGS["auto_rm"]),
    }
    legacy["auto_rm"].update({"enabled": False, "mode": "monitor", "multiplier": 3.5})
    collection = _AccountCollection([legacy])
    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_accounts=collection))
    monkeypatch.setattr(server, "_admin_from_request", _async_none)
    monkeypatch.setattr(
        server,
        "_member_session_from_request",
        lambda request: _member_session(request),
    )
    monkeypatch.setattr(server, "_member_context", _async_none)
    monkeypatch.setattr(
        server,
        "_load_user_kite_doc",
        lambda _session: _async_value({"kite_user_id": "KITE-A"}),
    )
    monkeypatch.setattr(server, "_guest_from_request", _async_none)

    identity = await server._order_execution_identity(
        _request(member_id="user-a")
    )
    loaded = await server._load_order_execution_account(
        identity["owner_id"],
        normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS)),
        identity,
    )

    assert identity["owner_id"] == "member:user-a"
    assert loaded["auto_rm"]["multiplier"] == 3.5
    assert collection.rows[0]["user_id"] == "member:user-a"
    assert collection.rows[0]["broker_account_id"] == "KITE-A"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("reported_account_id", "expected_connected"),
    [("KITE-A", True), ("KITE-B", False)],
)
async def test_runtime_context_rejects_a_mismatched_member_broker_account(
    monkeypatch, reported_account_id, expected_connected
):
    owner_id = order_execution_scope_id("member:user-a", "KITE-A")
    collection = _AccountCollection([{
        "owner_id": owner_id,
        "user_id": "member:user-a",
        "broker_account_id": "KITE-A",
        "role": "member",
    }])
    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_accounts=collection))
    monkeypatch.setattr(server, "tracker", None)
    observed_sessions = []

    async def user_kite_client(session):
        observed_sessions.append(session)
        return (
            SimpleNamespace(api_key="test-key", access_token="test-token"),
            {"connected": True, "kite_user_id": reported_account_id},
        )

    monkeypatch.setattr(server, "_user_kite_client", user_kite_client)

    context = await server._order_execution_account_context(owner_id)

    assert (context is not None) is expected_connected
    assert observed_sessions == [{"member_id": "user-a"}]


@pytest.mark.asyncio
async def test_admin_execution_context_uses_a_separate_publisher_kite_client(monkeypatch):
    owner_id = order_execution_scope_id("admin", "KITE-ADMIN")
    accounts = _AccountCollection([{
        "owner_id": owner_id,
        "user_id": "admin",
        "broker_account_id": "KITE-ADMIN",
        "role": "admin",
    }])
    publisher_kite = SimpleNamespace(
        api_key="publisher-key", access_token="publisher-token"
    )
    tracker = SimpleNamespace(
        kite_service=SimpleNamespace(kite=publisher_kite),
        mode="kite",
        kite_user_id="KITE-ADMIN",
    )
    created_clients = []

    class _ExecutionKite:
        def __init__(self, api_key):
            self.api_key = api_key
            self.access_token = None
            created_clients.append(self)

        def set_access_token(self, access_token):
            self.access_token = access_token

    monkeypatch.setattr(server, "db", SimpleNamespace(order_execution_accounts=accounts))
    monkeypatch.setattr(server, "tracker", tracker)
    monkeypatch.setattr(kiteconnect, "KiteConnect", _ExecutionKite)

    context = await server._order_execution_account_context(owner_id)

    assert context is not None
    assert context["kite"] is created_clients[0]
    assert context["kite"] is not publisher_kite
    assert context["kite"].api_key == "publisher-key"
    assert context["kite"].access_token == "publisher-token"
    assert context["role"] == "admin"
    assert context["broker_user_id"] == "KITE-ADMIN"
    assert tracker.kite_service.kite is publisher_kite


@pytest.mark.asyncio
async def test_runtime_context_rejects_another_guest_session_for_same_broker_id(
    monkeypatch,
):
    current_guest_token = "guest-session-current"
    other_guest_token = "guest-session-other"
    user_id = "guest:" + hashlib.sha256(
        f"guest:{current_guest_token}".encode("utf-8")
    ).hexdigest()
    owner_id = order_execution_scope_id(user_id, "KITE-SHARED")
    accounts = _AccountCollection([{
        "owner_id": owner_id,
        "user_id": user_id,
        "broker_account_id": "KITE-SHARED",
        "role": "guest",
    }])

    class _UserKiteCollection:
        async def find_one(self, _query, _projection=None):
            return {"guest_token": other_guest_token}

    class _GuestSessions:
        def __init__(self):
            self.lookups = []

        async def find_one(self, query):
            self.lookups.append(query)
            return {"_id": other_guest_token}

    guest_sessions = _GuestSessions()
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_accounts=accounts,
            user_kite=_UserKiteCollection(),
            guest_sessions=guest_sessions,
        ),
    )
    monkeypatch.setattr(server, "tracker", None)
    monkeypatch.setattr(
        server,
        "_load_order_execution_settings",
        lambda: _async_value({
            "public_rollout_enabled": True,
            "availability": {
                "kill_switch": {"public": True},
                "auto_rm": {"public": False},
            }
        }),
    )
    monkeypatch.setattr(server, "_get_public_access_state", lambda: _async_value((True, None)))

    context = await server._order_execution_account_context(owner_id)

    assert context is None
    assert guest_sessions.lookups == []


@pytest.mark.asyncio
async def test_new_runtime_instance_recovers_protection_mappings_by_account_scope():
    owners = (
        order_execution_scope_id("member:user-a", "KITE-A"),
        order_execution_scope_id("member:user-b", "KITE-B"),
    )
    mappings = []
    orders = []
    for owner_id, broker_order_id in zip(owners, ("sl-user-a", "sl-user-b")):
        tag = protective_order_tag(owner_id, "NIFTY-TEST", "NRML")
        mappings.append({
            "owner_id": owner_id,
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "exchange": "NFO",
            "broker_order_id": broker_order_id,
            "order_tag": tag,
            "status": "PROTECTED",
        })
        orders.append({
            "order_id": broker_order_id,
            "tag": tag,
            "tradingsymbol": "NIFTY-TEST",
            "exchange": "NFO",
            "product": "NRML",
            "transaction_type": "BUY",
            "order_type": "SL",
        })

    protection_collection = _ProtectionCollection(mappings)
    db = SimpleNamespace(
        order_execution_protections=protection_collection,
        order_execution_accounts=_AccountCollection(),
        order_execution_states=_AccountCollection(),
    )
    runtime = OrderExecutionRuntime(
        db,
        account_provider=lambda _owner: _async_value(None),
        settings_provider=lambda: _async_value({}),
        instrument_provider=lambda: [{
            "exchange": "NFO",
            "segment": "NFO-OPT",
            "name": "NIFTY",
            "tradingsymbol": "NIFTY-TEST",
            "instrument_type": "PE",
            "strike": 22000,
            "instrument_token": 123,
            "expiry": "2026-10-29",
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
        live_gate=lambda _settings, _role: False,
    )
    account_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    account_settings["auto_rm"]["enabled"] = True
    account_settings["auto_rm"]["adopt_existing_positions"] = True
    positions = [{
        "exchange": "NFO",
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "quantity": -25,
        "average_price": 20,
    }]
    global_settings = normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS))

    for owner_id in owners:
        monitor = cast(
            _AccountMonitor,
            SimpleNamespace(
                owner_id=owner_id,
                role="member",
                account_settings=deepcopy(account_settings),
            ),
        )
        await runtime._reconcile_auto_rm(monitor, positions, [], orders, global_settings)

    assert [query["owner_id"] for query in protection_collection.find_queries] == list(owners)
    saved_order_ids = [
        update["$set"]["broker_order_id"]
        for _query, update, _upsert in protection_collection.updates
    ]
    assert saved_order_ids == ["sl-user-a", "sl-user-b"]


@pytest.mark.asyncio
async def test_runtime_considers_all_dummy_strikes_and_flags_unmapped_options():
    class _NoOrderBroker:
        def __init__(self):
            self.order_calls = 0

        def place_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Monitor mode must never submit broker orders")

        def modify_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Monitor mode must never modify broker orders")

        def cancel_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Monitor mode must never cancel broker orders")

    symbol_specs = (
        ("NIFTY", "NFO", "NFO-OPT", "NIFTY26DEC15000CE", "CE", 15000, "2026-12-31"),
        ("NIFTY", "NFO", "NFO-OPT", "NIFTY27JAN30000PE", "PE", 30000, "2027-01-28"),
        ("BANKNIFTY", "NFO", "NFO-OPT", "BANKNIFTY26DEC50000CE", "CE", 50000, "2026-12-31"),
        ("SENSEX", "BFO", "BFO-OPT", "SENSEX26DEC85000PE", "PE", 85000, "2026-12-31"),
    )
    instruments = []
    positions = []
    for token, (name, exchange, segment, symbol, option_type, strike, expiry) in enumerate(
        symbol_specs, start=1
    ):
        instruments.append({
            "name": name,
            "exchange": exchange,
            "segment": segment,
            "tradingsymbol": symbol,
            "instrument_type": option_type,
            "strike": strike,
            "instrument_token": token,
            "expiry": expiry,
            "tick_size": 0.05,
        })
        positions.append({
            "exchange": exchange,
            "tradingsymbol": symbol,
            "product": "NRML",
            "quantity": -25,
            "average_price": strike / 1000,
        })
    positions.append({
        "exchange": "NFO",
        "tradingsymbol": "NIFTY26DEC99999CE",
        "product": "NRML",
        "quantity": -25,
        "average_price": 20,
    })

    protection_collection = _ProtectionCollection([])
    state_collection = _AccountCollection()
    broker = _NoOrderBroker()
    runtime = OrderExecutionRuntime(
        SimpleNamespace(
            order_execution_protections=protection_collection,
            order_execution_accounts=_AccountCollection(),
            order_execution_states=state_collection,
        ),
        account_provider=lambda _owner: _async_value(None),
        settings_provider=lambda: _async_value({}),
        instrument_provider=lambda: instruments,
        index_config_provider=lambda: {
            "NIFTY": {
                "name": "NIFTY",
                "quote_kind": "index",
                "exchange": "NFO",
                "segment": "NFO-OPT",
            },
            "BANKNIFTY": {
                "name": "BANKNIFTY",
                "quote_kind": "index",
                "exchange": "NFO",
                "segment": "NFO-OPT",
            },
            "SENSEX": {
                "name": "SENSEX",
                "quote_kind": "index",
                "exchange": "BFO",
                "segment": "BFO-OPT",
            },
        },
        live_gate=lambda _settings, _role: False,
    )
    account_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    account_settings["auto_rm"]["enabled"] = True
    account_settings["auto_rm"]["adopt_existing_positions"] = True
    owner_id = order_execution_scope_id("member:user-a", "KITE-A")
    monitor = cast(
        _AccountMonitor,
        SimpleNamespace(
            owner_id=owner_id,
            role="member",
            context={"kite": broker},
            account_settings=account_settings,
        ),
    )

    await runtime._reconcile_auto_rm(
        monitor,
        positions,
        [],
        [],
        normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS)),
    )

    saved = [update["$set"] for _query, update, _upsert in protection_collection.updates]
    assert {row["tradingsymbol"] for row in saved} == {
        spec[3] for spec in symbol_specs
    }
    assert all(row["status"] == "MONITORING" for row in saved)
    summaries = state_collection.rows[0]["features.auto_rm.positions"]
    assert isinstance(
        state_collection.rows[0]["features.auto_rm.last_reconciled_at"],
        datetime,
    )
    assert len(summaries) == len(symbol_specs) + 1
    by_symbol = {row["tradingsymbol"]: row for row in summaries}
    for name, _exchange, _segment, symbol, option_type, strike, expiry in symbol_specs:
        assert by_symbol[symbol]["strike"] == strike
        assert by_symbol[symbol]["option_type"] == option_type
        assert by_symbol[symbol]["expiry"] == expiry
    unresolved = by_symbol["NIFTY26DEC99999CE"]
    assert unresolved["status"] == "DEGRADED"
    assert "instrument metadata is missing" in unresolved["error"]
    assert broker.order_calls == 0
    assert len(saved) == len(symbol_specs)


@pytest.mark.asyncio
async def test_auto_rm_refreshes_missing_bfo_metadata_from_the_account_kite_session():
    class _AccountKite:
        def __init__(self):
            self.instrument_requests = []
            self.order_calls = 0

        def instruments(self, exchange):
            self.instrument_requests.append(exchange)
            return [{
                "name": "SENSEX",
                "exchange": "BFO",
                "segment": "BFO-OPT",
                "tradingsymbol": symbol,
                "instrument_type": option_type,
                "strike": strike,
                "instrument_token": token,
                "expiry": "2026-11-26",
                "tick_size": 0.05,
            } for token, (symbol, option_type, strike) in enumerate((
                ("SENSEX26NOV81000PE", "PE", 81000),
                ("SENSEX26NOV81100PE", "PE", 81100),
                ("SENSEX26NOV85700CE", "CE", 85700),
                ("SENSEX26NOV85800CE", "CE", 85800),
                ("SENSEX26NOV85900CE", "CE", 85900),
            ), start=1)]

        def place_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Monitor mode must never submit broker orders")

        def modify_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Monitor mode must never modify broker orders")

        def cancel_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Monitor mode must never cancel broker orders")

    account_kite = _AccountKite()
    symbols = (
        ("SENSEX26NOV81000PE", -160),
        ("SENSEX26NOV81100PE", -300),
        ("SENSEX26NOV85700CE", -240),
        ("SENSEX26NOV85800CE", -200),
        ("SENSEX26NOV85900CE", -140),
    )
    protections = _ProtectionCollection([])
    states = _AccountCollection()
    runtime = OrderExecutionRuntime(
        SimpleNamespace(
            order_execution_protections=protections,
            order_execution_accounts=_AccountCollection(),
            order_execution_events=_AccountCollection(),
            order_execution_states=states,
        ),
        account_provider=lambda _owner: _async_value(None),
        settings_provider=lambda: _async_value({}),
        instrument_provider=lambda: [],
        index_config_provider=desk_index_config,
        live_gate=lambda _settings, _role: False,
    )

    async def request_from_account_context(monitor, method, *args, **kwargs):
        assert monitor.context["kite"] is account_kite
        return getattr(account_kite, method)(*args, **kwargs)

    runtime._kite_request = request_from_account_context
    settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    settings["auto_rm"]["enabled"] = True
    settings["auto_rm"]["adopt_existing_positions"] = True
    monitor = cast(
        _AccountMonitor,
        SimpleNamespace(
            owner_id=order_execution_scope_id("member:user-b", "KITE-B"),
            role="member",
            context={"kite": account_kite},
            account_settings=settings,
        ),
    )
    positions = [{
        "exchange": "BFO",
        "tradingsymbol": symbol,
        "product": "NRML",
        "quantity": quantity,
        "average_price": 100,
    } for symbol, quantity in symbols]

    await runtime._reconcile_auto_rm(
        monitor,
        positions,
        [],
        [],
        normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS)),
    )

    summaries = states.rows[0]["features.auto_rm.positions"]
    assert account_kite.instrument_requests == ["BFO"]
    assert {row["tradingsymbol"] for row in summaries} == {
        symbol for symbol, _quantity in symbols
    }
    assert all(row["status"] == "MONITORING" for row in summaries)
    assert all(row["expiry"] == "2026-11-26" for row in summaries)
    assert account_kite.order_calls == 0


@pytest.mark.asyncio
async def test_auto_rm_stays_degraded_and_sends_no_orders_when_metadata_refresh_fails():
    class _UnavailableKite:
        def __init__(self):
            self.order_calls = 0

        def instruments(self, _exchange):
            raise ConnectionError("broker unavailable")

        def place_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Unresolved contracts must never be acted on")

        def modify_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Unresolved contracts must never be acted on")

        def cancel_order(self, **_kwargs):
            self.order_calls += 1
            raise AssertionError("Unresolved contracts must never be acted on")

    account_kite = _UnavailableKite()
    protections = _ProtectionCollection([])
    states = _AccountCollection()
    runtime = OrderExecutionRuntime(
        SimpleNamespace(
            order_execution_protections=protections,
            order_execution_accounts=_AccountCollection(),
            order_execution_states=states,
        ),
        account_provider=lambda _owner: _async_value(None),
        settings_provider=lambda: _async_value({}),
        instrument_provider=lambda: [],
        index_config_provider=lambda: {
            "SENSEX": {
                "name": "SENSEX",
                "quote_kind": "index",
                "exchange": "BFO",
                "segment": "BFO-OPT",
            },
        },
        live_gate=lambda _settings, _role: True,
    )
    settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    settings["auto_rm"].update({
        "enabled": True,
        "mode": "live",
        "adopt_existing_positions": True,
    })
    monitor = cast(
        _AccountMonitor,
        SimpleNamespace(
            owner_id=order_execution_scope_id("member:user-c", "KITE-C"),
            role="member",
            context={"kite": account_kite},
            account_settings=settings,
        ),
    )

    await runtime._reconcile_auto_rm(
        monitor,
        [{
            "exchange": "BFO",
            "tradingsymbol": "SENSEX26NOV81000PE",
            "product": "NRML",
            "quantity": -160,
            "average_price": 100,
        }],
        [],
        [],
        normalize_global_settings(deepcopy(DEFAULT_GLOBAL_SETTINGS)),
    )

    state = states.rows[0]
    position = state["features.auto_rm.positions"][0]
    assert state["features.auto_rm.protection_status"] == "DEGRADED"
    assert position["status"] == "DEGRADED"
    assert "could not be refreshed" in position["error"]
    assert account_kite.order_calls == 0


@pytest.mark.asyncio
async def test_legacy_accounts_are_backfilled_before_compound_index_creation():
    legacy = {
        "owner_id": "member:user-a",
        "broker_user_id": "KITE-A",
        "settings_version": 2,
    }
    collection = _AccountCollection([legacy])

    collections = SimpleNamespace(
        order_execution_accounts=collection,
        order_execution_leases=collection,
        order_execution_connection_leases=collection,
        order_execution_states=collection,
        order_execution_events=collection,
        order_execution_protections=collection,
        order_execution_stream_tokens=collection,
    )
    await ensure_indexes(collections)

    migrated = collection.rows[0]
    assert migrated["user_id"] == "member:user-a"
    assert migrated["broker_account_id"] == "KITE-A"
    assert migrated["settings_version"] == 2
    assert any(
        keys == [("user_id", 1), ("broker_account_id", 1)]
        and options.get("unique") is True
        for keys, options in collection.indexes
    )


def test_live_readiness_reports_each_required_gate_without_exposing_server_setting(monkeypatch):
    settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    settings["live_execution_allowed"] = True
    settings["egress_ip_confirmed"] = True
    settings["operator_readiness_confirmed"] = True
    monkeypatch.setenv("ORDER_EXECUTION_ALLOW_LIVE", "true")

    member_readiness = server._order_execution_live_readiness(settings, "member")
    guest_readiness = server._order_execution_live_readiness(settings, "guest")

    assert member_readiness["ready"] is True
    assert [gate["key"] for gate in member_readiness["gates"]] == [
        "admin_policy",
        "egress_ip_confirmation",
        "operator_readiness_confirmation",
        "server_gate",
        "account_role",
    ]
    settings["operator_readiness_confirmed"] = False
    blocked_readiness = server._order_execution_live_readiness(settings, "member")
    assert blocked_readiness["ready"] is False
    assert "approved-account Kite operational verification" in blocked_readiness["blockers"][0]
    assert guest_readiness["ready"] is False
    assert guest_readiness["blockers"] == ["Guest accounts cannot place Live orders"]
    assert "ORDER_EXECUTION_ALLOW_LIVE" not in repr(member_readiness)


@pytest.mark.asyncio
async def test_admin_cannot_arm_live_without_operator_operational_verification(monkeypatch):
    class SettingsCollection:
        def __init__(self):
            self.saved = None

        async def update_one(self, _query, update, upsert=False):
            self.saved = update["$set"]["order_execution"]

    collection = SettingsCollection()
    monkeypatch.setattr(server, "db", SimpleNamespace(settings=collection))
    monkeypatch.setattr(server, "order_execution_runtime", None)
    monkeypatch.setenv("ORDER_EXECUTION_ALLOW_LIVE", "true")
    settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    settings.update({
        "live_execution_allowed": True,
        "egress_ip_confirmed": True,
        "operator_readiness_confirmed": False,
    })

    with pytest.raises(server.HTTPException) as error:
        await server.admin_order_execution_settings_put(settings, _admin=True)

    assert error.value.status_code == 400
    assert "approved-account Kite operational verification" in error.value.detail
    assert collection.saved is None


@pytest.mark.asyncio
async def test_auto_rm_resume_is_idempotent_and_owner_scoped(monkeypatch):
    owner_a = "member:user-a"
    owner_b = "member:user-b"
    mapping = {
        "owner_id": owner_a,
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "status": "PAUSED_BY_USER",
        "replacement_pending": False,
    }

    class Protections:
        def __init__(self):
            self.updates = []

        async def find_one(self, query, _projection=None):
            if all(mapping.get(key) == value for key, value in query.items()):
                return deepcopy(mapping)
            return None

        async def update_one(self, query, update):
            self.updates.append((deepcopy(query), deepcopy(update)))
            if all(mapping.get(key) == value for key, value in query.items()):
                mapping.update(deepcopy(update.get("$set") or {}))
                for key in (update.get("$unset") or {}):
                    mapping.pop(key, None)

    class Events:
        def __init__(self):
            self.rows = []

        async def insert_one(self, row):
            self.rows.append(deepcopy(row))

    protections = Protections()
    events = Events()
    refreshes = []
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_protections=protections,
            order_execution_events=events,
        ),
    )
    monkeypatch.setattr(server, "_order_execution_identity", lambda _request: _async_value({
        "owner_id": owner_a,
        "role": "member",
    }))
    global_settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    global_settings["public_rollout_enabled"] = True
    global_settings["availability"]["auto_rm"]["public"] = True
    monkeypatch.setattr(
        server, "_load_order_execution_settings", lambda: _async_value(global_settings)
    )
    account_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    account_settings["auto_rm"]["enabled"] = True
    monkeypatch.setattr(
        server, "_load_order_execution_account", lambda *_args: _async_value(account_settings)
    )

    async def record_refresh(owner_id):
        refreshes.append(owner_id)

    monkeypatch.setattr(server, "_refresh_order_execution_owner", record_refresh)

    request = cast(Request, SimpleNamespace())
    payload = {
        "tradingsymbol": "NIFTY-TEST",
        "product": "NRML",
        "confirm_resume": True,
    }
    first = await server.order_execution_auto_rm_resume(request, payload)
    second = await server.order_execution_auto_rm_resume(request, payload)

    assert first["status"] == second["status"] == "REARM_REQUESTED"
    assert mapping["owner_id"] == owner_a
    assert mapping["status"] == "REARM_REQUESTED"
    assert mapping["replacement_pending"] is True
    assert len(events.rows) == 1
    assert refreshes == [owner_a]

    monkeypatch.setattr(server, "_order_execution_identity", lambda _request: _async_value({
        "owner_id": owner_b,
        "role": "member",
    }))
    with pytest.raises(server.HTTPException) as error:
        await server.order_execution_auto_rm_resume(request, payload)
    assert error.value.status_code == 404
    assert mapping["owner_id"] == owner_a
    assert refreshes == [owner_a]


@pytest.mark.asyncio
async def test_auto_rm_resume_batch_reports_partial_results_and_refreshes_once(monkeypatch):
    owner_id = "member:user-a"
    mappings = [
        {
            "owner_id": owner_id,
            "tradingsymbol": "NIFTY-TEST",
            "product": "NRML",
            "status": "PAUSED_BY_USER",
            "replacement_pending": False,
        },
        {
            "owner_id": owner_id,
            "tradingsymbol": "SENSEX-TEST",
            "product": "MIS",
            "status": "PAUSED_BY_USER",
            "replacement_pending": False,
        },
        {
            "owner_id": "member:user-b",
            "tradingsymbol": "OTHER-ACCOUNT-TEST",
            "product": "NRML",
            "status": "PAUSED_BY_USER",
            "replacement_pending": False,
        },
    ]

    class Protections:
        async def find_one(self, query, _projection=None):
            return deepcopy(next(
                (mapping for mapping in mappings
                 if all(mapping.get(key) == value for key, value in query.items())),
                None,
            ))

        async def update_one(self, query, update):
            for mapping in mappings:
                if all(mapping.get(key) == value for key, value in query.items()):
                    mapping.update(deepcopy(update.get("$set") or {}))
                    for key in (update.get("$unset") or {}):
                        mapping.pop(key, None)
                    return SimpleNamespace(matched_count=1)
            return SimpleNamespace(matched_count=0)

    class Events:
        def __init__(self):
            self.rows = []

        async def insert_one(self, row):
            self.rows.append(deepcopy(row))

    events = Events()
    refreshes = []
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_protections=Protections(),
            order_execution_events=events,
        ),
    )
    monkeypatch.setattr(server, "_order_execution_identity", lambda _request: _async_value({
        "owner_id": owner_id,
        "role": "member",
    }))
    global_settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    global_settings["public_rollout_enabled"] = True
    global_settings["availability"]["auto_rm"]["public"] = True
    monkeypatch.setattr(
        server, "_load_order_execution_settings", lambda: _async_value(global_settings)
    )
    account_settings = deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    account_settings["auto_rm"]["enabled"] = True
    monkeypatch.setattr(
        server, "_load_order_execution_account", lambda *_args: _async_value(account_settings)
    )

    async def record_refresh(refreshed_owner_id):
        refreshes.append(refreshed_owner_id)

    monkeypatch.setattr(server, "_refresh_order_execution_owner", record_refresh)
    request = cast(Request, SimpleNamespace())
    with pytest.raises(server.HTTPException) as confirmation_error:
        await server.order_execution_auto_rm_resume_batch(
            request,
            {"positions": [{"tradingsymbol": "NIFTY-TEST", "product": "NRML"}]},
        )
    assert confirmation_error.value.status_code == 400
    assert not events.rows
    assert not refreshes

    result = await server.order_execution_auto_rm_resume_batch(
        request,
        {
            "confirm_resume": True,
            "positions": [
                {"tradingsymbol": "NIFTY-TEST", "product": "NRML"},
                {"tradingsymbol": "SENSEX-TEST", "product": "MIS"},
                {"tradingsymbol": "MISSING-TEST", "product": "NRML"},
                {"tradingsymbol": "OTHER-ACCOUNT-TEST", "product": "NRML"},
            ],
        },
    )

    assert [item["outcome"] for item in result["results"]] == [
        "REQUESTED",
        "REQUESTED",
        "FAILED",
        "FAILED",
    ]
    assert result["requested_count"] == 2
    assert result["already_requested_count"] == 0
    assert result["failed_count"] == 2
    assert [mapping["status"] for mapping in mappings] == [
        "REARM_REQUESTED",
        "REARM_REQUESTED",
        "PAUSED_BY_USER",
    ]
    assert len(events.rows) == 2
    assert refreshes == [owner_id]


async def _async_none(*_args):
    return None


async def _async_value(value):
    return value


async def _member_session(request):
    session = {"member_id": request.member_id}
    if hasattr(request, "broker_account_id"):
        session["broker_account_id"] = request.broker_account_id
    return session


def _request(**values):
    return cast(Request, SimpleNamespace(**values))
