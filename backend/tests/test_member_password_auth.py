import asyncio
from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

import server


class FakeMembers:
    def __init__(self):
        self.documents = {}
        self.updates = []

    async def find_one(self, query, *_args, **_kwargs):
        for document in self.documents.values():
            if all(document.get(key) == value for key, value in query.items()):
                return deepcopy(document)
        return None

    async def insert_one(self, document):
        if document["_id"] in self.documents or any(
            row.get("email_normalized") == document.get("email_normalized")
            for row in self.documents.values()
        ):
            raise DuplicateEmailError()
        self.documents[document["_id"]] = deepcopy(document)
        return SimpleNamespace(inserted_id=document["_id"])

    async def update_one(self, query, update, **_kwargs):
        document = self.documents.get(query.get("_id"))
        if document:
            document.update(update.get("$set", {}))
            self.updates.append((query, update))
        return SimpleNamespace(matched_count=int(document is not None))


class DuplicateEmailError(Exception):
    code = 11000


class FakeSessions:
    def __init__(self):
        self.documents = []

    async def insert_one(self, document):
        self.documents.append(deepcopy(document))
        return SimpleNamespace(inserted_id=document["_id"])


class FakeSettings:
    async def find_one(self, query, *_args, **_kwargs):
        return None


def make_request():
    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/auth/signup",
        "headers": [(b"user-agent", b"pytest")],
        "query_string": b"",
        "server": ("striklenz.com", 443),
        "scheme": "https",
        "client": ("203.0.113.8", 1234),
    }, receive)


def configure_auth(monkeypatch, membership=None):
    members = FakeMembers()
    sessions = FakeSessions()
    monkeypatch.setattr(server, "db", SimpleNamespace(
        members=members,
        member_sessions=sessions,
        settings=FakeSettings(),
    ))
    monkeypatch.setattr(server, "_get_maintenance_state", lambda: asyncio.sleep(0, result=False))
    monkeypatch.setattr(server, "_load_platform_config", lambda: asyncio.sleep(0, result={
        "membership": membership or {"experience_enabled": True, "signup_enabled": True},
    }))
    monkeypatch.setattr(server, "MEMBER_PASSWORD_PBKDF2_ITERS", 120_000)
    return members, sessions


def signup_payload(**overrides):
    values = {
        "first_name": "Asha",
        "last_name": "Rao",
        "email": "Asha.Rao@example.test",
        "password": "correct horse battery",
        "confirm_password": "correct horse battery",
        "accepted_terms": True,
        "terms_revision": "2026-11-23",
        "attribution": {"utm_source": "newsletter"},
    }
    values.update(overrides)
    return server.MemberPasswordSignupIn(**values)


def test_member_password_signup_stores_only_hash_and_starts_basic_session(monkeypatch):
    members, sessions = configure_auth(monkeypatch)

    result = asyncio.run(server.member_password_signup(signup_payload(), make_request()))

    member = next(iter(members.documents.values()))
    assert member["email"] == "asha.rao@example.test"
    assert member["email_normalized"] == "asha.rao@example.test"
    assert member["first_name"] == "Asha"
    assert member["last_name"] == "Rao"
    assert member["name"] == "Asha Rao"
    assert member["provider"] == "email"
    assert member["plan"] == "normal"
    assert member["password_hash"] != "correct horse battery"
    assert "password" not in member
    assert member["terms_revision"] == "2026-11-23"
    assert result["is_member"] is True
    assert result["email"] == "asha.rao@example.test"
    assert sessions.documents[0]["user_id"] == member["_id"]
    assert len(result["token"]) >= 40


def test_member_signup_is_gated_by_admin_membership_rollout(monkeypatch):
    members, _sessions = configure_auth(
        monkeypatch,
        {"experience_enabled": True, "signup_enabled": False},
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(server.member_password_signup(signup_payload(), make_request()))

    assert error.value.status_code == 403
    assert members.documents == {}


def test_member_signup_requires_terms_and_matching_passwords(monkeypatch):
    configure_auth(monkeypatch)

    with pytest.raises(HTTPException) as terms_error:
        asyncio.run(server.member_password_signup(
            signup_payload(accepted_terms=False), make_request(),
        ))
    with pytest.raises(HTTPException) as password_error:
        asyncio.run(server.member_password_signup(
            signup_payload(confirm_password="a different password"), make_request(),
        ))

    assert terms_error.value.status_code == 400
    assert password_error.value.status_code == 400


def test_member_password_login_accepts_correct_password_and_rejects_bad_password(monkeypatch):
    members, sessions = configure_auth(monkeypatch)
    created = asyncio.run(server.member_password_signup(signup_payload(), make_request()))
    member = next(iter(members.documents.values()))
    payload = server.MemberPasswordLoginIn(
        email="ASHA.RAO@example.test",
        password="correct horse battery",
    )

    logged_in = asyncio.run(server.member_password_login(payload, make_request()))

    assert logged_in["is_member"] is True
    assert logged_in["email"] == "asha.rao@example.test"
    assert logged_in["token"] != created["token"]
    assert sessions.documents[-1]["user_id"] == member["_id"]

    with pytest.raises(HTTPException) as error:
        asyncio.run(server.member_password_login(
            server.MemberPasswordLoginIn(email=payload.email, password="not-the-password"),
            make_request(),
        ))
    assert error.value.status_code == 401
    assert error.value.detail == "Invalid email or password"


def test_email_already_used_by_google_cannot_create_password_account(monkeypatch):
    members, _sessions = configure_auth(monkeypatch)
    members.documents["google-subject"] = {
        "_id": "google-subject",
        "email": "asha.rao@example.test",
        "provider": "google",
    }

    with pytest.raises(HTTPException) as error:
        asyncio.run(server.member_password_signup(signup_payload(), make_request()))

    assert error.value.status_code == 409


def test_member_password_routes_create_and_reuse_one_member_account(monkeypatch):
    members, sessions = configure_auth(monkeypatch)
    client = TestClient(server.app)

    signup = client.post("/api/auth/signup", json={
        "first_name": "Asha",
        "last_name": "Rao",
        "email": "asha@example.test",
        "password": "correct horse battery",
        "confirm_password": "correct horse battery",
        "accepted_terms": True,
        "terms_revision": "2026-11-23",
    })
    login = client.post("/api/auth/password-login", json={
        "email": "ASHA@example.test",
        "password": "correct horse battery",
    })

    assert signup.status_code == 200
    assert login.status_code == 200
    assert signup.json()["is_member"] is True
    assert login.json()["email"] == "asha@example.test"
    assert signup.json()["token"] != login.json()["token"]
    assert len(members.documents) == 1
    assert len(sessions.documents) == 2
