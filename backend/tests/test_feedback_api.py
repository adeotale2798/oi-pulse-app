from copy import deepcopy

from fastapi.testclient import TestClient
import pytest

import server


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *_args):
        return self

    def limit(self, _limit):
        return self

    async def to_list(self, length=None):
        return deepcopy(self.rows[:length])


class FakeFeedbackCollection:
    def __init__(self, rows):
        self.rows = rows
        self.last_query = None

    def find(self, query, *_args, **_kwargs):
        self.last_query = query
        return FakeCursor([row for row in self.rows if all(row.get(key) == value for key, value in query.items())])

    async def find_one(self, query, *_args, **_kwargs):
        self.last_query = query
        return deepcopy(next((row for row in self.rows if all(row.get(key) == value for key, value in query.items())), None))

    async def count_documents(self, query):
        return sum(row.get("owner_id") == query.get("owner_id") for row in self.rows)

    async def insert_one(self, document):
        self.rows.append(deepcopy(document))

    async def delete_many(self, query):
        values = query.get("_id", {}).get("$in", [])
        self.rows = [row for row in self.rows if row.get("_id") not in values]


class FakeDatabase:
    def __init__(self, feedback, attachments):
        self.collections = {
            server.FEEDBACK_COLLECTION: feedback,
            server.FEEDBACK_ATTACHMENTS_COLLECTION: attachments,
        }

    def __getitem__(self, name):
        return self.collections[name]


def test_feedback_history_and_attachment_access_are_owner_scoped(monkeypatch):
    rows = [
        {
            "_id": "owned",
            "owner_id": "member:user-1",
            "category": "bug",
            "platform": "web",
            "description": "Owned feedback",
            "status": "new",
            "created_at": "2026-11-23T00:00:00+00:00",
            "attachments": [],
        },
        {
            "_id": "other",
            "owner_id": "member:user-2",
            "category": "bug",
            "platform": "web",
            "description": "Another user's feedback",
            "status": "new",
            "created_at": "2026-11-23T00:00:00+00:00",
            "attachments": [{"id": "other-file", "filename": "screen.png"}],
        },
    ]
    feedback = FakeFeedbackCollection(rows)
    attachments = FakeFeedbackCollection([])
    monkeypatch.setattr(server, "db", FakeDatabase(feedback, attachments))

    async def authenticated_member(_request):
        return "member:user-1", "member", {
            "display_name": "Asha",
            "account_email": "asha@example.test",
        }

    monkeypatch.setattr(server, "_feedback_identity", authenticated_member)
    server.app.dependency_overrides[server.require_desk_user] = lambda: "member"
    try:
        client = TestClient(server.app)
        history = client.get("/api/feedback/mine")
        history_query = feedback.last_query
        denied_attachment = client.get("/api/feedback/other/attachments/other-file")
    finally:
        server.app.dependency_overrides.pop(server.require_desk_user, None)

    assert history.status_code == 200
    assert [item["id"] for item in history.json()["items"]] == ["owned"]
    assert history.json()["account_email"] == "asha@example.test"
    assert history_query == {"owner_id": "member:user-1"}
    assert feedback.last_query == {"_id": "other"}
    assert denied_attachment.status_code == 404
    assert attachments.last_query is None


def test_admin_feedback_inbox_requires_admin_auth(monkeypatch):
    monkeypatch.setattr(server, "db", None)
    client = TestClient(server.app)

    response = client.get("/api/admin/feedback")

    assert response.status_code == 401


@pytest.mark.parametrize("file_count", [1, 2])
def test_feedback_submission_stores_validated_attachment_separately(monkeypatch, file_count):
    feedback = FakeFeedbackCollection([])
    attachments = FakeFeedbackCollection([])
    monkeypatch.setattr(server, "db", FakeDatabase(feedback, attachments))

    async def authenticated_member(_request):
        return "member:user-1", "member", {
            "display_name": "Asha",
            "account_email": "asha@example.test",
        }

    monkeypatch.setattr(server, "_feedback_identity", authenticated_member)
    server.app.dependency_overrides[server.require_desk_user] = lambda: "member"
    uploads = [("files", ("screen.png", b"\x89PNG\r\n\x1a\nimage", "image/png"))] * file_count
    try:
        client = TestClient(server.app)
        response = client.post(
            "/api/feedback",
            data={
                "category": "bug",
                "platform": "web",
                "description": "Screenshot attached",
                "rating": "4",
                "contact_email": "asha@example.test",
            },
            files=uploads,
        )
    finally:
        server.app.dependency_overrides.pop(server.require_desk_user, None)

    assert response.status_code == 200, response.text
    result = response.json()
    assert result["category"] == "bug"
    assert result["rating"] == 4
    assert len(result["attachments"]) == file_count
    assert result["attachments"][0]["content_type"] == "image/png"
    assert feedback.rows[0]["owner_id"] == "member:user-1"
    assert "data" not in feedback.rows[0]
    assert attachments.rows[0]["feedback_id"] == result["id"]
    assert attachments.rows[0]["data"].startswith(b"\x89PNG\r\n\x1a\n")
    assert len(attachments.rows) == file_count
