import hashlib
from copy import deepcopy
from types import SimpleNamespace

from fastapi.testclient import TestClient

import server
from order_execution import DEFAULT_GLOBAL_SETTINGS


class _AccountCursor:
    def __init__(self, accounts):
        self.accounts = accounts

    def limit(self, _count):
        return self

    async def to_list(self, length):
        return self.accounts[:length]


class _AccountCollection:
    def __init__(self, accounts):
        self.accounts = accounts

    def find(self, query, projection=None):
        matches = [
            account
            for account in self.accounts
            if account.get("broker_account_id") == query.get("broker_account_id")
        ]
        return _AccountCursor(matches)


class _UserKiteCollection:
    async def find_one(self, query, projection=None):
        if str(query.get("member_id") or "").startswith("member-"):
            return {"api_secret_enc": "encrypted-secret"}
        return None


class _FakeRuntime:
    def __init__(self):
        self.updates = []

    async def handle_external_order_update(self, owner_id, payload):
        self.updates.append((owner_id, payload))


def _signed_payload():
    payload = {
        "order_id": "order-1",
        "order_timestamp": "2026-10-01 09:20:00",
        "user_id": "KITE-1",
        "status": "OPEN",
    }
    payload["checksum"] = hashlib.sha256(
        f"{payload['order_id']}{payload['order_timestamp']}test-secret".encode()
    ).hexdigest()
    return payload


def _setup_postback(monkeypatch, accounts):
    runtime = _FakeRuntime()
    global_settings = deepcopy(DEFAULT_GLOBAL_SETTINGS)
    global_settings["public_rollout_enabled"] = True
    global_settings["availability"]["kill_switch"]["public"] = True
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_accounts=_AccountCollection(accounts),
            user_kite=_UserKiteCollection(),
        ),
    )
    monkeypatch.setattr(server, "_decrypt_safe", lambda encrypted: "test-secret" if encrypted else None)

    async def load_settings():
        return global_settings

    monkeypatch.setattr(server, "_load_order_execution_settings", load_settings)
    monkeypatch.setattr(server, "order_execution_runtime", runtime)
    return runtime


def test_signed_postback_routes_to_its_matching_account(monkeypatch):
    runtime = _setup_postback(
        monkeypatch,
        [{
            "owner_id": "oe:member-1",
            "user_id": "member:member-1",
            "role": "member",
            "broker_user_id": "KITE-1",
            "broker_account_id": "KITE-1",
            "kill_switch": {"enabled": True},
        }],
    )

    response = TestClient(server.app).post(
        "/api/order-execution/kite-postback", json=_signed_payload()
    )

    assert response.status_code == 200
    assert response.json() == {"accepted": True}
    assert len(runtime.updates) == 1
    assert runtime.updates[0][0] == "oe:member-1"


def test_invalid_or_ambiguous_postbacks_never_reach_the_runtime(monkeypatch):
    account = {
        "owner_id": "oe:member-1",
        "user_id": "member:member-1",
        "role": "member",
        "broker_user_id": "KITE-1",
        "broker_account_id": "KITE-1",
        "kill_switch": {"enabled": True},
    }
    runtime = _setup_postback(monkeypatch, [account])
    invalid_payload = {**_signed_payload(), "checksum": "0" * 64}

    invalid = TestClient(server.app).post(
        "/api/order-execution/kite-postback", json=invalid_payload
    )
    assert invalid.status_code == 401
    assert runtime.updates == []

    ambiguous_runtime = _setup_postback(
        monkeypatch,
        [account, {
            **account,
            "owner_id": "oe:member-2",
            "user_id": "member:member-2",
        }],
    )
    ambiguous = TestClient(server.app).post(
        "/api/order-execution/kite-postback", json=_signed_payload()
    )
    assert ambiguous.status_code == 200
    assert ambiguous.json() == {"accepted": False, "reason": "account_ambiguous"}
    assert ambiguous_runtime.updates == []
