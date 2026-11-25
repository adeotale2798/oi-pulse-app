import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException, Request
from fastapi.testclient import TestClient

import server


def make_admin_request(token="admin-session-token"):
    headers = [(b"host", b"desk.example.test")]
    if token:
        headers.append((b"x-admin-token", token.encode("ascii")))
    return Request(
        {
            "type": "http",
            "http_version": "1.1",
            "method": "GET",
            "scheme": "https",
            "path": "/api/admin/platform/config",
            "raw_path": b"/api/admin/platform/config",
            "query_string": b"",
            "headers": headers,
            "client": ("198.51.100.10", 12345),
            "server": ("desk.example.test", 443),
        }
    )


def test_admin_session_lookup_failure_is_retryable_not_invalid_credentials(monkeypatch):
    class UnavailableAdminSessions:
        async def find_one(self, _query, maxTimeMS=None):
            raise RuntimeError("database unavailable")

    monkeypatch.setattr(server, "db", SimpleNamespace(admin_sessions=UnavailableAdminSessions()))
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(server.require_admin(make_admin_request()))

    assert exc_info.value.status_code == 503
    assert exc_info.value.detail == "Admin authentication is temporarily unavailable"


def test_admin_session_lookup_logs_sanitized_database_cause(monkeypatch):
    class UnavailableAdminSessions:
        async def find_one(self, _query, maxTimeMS=None):
            raise RuntimeError(
                "Mongo auth failed; mongodb+srv://operator:db-password@cluster.invalid/db "
                "access_token=broker-token; Authorization: Bearer admin-bearer-secret"
            )

    monkeypatch.setattr(server, "db", SimpleNamespace(admin_sessions=UnavailableAdminSessions()))
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)
    logged = []
    monkeypatch.setattr(server.logger, "warning", lambda *args: logged.append(args))

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(server.require_admin(make_admin_request()))
    template, args = logged[0][0], logged[0][1:]
    log_message = template % args if args else template

    assert exc_info.value.status_code == 503
    assert "Admin session lookup failed (RuntimeError)" in log_message
    assert "Mongo auth failed" in log_message
    assert "db-password" not in log_message
    assert "broker-token" not in log_message
    assert "admin-bearer-secret" not in log_message
    assert "admin-session-token" not in log_message


def test_admin_session_lookup_timeout_is_logged_as_timeout(monkeypatch):
    class SlowAdminSessions:
        async def find_one(self, _query, maxTimeMS=None):
            await asyncio.sleep(10)

    monkeypatch.setattr(server, "db", SimpleNamespace(admin_sessions=SlowAdminSessions()))
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)
    logged = []
    monkeypatch.setattr(server.logger, "warning", lambda *args: logged.append(args))

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(server.require_admin(make_admin_request()))
    template, args = logged[0][0], logged[0][1:]
    log_message = template % args if args else template

    assert exc_info.value.status_code == 503
    assert "Admin session lookup timed out (timeout_seconds=2.0)" in log_message


def test_auth_state_does_not_report_public_during_admin_session_store_outage(monkeypatch):
    class UnavailableAdminSessions:
        async def find_one(self, _query, maxTimeMS=None):
            raise RuntimeError("database unavailable")

    async def public_access():
        return True, None

    async def platform_config():
        return {}

    async def no_maintenance():
        return False

    async def walkthrough_enabled():
        return True

    monkeypatch.setattr(server, "db", SimpleNamespace(admin_sessions=UnavailableAdminSessions()))
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)
    monkeypatch.setattr(server, "_get_public_access_state", public_access)
    monkeypatch.setattr(server, "_load_platform_config", platform_config)
    monkeypatch.setattr(server, "_get_maintenance_state", no_maintenance)
    monkeypatch.setattr(server, "_get_sitewalkthrough_enabled", walkthrough_enabled)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(server.auth_state(make_admin_request()))

    assert exc_info.value.status_code == 503
    assert exc_info.value.detail == "Admin authentication is temporarily unavailable"


def test_missing_or_invalid_admin_session_remains_unauthorized(monkeypatch):
    class EmptyAdminSessions:
        async def find_one(self, _query, maxTimeMS=None):
            return None

    monkeypatch.setattr(server, "db", SimpleNamespace(admin_sessions=EmptyAdminSessions()))
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(server.require_admin(make_admin_request()))

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail == "Admin only"


def test_valid_admin_session_still_authorizes_settings(monkeypatch):
    session = {"created_at": datetime.now(timezone.utc).isoformat()}

    class AdminSessions:
        async def find_one(self, query, maxTimeMS=None):
            assert query == {"_id": "admin-session-token"}
            return session

    monkeypatch.setattr(server, "db", SimpleNamespace(admin_sessions=AdminSessions()))
    monkeypatch.setattr(server, "tracker", None)
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)

    assert asyncio.run(server.require_admin(make_admin_request())) is True


def test_admin_settings_save_and_reload_with_valid_session(monkeypatch):
    token = "admin-session-token"

    class Collection:
        def __init__(self, initial=None):
            self.document = initial

        async def find_one(self, query, maxTimeMS=None):
            if query.get("_id") == token:
                return {"created_at": datetime.now(timezone.utc).isoformat()}
            if self.document and query.get("_id") == self.document.get("_id"):
                return self.document
            return None

        async def update_one(self, _query, update, upsert=False):
            self.document = {
                **(self.document or {"_id": server.PLATFORM_CONFIG_ID}),
                **update["$set"],
            }

    settings = Collection({"_id": server.PLATFORM_CONFIG_ID})
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(admin_sessions=Collection(), settings=settings),
    )
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)
    monkeypatch.setattr(server, "tracker", None)

    client = TestClient(server.app)
    headers = {"X-Admin-Token": token}
    saved = client.post(
        "/api/admin/platform/config",
        headers=headers,
        json={"guest_login_enabled": True, "public_landing_enabled": True},
    )
    loaded = client.get("/api/admin/platform/config", headers=headers)

    assert saved.status_code == 200
    assert saved.json() == {"ok": True}
    assert settings.document["guest_login_enabled"] is True
    assert settings.document["public_landing_enabled"] is True
    assert loaded.status_code == 200
    assert loaded.json()["guest_login_enabled"] is True
    assert loaded.json()["public_landing_enabled"] is True


def test_admin_settings_read_and_save_fail_safely_when_config_store_is_unavailable(monkeypatch):
    class AdminSessions:
        async def find_one(self, _query, maxTimeMS=None):
            return {"created_at": datetime.now(timezone.utc).isoformat()}

    class UnavailableSettings:
        def __init__(self):
            self.write_attempts = 0

        async def find_one(self, _query, maxTimeMS=None):
            raise RuntimeError("database unavailable")

        async def update_one(self, *_args, **_kwargs):
            self.write_attempts += 1

    settings = UnavailableSettings()
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(admin_sessions=AdminSessions(), settings=settings),
    )
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)
    monkeypatch.setattr(server, "tracker", None)

    client = TestClient(server.app)
    headers = {"X-Admin-Token": "admin-session-token"}
    loaded = client.get("/api/admin/platform/config", headers=headers)
    saved = client.post(
        "/api/admin/platform/config",
        headers=headers,
        json={"guest_login_enabled": True},
    )

    assert loaded.status_code == 503
    assert loaded.json()["detail"] == "Admin settings are temporarily unavailable"
    assert saved.status_code == 503
    assert saved.json()["detail"] == "Admin settings are temporarily unavailable"
    assert settings.write_attempts == 0


def test_admin_settings_write_failure_is_returned_as_retryable_service_error(monkeypatch):
    class AdminSessions:
        async def find_one(self, _query, maxTimeMS=None):
            return {"created_at": datetime.now(timezone.utc).isoformat()}

    class UnavailableSettings:
        async def find_one(self, _query, maxTimeMS=None):
            return {"_id": server.PLATFORM_CONFIG_ID}

        async def update_one(self, *_args, **_kwargs):
            raise RuntimeError("database unavailable")

    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(admin_sessions=AdminSessions(), settings=UnavailableSettings()),
    )
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)
    monkeypatch.setattr(server, "tracker", None)

    saved = TestClient(server.app).post(
        "/api/admin/platform/config",
        headers={"X-Admin-Token": "admin-session-token"},
        json={"guest_login_enabled": True},
    )

    assert saved.status_code == 503
    assert saved.json()["detail"] == "Admin settings could not be saved; retry shortly"


def test_missing_admin_session_store_is_service_unavailable(monkeypatch):
    monkeypatch.setattr(server, "db", None)
    monkeypatch.setattr(server, "_is_local_dev_admin_bypass_request", lambda _request: False)

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(server.require_admin(make_admin_request()))

    assert exc_info.value.status_code == 503
