from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import server


class _Cursor:
    def __init__(self, rows):
        self.rows = deepcopy(rows)

    def sort(self, key, direction):
        self.rows.sort(key=lambda row: row.get(key) or datetime.min.replace(tzinfo=timezone.utc), reverse=direction < 0)
        return self

    def limit(self, length):
        self.rows = self.rows[:length]
        return self

    async def to_list(self, length):
        return deepcopy(self.rows[:length])


class _ReadOnlyCollection:
    def __init__(self, rows=None):
        self.rows = deepcopy(rows or [])

    @staticmethod
    def _matches(row, query):
        for key, expected in query.items():
            actual = row.get(key)
            if isinstance(expected, dict):
                if "$in" in expected and actual not in expected["$in"]:
                    return False
                if "$gte" in expected and (actual is None or actual < expected["$gte"]):
                    return False
                if "$lt" in expected and (actual is None or actual >= expected["$lt"]):
                    return False
            elif actual != expected:
                return False
        return True

    def find(self, query, projection=None):
        rows = [row for row in self.rows if self._matches(row, query)]
        if projection:
            excluded = {key for key, value in projection.items() if value == 0}
            rows = [
                {key: value for key, value in row.items() if key not in excluded}
                for row in rows
            ]
        return _Cursor(rows)


class _AttemptCollection:
    def __init__(self, rows):
        self.rows = deepcopy(rows)
        self.query = None

    async def delete_many(self, query):
        self.query = deepcopy(query)
        start = query["created_at"]["$lt"]
        prefix = query["event_key"]["$regex"].removeprefix("^")
        before = len(self.rows)
        self.rows = [
            row for row in self.rows
            if not (
                str(row.get("event_key") or "").startswith(prefix)
                and row.get("created_at") < start
            )
        ]
        return SimpleNamespace(deleted_count=before - len(self.rows))


class _Kite:
    def __init__(self):
        self.orders_response = [
            {
                "order_id": "trigger-1",
                "status": "CANCELLED",
                "tradingsymbol": "NIFTY-TEST",
                "quantity": 10,
                "filled_quantity": 0,
            },
            {
                "order_id": "exit-1",
                "tag": "SLZKS123",
                "status": "COMPLETE",
                "tradingsymbol": "NIFTY-TEST",
                "transaction_type": "SELL",
                "quantity": 10,
                "filled_quantity": 10,
                "pending_quantity": 0,
            },
            {
                "order_id": "stop-1",
                "tag": "SLZRMTEST",
                "status": "TRIGGER PENDING",
                "tradingsymbol": "NIFTY-TEST",
                "quantity": 10,
                "filled_quantity": 0,
                "pending_quantity": 10,
            },
            {"order_id": "unrelated-1", "tag": "other", "status": "COMPLETE"},
        ]
        self.trades_response = [
            {"order_id": "exit-1", "trade_id": "trade-1", "quantity": 10, "price": 100},
            {"order_id": "unrelated-1", "trade_id": "trade-2", "quantity": 50, "price": 1},
        ]

    def orders(self):
        return deepcopy(self.orders_response)

    def trades(self):
        return deepcopy(self.trades_response)


@pytest.mark.asyncio
async def test_order_execution_audit_reads_only_admin_records_and_broker_snapshot(monkeypatch):
    start = datetime(2026, 11, 23, 18, 30, tzinfo=timezone.utc)
    end = datetime(2026, 11, 24, 18, 30, tzinfo=timezone.utc)
    kite = _Kite()
    queued_reads = []

    async def queued_broker_read(owner_id, context, method):
        queued_reads.append((owner_id, context["kite"], method))
        return kite.orders() if method == "orders" else kite.trades()

    monkeypatch.setattr(
        server,
        "_order_execution_audit_day_window",
        lambda: ("2026-11-24", start, end),
    )
    monkeypatch.setattr(server, "tracker", SimpleNamespace(kite_user_id="admin-kite"))
    monkeypatch.setattr(
        server,
        "_order_execution_account_context",
        lambda owner_id: _account_context(owner_id, kite),
    )
    monkeypatch.setattr(
        server,
        "order_execution_runtime",
        SimpleNamespace(read_audit_broker_method=queued_broker_read),
    )
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_accounts=_ReadOnlyCollection([{
                "user_id": "admin",
                "role": "admin",
                "owner_id": "admin-owner",
                "broker_account_id": "admin-kite",
            }]),
            order_execution_events=_ReadOnlyCollection([
                {
                    "owner_id": "admin-owner",
                    "feature": "kill_switch",
                    "event_type": "order_detected",
                    "status": "EXIT_SUBMITTED",
                    "broker_order_id": "trigger-1",
                    "square_off_order_id": "exit-1",
                    "created_at": datetime(2026, 11, 24, 10, 0, tzinfo=timezone.utc),
                },
                {
                    "owner_id": "admin-owner",
                    "feature": "kill_switch",
                    "event_type": "kill_switch_check",
                    "stage": "underlying_quote",
                    "status": "FAILED",
                    "error": "NetworkException: quote request timed out",
                    "attempt_count": 2,
                    "checks": [{"name": "underlying_quote", "passed": False}],
                    "created_at": datetime(2026, 11, 24, 10, 1, tzinfo=timezone.utc),
                },
                {
                    "owner_id": "another-owner",
                    "feature": "kill_switch",
                    "status": "EXIT_SUBMITTED",
                    "created_at": datetime(2026, 11, 24, 10, 0, tzinfo=timezone.utc),
                },
                {
                    "owner_id": "admin-owner",
                    "feature": "auto_rm",
                    "status": "ACTION_UNKNOWN",
                    "created_at": datetime(2026, 11, 22, 10, 0, tzinfo=timezone.utc),
                },
            ]),
            order_execution_protections=_ReadOnlyCollection([{
                "owner_id": "admin-owner",
                "tradingsymbol": "NIFTY-TEST",
                "broker_order_id": "stop-1",
                "order_tag": "SLZRMTEST",
                "status": "PROTECTED",
                "updated_at": datetime(2026, 11, 24, 10, 1, tzinfo=timezone.utc),
            }]),
        ),
    )

    result = await server.admin_order_execution_audit_today(_admin=True)

    assert result["date"] == "2026-11-24"
    assert result["read_only"] is True
    assert len(result["events"]) == 2
    attempt = next(event for event in result["events"] if event["event_type"] == "kill_switch_check")
    assert attempt["status"] == "FAILED"
    assert attempt["attempt_count"] == 2
    assert attempt["checks"] == [{"name": "underlying_quote", "passed": False}]
    assert len(result["protections"]) == 1
    assert result["broker_snapshot"]["orders_available"] is True
    assert result["broker_snapshot"]["trades_available"] is True
    assert queued_reads == [
        ("admin-owner", kite, "orders"),
        ("admin-owner", kite, "trades"),
    ]
    assert {row["order_id"] for row in result["broker_snapshot"]["orders"]} == {
        "trigger-1", "exit-1", "stop-1",
    }
    assert [row["order_id"] for row in result["broker_snapshot"]["trades"]] == ["exit-1"]
    assert "owner_id" not in result["events"][0]


async def _account_context(_owner_id, kite):
    return {"kite": kite}


def test_order_execution_audit_uses_ist_calendar_day_boundaries():
    day, start, end = server._order_execution_audit_day_window(
        datetime(2026, 11, 23, 20, 0, tzinfo=timezone.utc)
    )

    assert day == "2026-11-24"
    assert start == datetime(2026, 11, 23, 18, 30, tzinfo=timezone.utc)
    assert end == datetime(2026, 11, 24, 18, 30, tzinfo=timezone.utc)


def test_order_execution_audit_selected_date_uses_ist_boundaries_and_rejects_bad_dates():
    day, start, end = server._order_execution_audit_window_for_date("2026-11-24")

    assert day == "2026-11-24"
    assert start == datetime(2026, 11, 23, 18, 30, tzinfo=timezone.utc)
    assert end == datetime(2026, 11, 24, 18, 30, tzinfo=timezone.utc)
    with pytest.raises(ValueError, match="YYYY-MM-DD"):
        server._order_execution_audit_window_for_date("24-11-2026")


def test_order_execution_audit_normalizes_naive_mongo_datetimes_as_utc():
    normalized = server._normalize_order_execution_audit_datetimes({
        "created_at": datetime(2026, 11, 24, 8, 44),
        "checks": [{"checked_at": datetime(2026, 11, 24, 8, 45, tzinfo=timezone.utc)}],
        "broker_timestamp": "2026-11-24 08:44:00",
    })

    assert normalized["created_at"] == datetime(2026, 11, 24, 8, 44, tzinfo=timezone.utc)
    assert normalized["checks"][0]["checked_at"].tzinfo == timezone.utc
    assert normalized["broker_timestamp"] == "2026-11-24 08:44:00"


@pytest.mark.asyncio
async def test_order_execution_audit_cleanup_deletes_old_attempts_only(monkeypatch):
    collection = _AttemptCollection([
        {
            "event_key": "attempt:old",
            "created_at": datetime(2026, 11, 24, 18, 29, tzinfo=timezone.utc),
        },
        {
            "event_key": "attempt:today",
            "created_at": datetime(2026, 11, 24, 18, 31, tzinfo=timezone.utc),
        },
        {
            "event_key": "ks:older-order-action",
            "created_at": datetime(2026, 11, 23, 18, 29, tzinfo=timezone.utc),
        },
    ])
    monkeypatch.setattr(
        server, "db", SimpleNamespace(order_execution_events=collection)
    )

    deleted = await server._prune_old_order_execution_audit_attempts(
        datetime(2026, 11, 24, 20, 0, tzinfo=timezone.utc)
    )

    assert deleted == 1
    assert {row["event_key"] for row in collection.rows} == {
        "attempt:today",
        "ks:older-order-action",
    }


@pytest.mark.asyncio
async def test_order_execution_audit_endpoint_requires_admin(monkeypatch):
    async def not_admin(_request):
        return False

    monkeypatch.setattr(server, "_is_admin_request", not_admin)

    response = TestClient(server.app).get("/api/admin/order-execution/audit/today")

    assert response.status_code == 401


@pytest.mark.asyncio
async def test_order_execution_audit_surfaces_missing_broker_snapshot(monkeypatch):
    start = datetime(2026, 11, 23, 18, 30, tzinfo=timezone.utc)
    end = datetime(2026, 11, 24, 18, 30, tzinfo=timezone.utc)
    monkeypatch.setattr(
        server,
        "_order_execution_audit_day_window",
        lambda: ("2026-11-24", start, end),
    )
    monkeypatch.setattr(server, "tracker", SimpleNamespace(kite_user_id="admin-kite"))
    monkeypatch.setattr(server, "_order_execution_account_context", lambda _owner_id: _no_context())
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_accounts=_ReadOnlyCollection([{
                "user_id": "admin",
                "role": "admin",
                "owner_id": "admin-owner",
                "broker_account_id": "admin-kite",
            }]),
            order_execution_events=_ReadOnlyCollection(),
            order_execution_protections=_ReadOnlyCollection(),
        ),
    )

    result = await server.admin_order_execution_audit_today(_admin=True)

    assert result["broker_snapshot"]["account_connected"] is False
    assert result["broker_snapshot"]["orders_available"] is False
    assert "not connected" in result["broker_snapshot"]["orders_error"]


@pytest.mark.asyncio
async def test_historical_audit_date_excludes_other_days_and_skips_live_broker_snapshot(monkeypatch):
    today_start = datetime(2026, 11, 26, 18, 30, tzinfo=timezone.utc)
    today_end = datetime(2026, 11, 27, 18, 30, tzinfo=timezone.utc)
    monkeypatch.setattr(
        server,
        "_order_execution_audit_day_window",
        lambda: ("2026-11-27", today_start, today_end),
    )
    monkeypatch.setattr(server, "tracker", SimpleNamespace(kite_user_id="admin-kite"))

    async def unexpected_broker_read(_owner_id):
        raise AssertionError("historical audit must not read today's Kite session")

    monkeypatch.setattr(server, "_order_execution_account_context", unexpected_broker_read)
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            order_execution_accounts=_ReadOnlyCollection([{
                "user_id": "admin",
                "role": "admin",
                "owner_id": "admin-owner",
                "broker_account_id": "admin-kite",
            }]),
            order_execution_events=_ReadOnlyCollection([
                {
                    "owner_id": "admin-owner",
                    "feature": "auto_rm",
                    "status": "DEGRADED",
                    "created_at": datetime(2026, 11, 23, 18, 30, tzinfo=timezone.utc),
                },
                {
                    "owner_id": "admin-owner",
                    "feature": "auto_rm",
                    "status": "PASS",
                    "created_at": datetime(2026, 11, 24, 18, 30, tzinfo=timezone.utc),
                },
            ]),
            order_execution_protections=_ReadOnlyCollection(),
        ),
    )

    result = await server.admin_order_execution_audit_today(
        date="2026-11-24", _admin=True
    )

    assert result["date"] == "2026-11-24"
    assert [row["status"] for row in result["events"]] == ["DEGRADED"]
    assert result["broker_snapshot"]["orders_available"] is False
    assert "only for today's audit date" in result["broker_snapshot"]["orders_error"]


async def _no_context():
    return None
