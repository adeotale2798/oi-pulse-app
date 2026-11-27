import asyncio
from types import SimpleNamespace

import httpx
from fastapi import Request
from fastapi.testclient import TestClient

import holiday_calendar
import server
from market_hours import clear_uploaded_holidays


def setup_function():
    clear_uploaded_holidays()


def teardown_function():
    clear_uploaded_holidays()


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return self.payload


def test_fetch_nse_holidays_selects_latest_published_equity_year(monkeypatch):
    calls = []

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, url, params=None):
            calls.append((url, params))
            if url.endswith("exchange-communication-holidays"):
                return FakeResponse({})
            if url.endswith("holiday-year-list"):
                return FakeResponse({"year": ["2026", "2027"]})
            return FakeResponse({"CM": [
                {"tradingDate": "26-Jan-2027", "description": "Republic Day"},
                {"tradingDate": "04-Nov-2027", "description": "Diwali Laxmi Pujan*"},
            ]})

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    rows, year = asyncio.run(holiday_calendar.fetch_nse_holiday_rows())

    assert year == "2027"
    assert [row["date"] for row in rows] == ["2027-01-26", "2027-11-04"]
    assert rows[1]["session"] == "muhurat"
    assert calls[-1] == (
        "https://www.nseindia.com/api/holiday-master",
        {"type": "trading", "year": "2027"},
    )


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *_args):
        return self

    async def to_list(self, length):
        return self.rows[:length]


class FakeHolidays:
    def __init__(self, rows):
        self.rows = rows

    def find(self, *_args, **_kwargs):
        return FakeCursor(self.rows)

    async def delete_many(self, _query):
        self.rows.clear()

    async def insert_many(self, rows):
        self.rows.extend(rows)


class FakeSettings:
    def __init__(self):
        self.rows = {}

    async def update_one(self, query, update, upsert=False):
        self.rows.setdefault(query["_id"], {}).update(update.get("$set", {}))


def test_fetched_year_replaces_only_that_year_and_updates_runtime_calendar():
    old_rows = [
        {"date": "2026-12-25", "name": "Christmas"},
        {"date": "2027-01-26", "name": "Old Republic Day"},
    ]
    db = SimpleNamespace(nse_holidays=FakeHolidays(old_rows.copy()), settings=FakeSettings())
    replacement = [{"date": "2027-01-26", "name": "Republic Day", "session": None}]

    result = asyncio.run(holiday_calendar.save_fetched_holidays(db, replacement, "2027"))

    assert result["rows_saved"] == 1
    assert result["row_count"] == 2
    assert db.nse_holidays.rows == [old_rows[0], replacement[0]]
    assert db.settings.rows[holiday_calendar.META_ID]["refreshed_year"] == "2027"


def test_holiday_refresh_route_is_admin_only_and_returns_latest_year(monkeypatch):
    client = TestClient(server.app)
    assert client.post("/api/admin/upload/holidays/refresh").status_code == 401

    async def allow_admin(_request: Request):
        return True

    async def fetched_rows():
        return ([{"date": "2027-01-26", "name": "Republic Day"}], "2027")

    async def saved_rows(_db, rows, year):
        assert year == "2027"
        assert len(rows) == 1
        return {
            "rows_saved": 1,
            "row_count": 20,
            "uploaded_at": "2026-12-01T00:00:00+00:00",
            "source_filename": "NSE Download: Equity trading holidays (2027)",
        }

    monkeypatch.setattr(holiday_calendar, "fetch_nse_holiday_rows", fetched_rows)
    monkeypatch.setattr(holiday_calendar, "save_fetched_holidays", saved_rows)
    server.app.dependency_overrides[server.require_admin] = allow_admin
    try:
        response = client.post("/api/admin/upload/holidays/refresh")
        assert response.status_code == 200
        assert response.json()["refreshed_year"] == "2027"
        assert response.json()["row_count"] == 20
    finally:
        server.app.dependency_overrides.pop(server.require_admin, None)


def test_holiday_refresh_validation_failure_keeps_saved_calendar(monkeypatch):
    async def allow_admin(_request: Request):
        return True

    async def invalid_upstream():
        raise ValueError("unexpected NSE response")

    monkeypatch.setattr(holiday_calendar, "fetch_nse_holiday_rows", invalid_upstream)
    server.app.dependency_overrides[server.require_admin] = allow_admin
    try:
        response = TestClient(server.app).post("/api/admin/upload/holidays/refresh")
        assert response.status_code == 502
        assert "saved holidays were kept" in response.json()["detail"]
    finally:
        server.app.dependency_overrides.pop(server.require_admin, None)
