import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pymongo.errors import AutoReconnect

import server


class SidebarNoteCollection:
    def __init__(self, document=None, error=None):
        self.document = document
        self.error = error

    async def find_one(self, query, projection):
        assert query == {"_id": "sidebar_note"}
        assert projection == {"_id": 0}
        if self.error:
            raise self.error
        return self.document


def test_sidebar_note_returns_explicit_empty_shape_when_no_note_is_saved(monkeypatch):
    collection = SidebarNoteCollection()
    monkeypatch.setattr(server, "db", SimpleNamespace(settings=collection))

    assert asyncio.run(server.get_sidebar_note()) == {"text": "", "updated_at": None}


def test_sidebar_note_returns_saved_document(monkeypatch):
    document = {"text": "Saved note", "updated_at": "2026-12-02T09:30:00+00:00"}
    collection = SidebarNoteCollection(document=document)
    monkeypatch.setattr(server, "db", SimpleNamespace(settings=collection))

    assert asyncio.run(server.get_sidebar_note()) == document


def test_sidebar_note_reports_database_unavailability(monkeypatch):
    collection = SidebarNoteCollection(error=AutoReconnect("database unavailable"))
    monkeypatch.setattr(server, "db", SimpleNamespace(settings=collection))

    with pytest.raises(HTTPException) as error:
        asyncio.run(server.get_sidebar_note())

    assert error.value.status_code == 503
    assert error.value.detail == "Sidebar note is temporarily unavailable"


def test_sidebar_note_reports_missing_database(monkeypatch):
    monkeypatch.setattr(server, "db", None)

    with pytest.raises(HTTPException) as error:
        asyncio.run(server.get_sidebar_note())

    assert error.value.status_code == 503
    assert error.value.detail == "Sidebar note is temporarily unavailable"
