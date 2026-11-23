import asyncio
from copy import deepcopy
from types import SimpleNamespace

from starlette.requests import Request

import server


class FakeSettings:
    def __init__(self):
        self.document = None

    async def find_one(self, query):
        if self.document and self.document.get("_id") == query.get("_id"):
            return deepcopy(self.document)
        return None

    async def update_one(self, query, update, upsert=False):
        if not self.document and not upsert:
            return SimpleNamespace(matched_count=0)
        self.document = {"_id": query["_id"], **(self.document or {}), **update.get("$set", {})}
        return SimpleNamespace(matched_count=1)


class FakeAcceptances:
    def __init__(self):
        self.documents = {}

    async def find_one(self, query):
        return deepcopy(self.documents.get(query.get("_id")))

    async def update_one(self, query, update, upsert=False):
        subject = query["_id"]
        row = self.documents.setdefault(subject, {"_id": subject})
        row.update(update.get("$set", {}))
        if subject not in self.documents:
            self.documents[subject] = row
        if upsert:
            self.documents[subject] = row
        return SimpleNamespace(matched_count=1)


class FakeDatabase:
    def __init__(self):
        self.settings = FakeSettings()
        self.acceptances = FakeAcceptances()

    def __getitem__(self, collection):
        if collection == server.LEGAL_ACCEPTANCES_COLLECTION:
            return self.acceptances
        raise KeyError(collection)


def make_request():
    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/legal/terms/status",
        "headers": [],
        "query_string": b"",
        "server": ("striklenz.com", 443),
        "scheme": "https",
        "client": ("203.0.113.8", 1234),
    }, receive)


def test_admin_publish_advances_revision_only_when_content_changes(monkeypatch):
    database = FakeDatabase()
    monkeypatch.setattr(server, "db", database)
    content = "Updated legal terms. " * 8

    first = asyncio.run(server.publish_legal_terms(
        server.TermsPublishIn(content=content),
        _admin=True,
    ))
    same = asyncio.run(server.publish_legal_terms(
        server.TermsPublishIn(content=content),
        _admin=True,
    ))

    assert first["changed"] is True
    assert first["revision"].endswith("-1")
    assert first["content"] == content.strip()
    assert same["changed"] is False
    assert same["revision"] == first["revision"]


def test_previously_accepted_user_gets_each_new_revision_notice_once(monkeypatch):
    database = FakeDatabase()
    database.settings.document = {
        "_id": server.LEGAL_TERMS_SETTINGS_ID,
        "content": "Previous legal terms. " * 8,
        "revision": server.INITIAL_TERMS_REVISION,
        "revision_number": 0,
    }
    database.acceptances.documents["admin:global"] = {
        "_id": "admin:global",
        "revision": server.INITIAL_TERMS_REVISION,
        "accepted_at": "2026-11-23T00:00:00+00:00",
    }
    monkeypatch.setattr(server, "db", database)
    monkeypatch.setattr(
        server,
        "_admin_from_request",
        lambda _request: asyncio.sleep(0, result={"created_at": "now"}),
    )
    request = make_request()
    published = asyncio.run(server.publish_legal_terms(
        server.TermsPublishIn(content="Updated legal terms. " * 8),
        _admin=True,
    ))

    status = asyncio.run(server.get_legal_terms_status(request, _who="admin"))
    assert status["accepted"] is False
    assert status["notice_due"] is True

    asyncio.run(server.mark_legal_terms_notice_seen(
        server.TermsAcceptIn(revision=published["revision"]),
        request,
        _who="admin",
    ))
    status_after_notice = asyncio.run(server.get_legal_terms_status(request, _who="admin"))
    assert status_after_notice["notice_due"] is False
    assert status_after_notice["has_previous_acceptance"] is True
