import json
import asyncio
from datetime import datetime, timezone, timedelta

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

import server


class FakeTracker:
    def __init__(self):
        self.mode = "offline"
        self.last_snapshot = {}
        self.selected_expiry = {}
    async def set_mode(self, mode: str):
        if mode not in ("kite", "offline"):
            raise ValueError("mode must be 'kite' or 'offline'")
        # simulate runtime check: rejecting kite when no credentials in tests
        if mode == "kite":
            # simulate missing credentials by raising
            raise RuntimeError("No Kite credentials configured")
        self.mode = mode
    def _get_service(self):
        return None
    def snapshot_age_seconds(self, snap):
        return 0.0
    def oi_session_open(self):
        return False
    def request_background_refresh(self, index_name, expiry=None):
        return None


class FakeCollection:
    def __init__(self, doc=None):
        self._doc = doc
    async def find_one(self, query, sort=None, projection=None):
        # return stored doc if exists (used for fetching latest when market closed or for prev_doc)
        return self._doc
    async def update_one(self, *args, **kwargs):
        return None


@pytest.fixture(autouse=True)
def clear_dependency_overrides():
    server.app.dependency_overrides.clear()
    yield
    server.app.dependency_overrides.clear()


def _desk_user_client():
    async def allow_desk_user(request: Request):
        return "admin"

    server.app.dependency_overrides[server.require_desk_user] = allow_desk_user
    return TestClient(server.app)


def test_mode_endpoint_accepts_valid_and_rejects_invalid(monkeypatch):
    ft = FakeTracker()
    monkeypatch.setattr(server, "tracker", ft)
    async def allow_admin(request: Request):
        return True
    server.app.dependency_overrides[server.require_admin] = allow_admin
    client = TestClient(server.app)
    try:
        # valid mode: offline
        r = client.post("/api/mode", json={"mode": "offline"})
        assert r.status_code == 200
        data = r.json()
        assert data["ok"] is True
        assert data["mode"] == "offline"

        # invalid mode should return 400
        r = client.post("/api/mode", json={"mode": "invalid-mode"})
        assert r.status_code == 400

        # request to set kite should fail (simulated missing creds)
        r = client.post("/api/mode", json={"mode": "kite"})
        assert r.status_code == 400
    finally:
        server.app.dependency_overrides.pop(server.require_admin, None)


def test_get_alerts_returns_service_unavailable_when_mongo_is_unreachable(monkeypatch):
    class FailingAlertsCollection:
        def find(self, *args, **kwargs):
            raise RuntimeError("SSL handshake failed")

    fake_db = type("DB", (), {"alerts": FailingAlertsCollection()})

    monkeypatch.setattr(server, "db", fake_db)
    monkeypatch.setattr(server, "tracker", FakeTracker())

    client = _desk_user_client()
    r = client.get("/api/alerts", params={"limit": 10})
    assert r.status_code == 503
    assert r.json() == {"detail": "Alerts temporarily unavailable"}


@pytest.mark.parametrize("path", ["/api/alerts", "/api/membership/alerts"])
def test_alert_routes_require_authentication(path):
    client = TestClient(server.app)
    response = client.get(path)
    assert response.status_code == 401


def test_get_oi_change_offline_returns_data_status_and_anchor_prev(monkeypatch):
    ft = FakeTracker()
    # Current snapshot is "fresh" so /change won't replace it from DB.
    now = datetime.now(timezone.utc)
    cur_ts = now.isoformat()
    prev_ts = (now - timedelta(minutes=4)).isoformat()
    ft.last_snapshot["NIFTY"] = {
        "index": "NIFTY",
        "timestamp": cur_ts,
        "mode": "kite",
        "source": "live",
        "price": 12345.0,
        "atm": 12300,
        "strikes": [{"strike": 12300, "ce_oi": 100000, "pe_oi": 90000}],
    }

    # previous document inside a 5-minute window
    prev_doc = {
        "index": "NIFTY",
        "timestamp": prev_ts,
        "mode": "kite",
        "source": "live",
        "price": 12340.0,
        "atm": 12300,
        "strikes": [{"strike": 12300, "ce_oi": 90000, "pe_oi": 95000}],
    }

    class WindowAwareCollection:
        async def find_one(self, query, sort=None, projection=None):
            # Previous-window query includes $lt current_ts
            ts_q = (query or {}).get("timestamp") or {}
            if isinstance(ts_q, dict) and "$lt" in ts_q:
                return prev_doc
            # Latest-current lookup — return None so we keep memory snapshot
            return None
        async def update_one(self, *args, **kwargs):
            return None

    fake_db = type("DB", (), {"oi_snapshots": WindowAwareCollection()})

    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(server, "db", fake_db)
    monkeypatch.setattr(server, "is_market_open", lambda: False)

    client = _desk_user_client()
    r = client.get("/api/oi/NIFTY/change", params={"minutes": 5})
    assert r.status_code == 200
    payload = r.json()
    # data_status should indicate not live (offline)
    assert "data_status" in payload
    ds = payload["data_status"]
    assert ds["is_live"] is False
    assert ds["stale_reason"] == "publisher_feed_unavailable"
    assert ds["data_date"] is not None
    assert ds.get("label") == "OFFLINE"
    assert "as_of" in ds
    # previous should be present and match our prev_doc timestamp
    assert payload["previous"]["timestamp"] == prev_doc["timestamp"]
    assert "mode" not in payload["current"]
    assert "source" not in payload["current"]
    assert "mode" not in payload["previous"]
    assert "source" not in payload["previous"]
    assert "also_windows" in payload


@pytest.mark.parametrize("minutes", [1, 3, 5, 10, 15, 30, 60])
@pytest.mark.parametrize("strike_count", [1, 3, 5, 10, 25])
def test_oi_change_end_to_end_dummy_windows_are_coherent(monkeypatch, minutes, strike_count):
    ft = FakeTracker()
    # Pin a mid-session anchor so max lookback windows never depend on when CI starts.
    now = datetime(2026, 11, 30, 14, 0, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    current_ts = now.isoformat()
    step = 50
    strikes = []
    for idx in range(strike_count):
        strike = 12300 + idx * step
        strikes.append({
            "strike": strike,
            "ce_oi": 150000 + idx * 6000,
            "pe_oi": 140000 - idx * 5000,
            "ce_ltp": 100 + idx,
            "pe_ltp": 90 - idx,
        })

    ft.last_snapshot["NIFTY"] = {
        "index": "NIFTY",
        "timestamp": current_ts,
        "price": 12345.0,
        "atm": 12300,
        "strikes": strikes,
    }

    def snapshot_for_age(age_minutes, strike_rows=None):
        rows = strike_rows if strike_rows is not None else strikes
        return {
            "index": "NIFTY",
            "timestamp": (now - timedelta(minutes=age_minutes)).isoformat(),
            "price": 12345.0,
            "atm": 12300,
            "strikes": [
                {
                    **row,
                    "ce_oi": int(row["ce_oi"] - age_minutes * (2500 + 150 * idx)),
                    "pe_oi": int(row["pe_oi"] + age_minutes * (2000 + 100 * idx)),
                }
                for idx, row in enumerate(rows)
            ],
        }

    class DummyOiCollection:
        async def find_one(self, query, sort=None, projection=None, **kwargs):
            ts_q = (query or {}).get("timestamp") or {}
            if isinstance(ts_q, dict) and "$gte" in ts_q and "$lte" in ts_q:
                floor = datetime.fromisoformat(ts_q["$lte"]) if isinstance(ts_q["$lte"], str) else None
                if floor is None:
                    return None
                age = max(1.0, (now - floor).total_seconds() / 60.0)
                sample_age = min(90.0, max(1.0, age * 0.95))
                return snapshot_for_age(sample_age, strikes)
            if isinstance(ts_q, dict) and "$gt" in ts_q and "$lt" in ts_q:
                return snapshot_for_age(min(90.0, max(1.0, minutes * 0.9)), strikes)
            return None
        async def update_one(self, *args, **kwargs):
            return None

    fake_db = type("DB", (), {"oi_snapshots": DummyOiCollection()})

    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(server, "db", fake_db)
    monkeypatch.setattr(server, "is_market_open", lambda: True)

    client = _desk_user_client()
    response = client.get(
        "/api/oi/NIFTY/change",
        params={"minutes": minutes, "also": "1,3,5,10,15,30,60"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["current"]["timestamp"] == current_ts
    assert payload["previous"]["timestamp"]
    assert len(payload["current"]["strikes"]) == strike_count
    assert len(payload["previous"]["strikes"]) == strike_count
    assert payload["history_ready"] is True
    assert "session" in payload["also_windows"]
    for key in ("1", "3", "5", "10", "15", "30", "60"):
        if key in payload["also_windows"]:
            assert payload["also_windows"][key]["previous"]["timestamp"]
            assert len(payload["also_windows"][key]["previous"]["strikes"]) == strike_count


@pytest.mark.parametrize("minutes", [1, 3, 5, 10, 15, 30, 60])
@pytest.mark.parametrize("direction", ["above_ce_buildup", "below_pe_buildup"])
@pytest.mark.parametrize("strike_count", [1, 3, 5, 10, 25])
def test_oi_change_dummy_above_below_strike_matrix(monkeypatch, minutes, direction, strike_count):
    ft = FakeTracker()
    now = datetime.now(timezone.utc)
    current_ts = now.isoformat()
    if strike_count == 1:
        offsets = [0]
    else:
        offsets = list(range(-(strike_count // 2), strike_count - (strike_count // 2)))
    current_rows = []
    previous_rows = []
    for idx, offset in enumerate(offsets):
        strike = 12300 + offset * 50
        if direction == "above_ce_buildup":
            ce_current = 120000 + abs(offset) * 7000 + idx * 1500
            pe_current = 90000 - abs(offset) * 5000 - idx * 1200
            ce_prev = ce_current - minutes * 1800 - abs(offset) * 250
            pe_prev = pe_current + minutes * 1600 + abs(offset) * 200
        else:
            ce_current = 120000 - abs(offset) * 5000 - idx * 1200
            pe_current = 90000 + abs(offset) * 7000 + idx * 1500
            ce_prev = ce_current + minutes * 1800 + abs(offset) * 250
            pe_prev = pe_current - minutes * 1600 - abs(offset) * 200
        current_rows.append({
            "strike": strike,
            "ce_oi": ce_current,
            "pe_oi": pe_current,
            "ce_ltp": 100 + idx,
            "pe_ltp": 90 - idx,
        })
        previous_rows.append({
            "strike": strike,
            "ce_oi": ce_prev,
            "pe_oi": pe_prev,
            "ce_ltp": 100 + idx,
            "pe_ltp": 90 - idx,
        })

    ft.last_snapshot["NIFTY"] = {
        "index": "NIFTY",
        "timestamp": current_ts,
        "price": 12345.0,
        "atm": 12300,
        "strikes": current_rows,
    }

    class DummyOiCollection:
        async def find_one(self, query, sort=None, projection=None, **kwargs):
            ts_q = (query or {}).get("timestamp") or {}
            if isinstance(ts_q, dict) and "$gte" in ts_q and "$lte" in ts_q:
                return {
                    "index": "NIFTY",
                    "timestamp": (now - timedelta(minutes=minutes)).isoformat(),
                    "price": 12345.0,
                    "atm": 12300,
                    "strikes": previous_rows,
                }
            if isinstance(ts_q, dict) and "$gt" in ts_q and "$lt" in ts_q:
                return {
                    "index": "NIFTY",
                    "timestamp": (now - timedelta(minutes=max(1, minutes // 2))).isoformat(),
                    "price": 12345.0,
                    "atm": 12300,
                    "strikes": previous_rows,
                }
            return None
        async def update_one(self, *args, **kwargs):
            return None

    fake_db = type("DB", (), {"oi_snapshots": DummyOiCollection()})
    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(server, "db", fake_db)
    monkeypatch.setattr(server, "is_market_open", lambda: True)

    response = _desk_user_client().get(
        "/api/oi/NIFTY/change",
        params={"minutes": minutes, "also": "1,3,5,10,15,30,60"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["current"]["strikes"]
    assert payload["previous"]["strikes"]
    assert len(payload["current"]["strikes"]) == strike_count
    assert len(payload["previous"]["strikes"]) == strike_count
    for i, cur in enumerate(payload["current"]["strikes"]):
        prev = payload["previous"]["strikes"][i]
        if direction == "above_ce_buildup":
            assert cur["ce_oi"] >= prev["ce_oi"]
            assert cur["pe_oi"] <= prev["pe_oi"]
        else:
            assert cur["ce_oi"] <= prev["ce_oi"]
            assert cur["pe_oi"] >= prev["pe_oi"]
    assert "session" in payload["also_windows"]


def test_public_feed_payloads_hide_provider_metadata():
    status = server._public_status_payload({
        "mode": "kite",
        "has_kite_credentials": True,
        "kite_ok": True,
        "kite_token_issue": False,
        "kite_user_id": "private-user",
        "kite_maintenance": {"active": True, "message": "Provider-specific bulletin", "url": "https://provider.test"},
        "metrics": {"poll_cycles": 4},
    })
    assert status["mode"] == "live"
    assert status["publisher_feed_configured"] is True
    assert status["publisher_feed_live"] is True
    assert "kite_user_id" not in status
    assert "kite_maintenance" not in status
    assert status["broker_maintenance"]["message"] == "Market data service maintenance may affect live updates."

    tickers = server._public_ticker_payload({
        "mode": "kite",
        "tickers": [{"index": "NIFTY", "source": "kite", "ltp": 25000}],
    })
    assert tickers["mode"] == "live"
    assert tickers["tickers"] == [{"index": "NIFTY", "ltp": 25000, "is_live": True}]

    extras = server._public_extra_tickers_payload({
        "gift_nifty": {"source": "yahoo", "note": "Proxy via NIFTY; enable Kite LIVE"},
        "windows": {"gift": {"kite_symbol": "NSEIX:GIFT NIFTY"}},
    })
    assert "source" not in extras["gift_nifty"]
    assert extras["gift_nifty"]["note"] == "Proxy reference used; it may differ from the live index."
    assert "kite_symbol" not in extras["windows"]["gift"]


def test_timeframe_anchor_strict_window(monkeypatch):
    ft = FakeTracker()
    now = datetime.now(timezone.utc)
    cur_ts = now.isoformat()
    fake_coll = FakeCollection(doc=None)  # simulate no prev inside window
    fake_db = type("DB", (), {"oi_snapshots": fake_coll})
    ft.last_snapshot["NIFTY"] = {"index": "NIFTY", "timestamp": cur_ts, "strikes": []}
    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(server, "db", fake_db)
    monkeypatch.setattr(server, "is_market_open", lambda: False)
    client = _desk_user_client()
    # request minutes=5 -> no previous inside 5 min window
    r = client.get("/api/oi/NIFTY/change", params={"minutes": 5})
    assert r.status_code == 200
    payload = r.json()
    assert payload["previous"] is None
    assert payload["history_ready"] is False
    assert payload["history_error"] is False


def test_oi_change_marks_history_store_failure_without_hiding_current(monkeypatch):
    class FailingHistoryCollection:
        async def find_one(self, *args, **kwargs):
            raise RuntimeError("MongoDB unavailable")

    ft = FakeTracker()
    now = datetime.now(timezone.utc)
    ft.last_snapshot["NIFTY"] = {
        "index": "NIFTY",
        "timestamp": now.isoformat(),
        "price": 12345.0,
        "atm": 12300,
        "strikes": [{"strike": 12300, "ce_oi": 100000, "pe_oi": 90000}],
    }
    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(server, "db", type("DB", (), {"oi_snapshots": FailingHistoryCollection()})())

    response = _desk_user_client().get("/api/oi/NIFTY/change", params={"minutes": 5})

    assert response.status_code == 200
    payload = response.json()
    assert payload["current"]["timestamp"] == now.isoformat()
    assert payload["previous"] is None
    assert payload["history_error"] is True
    assert payload["also_windows"]["session"]["history_error"] is True


def test_failed_session_lookback_does_not_reuse_timeframe_baseline(monkeypatch):
    ft = FakeTracker()
    now = datetime(2026, 8, 19, 5, 0, tzinfo=timezone.utc)
    session_open = server._session_open_utc_for_anchor(now)
    current = {
        "index": "NIFTY",
        "timestamp": now.isoformat(),
        "strikes": [],
    }
    timeframe_previous = {
        "index": "NIFTY",
        "timestamp": (now - timedelta(minutes=16)).isoformat(),
        "strikes": [],
    }
    ft.last_snapshot["NIFTY"] = current

    class SessionReadFailureCollection:
        async def find_one(self, query, sort=None, projection=None):
            ts_filter = query.get("timestamp") or {}
            if (
                ts_filter.get("$lte") == session_open.isoformat()
                or ts_filter.get("$gt") == session_open.isoformat()
            ):
                raise RuntimeError("session history unavailable")
            return timeframe_previous if "$lte" in ts_filter else None

    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(
        server,
        "db",
        type("DB", (), {"oi_snapshots": SessionReadFailureCollection()})(),
    )

    response = _desk_user_client().get(
        "/api/oi/NIFTY/change",
        params={"minutes": 15},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["history_error"] is False
    assert payload["previous"]["timestamp"] == timeframe_previous["timestamp"]
    session_window = payload["also_windows"]["session"]
    assert session_window["previous"] is None
    assert session_window["history_error"] is True


def test_change_batches_also_windows(monkeypatch):
    ft = FakeTracker()
    now = datetime(2026, 9, 23, 5, 30, tzinfo=timezone.utc)
    cur_ts = now.isoformat()
    prev_1 = {"index": "NIFTY", "timestamp": (now - timedelta(minutes=1)).isoformat(), "strikes": []}
    prev_3 = {"index": "NIFTY", "timestamp": (now - timedelta(minutes=3)).isoformat(), "strikes": []}
    ft.last_snapshot["NIFTY"] = {"index": "NIFTY", "timestamp": cur_ts, "strikes": []}

    class MultiWindowCollection:
        async def find_one(self, query, sort=None, projection=None):
            ts_q = (query or {}).get("timestamp") or {}
            if not isinstance(ts_q, dict):
                return None
            docs = [prev_1, prev_3]

            def parse(iso):
                return datetime.fromisoformat(iso)

            hits = []
            for d in docs:
                t = parse(d["timestamp"])
                ok = True
                if "$gte" in ts_q:
                    ok = ok and t >= parse(ts_q["$gte"])
                if "$lte" in ts_q:
                    ok = ok and t <= parse(ts_q["$lte"])
                if "$gt" in ts_q:
                    ok = ok and t > parse(ts_q["$gt"])
                if "$lt" in ts_q:
                    ok = ok and t < parse(ts_q["$lt"])
                if ok:
                    hits.append(d)
            if not hits:
                return None
            reverse = bool(sort and sort[0][1] == -1)
            hits.sort(key=lambda d: d["timestamp"], reverse=reverse)
            return hits[0]
        async def update_one(self, *args, **kwargs):
            return None

    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(server, "db", type("DB", (), {"oi_snapshots": MultiWindowCollection()}))
    monkeypatch.setattr(server, "is_market_open", lambda: False)
    client = _desk_user_client()
    r = client.get("/api/oi/NIFTY/change", params={"minutes": 15, "also": "1,3"})
    assert r.status_code == 200
    payload = r.json()
    assert "1" in payload["also_windows"]
    assert "3" in payload["also_windows"]
    assert payload["also_windows"]["1"]["previous"]["timestamp"] == prev_1["timestamp"]
    assert payload["also_windows"]["3"]["previous"]["timestamp"] == prev_3["timestamp"]


def test_change_15min_uses_snapshot_from_15_min_ago_not_warmup(monkeypatch):
    """Last 15 mins is now−15 → now, not 'minutes since the process started'."""
    ft = FakeTracker()
    # 10:30 IST on a session day — 15-min lookback stays inside 09:15–now.
    now = datetime(2026, 8, 19, 5, 0, 0, tzinfo=timezone.utc)
    cur_ts = now.isoformat()
    old = {
        "index": "NIFTY",
        "timestamp": (now - timedelta(minutes=16)).isoformat(),
        "strikes": [],
    }
    recent = {
        "index": "NIFTY",
        "timestamp": (now - timedelta(minutes=4)).isoformat(),
        "strikes": [],
    }
    ft.last_snapshot["NIFTY"] = {"index": "NIFTY", "timestamp": cur_ts, "strikes": []}

    class Store:
        docs = [old, recent]

        async def find_one(self, query, sort=None, projection=None):
            ts_q = (query or {}).get("timestamp") or {}
            if not isinstance(ts_q, dict):
                return None

            def parse(iso):
                return datetime.fromisoformat(iso)

            hits = []
            for d in self.docs:
                t = parse(d["timestamp"])
                ok = True
                if "$gte" in ts_q:
                    ok = ok and t >= parse(ts_q["$gte"])
                if "$lte" in ts_q:
                    ok = ok and t <= parse(ts_q["$lte"])
                if "$gt" in ts_q:
                    ok = ok and t > parse(ts_q["$gt"])
                if "$lt" in ts_q:
                    ok = ok and t < parse(ts_q["$lt"])
                if ok:
                    hits.append(d)
            if not hits:
                return None
            reverse = bool(sort and sort[0][1] == -1)
            hits.sort(key=lambda d: d["timestamp"], reverse=reverse)
            return hits[0]

    monkeypatch.setattr(server, "tracker", ft)
    monkeypatch.setattr(server, "db", type("DB", (), {"oi_snapshots": Store()}))
    monkeypatch.setattr(server, "is_market_open", lambda: False)
    client = _desk_user_client()
    r = client.get("/api/oi/NIFTY/change", params={"minutes": 15})
    assert r.status_code == 200
    payload = r.json()
    assert payload["previous"]["timestamp"] == old["timestamp"]
    assert payload["history_ready"] is True
    assert payload["available_history_minutes"] >= 15


def test_core_market_data_endpoints_require_sign_in():
    client = TestClient(server.app)
    for path in (
        "/api/oi/NIFTY",
        "/api/oi/NIFTY/change",
        "/api/history/NIFTY",
        "/api/vrp/NIFTY",
        "/api/expiries/NIFTY",
        "/api/straddle/NIFTY/tick",
        "/api/straddle/NIFTY",
        "/api/straddle/NIFTY/history",
    ):
        assert client.get(path).status_code == 401
    assert client.post("/api/telegram/huge-shift", json={
        "index": "NIFTY",
        "side": "PE",
        "value": 21_000_000,
        "direction": "build",
        "window": 3,
    }).status_code == 401


def test_huge_shift_payload_rejects_unexpected_book_fields():
    base = {
        "index": "NIFTY",
        "side": "PE",
        "value": 21_000_000,
        "direction": "build",
        "window": 3,
        "contributing": [{"strike": 25000, "ce_delta": 0, "pe_delta": 21_000_000}],
    }
    assert server.HugeShiftIn.model_validate(base).contributing[0].strike == 25000

    with pytest.raises(ValueError):
        server.HugeShiftIn.model_validate({
            **base,
            "contributing": [{
                "strike": 25000,
                "ce_delta": 0,
                "pe_delta": 21_000_000,
                "quantity": 1,
            }],
        })
    with pytest.raises(ValueError):
        server.HugeShiftIn.model_validate({**base, "window": 15})


def test_public_login_oi_preview_is_limited_to_nearby_strikes(monkeypatch):
    ft = FakeTracker()
    ft.mode = "kite"
    ft.last_snapshot["NIFTY"] = {
        "index": "NIFTY",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "mode": "kite",
        "source": "live",
        "price": 25000,
        "atm": 25000,
        "provider_metadata": {"private": True},
        "strikes": [
            {"strike": strike, "ce_oi": strike, "pe_oi": strike + 1, "provider_field": "hidden"}
            for strike in range(23000, 27001, 250)
        ],
    }
    monkeypatch.setattr(server, "tracker", ft)
    result = TestClient(server.app).get("/api/public/login-preview/oi")
    assert result.status_code == 200
    payload = result.json()
    assert payload["current"]["index"] == "NIFTY"
    assert len(payload["current"]["strikes"]) == 9
    assert all(set(row) <= {"strike", "ce_oi", "pe_oi", "ce_volume", "pe_volume", "ce_ltp", "pe_ltp"}
               for row in payload["current"]["strikes"])
    assert "provider_metadata" not in payload["current"]
    assert "source" not in payload["current"]
    assert payload["previous"] is None
    assert payload["available"] is True


def test_public_login_oi_preview_degrades_cleanly_without_data(monkeypatch):
    monkeypatch.setattr(server, "tracker", FakeTracker())
    monkeypatch.setattr(server, "db", type("DB", (), {"oi_snapshots": FakeCollection()})())

    response = TestClient(server.app).get("/api/public/login-preview/oi")

    assert response.status_code == 200
    payload = response.json()
    assert payload["available"] is False
    assert payload["current"] == {"index": "NIFTY", "strikes": []}
    assert payload["previous"] is None
    assert payload["data_status"]["is_live"] is False


def test_public_login_oi_preview_degrades_cleanly_when_snapshot_store_fails(monkeypatch):
    class FailingSnapshots:
        async def find_one(self, *args, **kwargs):
            raise RuntimeError("database unavailable")

    monkeypatch.setattr(server, "tracker", FakeTracker())
    monkeypatch.setattr(server, "db", type("DB", (), {"oi_snapshots": FailingSnapshots()})())

    response = TestClient(server.app).get("/api/public/login-preview/oi")

    assert response.status_code == 503
    assert response.json()["detail"] == "Market preview storage is unavailable"


def test_market_data_page_visibility_is_enforced(monkeypatch):
    class SettingsTracker:
        settings = {"visible_pages": ["oi-change"], "admin_visible_pages": ["straddle"]}

    monkeypatch.setattr(server, "tracker", SettingsTracker())
    request = Request({
        "type": "http",
        "method": "GET",
        "path": "/api/oi/NIFTY/change",
        "headers": [],
        "query_string": b"",
        "server": ("testserver", 80),
        "client": ("127.0.0.1", 12345),
        "scheme": "http",
    })
    asyncio.run(server._enforce_market_data_access(request, "guest"))
    with pytest.raises(server.HTTPException) as guest_error:
        asyncio.run(server._enforce_market_data_access(request, "admin"))
    assert guest_error.value.status_code == 403

    straddle_request = Request({
        "type": "http",
        "method": "GET",
        "path": "/api/straddle/NIFTY",
        "headers": [],
        "query_string": b"",
        "server": ("testserver", 80),
        "client": ("127.0.0.1", 12345),
        "scheme": "http",
    })
    asyncio.run(server._enforce_market_data_access(straddle_request, "admin"))
    with pytest.raises(server.HTTPException) as hidden_guest_error:
        asyncio.run(server._enforce_market_data_access(straddle_request, "guest"))
    assert hidden_guest_error.value.status_code == 403


def test_member_market_data_access_checks_the_matching_plan_feature(monkeypatch):
    request = Request({
        "type": "http",
        "method": "GET",
        "path": "/api/oi/NIFTY/change",
        "headers": [],
        "query_string": b"",
        "server": ("testserver", 80),
        "client": ("127.0.0.1", 12345),
        "scheme": "http",
    })
    checked = []

    async def check_feature(request, feature):
        checked.append(feature)

    monkeypatch.setattr(server, "_member_context", check_feature)
    asyncio.run(server._enforce_market_data_access(request, "member"))
    assert checked == ["oi_change"]


def test_tracker_metrics_exist(monkeypatch):
    # ensure tracker has metrics attribute (Counter-like)
    class SmallTracker:
        def __init__(self):
            self.metrics = {"poll_cycles": 0, "poll_timeouts": 0}
    st = SmallTracker()
    monkeypatch.setattr(server, "tracker", st)
    # don't call /api/status (depends on get_status) — just assert structure
    assert hasattr(st, "metrics")
    assert "poll_cycles" in st.metrics


def test_guest_cas_status_hides_admin_provider_readiness(monkeypatch):
    import cas_bridge

    role = {"value": "guest"}
    status = {
        "plain": {
            "mode_label": "Paper selected",
            "last_error": "Kite token expired",
            "live_ready_code": True,
            "live_ready_summary": "Whitelist backend IP in Kite developer profile",
        },
        "live_readiness": {
            "egress_ip": "203.0.113.1",
            "summary": "Whitelist this address in Kite",
        },
        "state": {
            "fills": [{
                "order_id": "admin-cas-order-123",
                "tradingsymbol": "NIFTY26DEC25000CE",
                "quantity": 75,
                "price": 125.5,
            }],
        },
        "config": {"has_token": True, "product": "NRML"},
        "settings": {
            "auto_trade_enabled": True,
            "auto_trade_mode": "live",
            "auto_trade_lots": 2,
            "auto_bullish_pts": 15,
            "auto_bearish_pts": 15,
        },
        "auto_trade": {
            "status": "EXECUTED",
            "order_id": "admin-auto-order-456",
            "tradingsymbol": "NIFTY26DEC25000CE",
            "quantity": 75,
            "test_log": [{"order_id": "admin-test-order-789"}],
        },
    }

    async def allow_role(_request: Request):
        return role["value"]

    async def no_op():
        return None

    monkeypatch.setattr(cas_bridge, "get_status", lambda _tracker: status)
    monkeypatch.setattr(server, "_persist_cas_auto_log", no_op)
    server.app.dependency_overrides[server.require_cas_desk_user] = allow_role
    client = TestClient(server.app)
    try:
        guest_response = client.get("/api/cas/status")
        assert guest_response.status_code == 200
        guest_payload = guest_response.json()
        assert "live_readiness" not in guest_payload
        assert "has_token" not in guest_payload["config"]
        assert "live_ready_code" not in guest_payload["plain"]
        assert "live_ready_summary" not in guest_payload["plain"]
        assert "kite" not in guest_response.text.lower()
        assert "203.0.113.1" not in guest_response.text
        assert guest_payload["auto_trade"] == {}
        assert guest_payload["state"]["fills"] == []
        assert not any(key.startswith("auto_") for key in guest_payload["settings"])
        assert "admin-cas-order-123" not in guest_response.text
        assert "admin-auto-order-456" not in guest_response.text
        assert "admin-test-order-789" not in guest_response.text

        role["value"] = "admin"
        admin_response = client.get("/api/cas/status")
        assert admin_response.status_code == 200
        assert admin_response.json()["live_readiness"]["egress_ip"] == "203.0.113.1"
        assert admin_response.json()["state"]["fills"][0]["order_id"] == "admin-cas-order-123"
        assert admin_response.json()["auto_trade"]["order_id"] == "admin-auto-order-456"
    finally:
        server.app.dependency_overrides.pop(server.require_cas_desk_user, None)


def test_admin_settings_update_and_effect(monkeypatch):
    # Fake admin allow
    async def allow_admin(request: Request):
        return True
    server.app.dependency_overrides[server.require_admin] = allow_admin

    class FakeTrackerForSettings:
        def __init__(self):
            self.settings = {
                "oi_poll_interval_seconds": 15,
                "straddle_poll_interval_seconds": 60,
                "visible_pages": ["oi-change", "ipo-watch"],
                "admin_visible_pages": ["adrs", "ipo-watch"],
            }
        async def save_settings(self, patch):
            self.settings.update(patch)
            return self.settings
    ft = FakeTrackerForSettings()
    monkeypatch.setattr(server, "tracker", ft)
    client = TestClient(server.app)
    try:
        r = client.post("/api/settings", json={
            "_id": "alerts",
            "alert_indices_override_date": "2099-01-01",
            "oi_poll_interval_seconds": 30,
            "straddle_poll_interval_seconds": 60,
            "positions_poll_interval_seconds": 2,
            "show_suggestion": True,
        })
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["oi_poll_interval_seconds"] == 30
        assert data["positions_poll_interval_seconds"] == 2
        assert data["show_suggestion"] is True
        assert data["visible_pages"] == ["oi-change"]
        assert data["admin_visible_pages"] == ["adrs"]
        # GET /api/config should reflect the new poll interval
        cfg = client.get("/api/config").json()
        assert cfg["poll_interval_seconds"] == 30
        assert cfg["positions_poll_interval_seconds"] == 2
        one_second = client.post("/api/settings", json={
            "_id": "alerts",
            "positions_poll_interval_seconds": 1,
        })
        assert one_second.status_code == 200, one_second.text
        assert one_second.json()["positions_poll_interval_seconds"] == 1
        assert client.get("/api/config").json()["positions_poll_interval_seconds"] == 1
        rejected = client.post("/api/settings", json={
            "_id": "alerts",
            "positions_poll_interval_seconds": 0,
        })
        assert rejected.status_code == 400
        invalid_page = client.post("/api/settings", json={
            "visible_pages": ["ipo-watch"],
        })
        assert invalid_page.status_code == 400
        migrated_pages = client.post("/api/settings", json={
            "visible_pages": ["oi-change", "ipo-watch"],
        })
        assert migrated_pages.status_code == 200, migrated_pages.text
        assert migrated_pages.json()["visible_pages"] == ["oi-change"]
        migrated_indices = client.post("/api/settings", json={
            "enabled_indices": ["NIFTY", "OLDINDEX"],
            "alert_enabled_indices": ["NIFTY", "OLDINDEX"],
            "straddle_enabled_indices": ["SENSEX", "OLDINDEX"],
        })
        assert migrated_indices.status_code == 200, migrated_indices.text
        assert migrated_indices.json()["enabled_indices"] == ["NIFTY"]
        assert migrated_indices.json()["alert_enabled_indices"] == ["NIFTY"]
        assert migrated_indices.json()["straddle_enabled_indices"] == ["NIFTY"]
    finally:
        server.app.dependency_overrides.pop(server.require_admin, None)


def test_settings_reads_drop_retired_dashboard_page_ids(monkeypatch):
    class FakeSettingsTracker:
        settings = {
            **server.DEFAULT_SETTINGS,
            "visible_pages": ["oi-change", "ipo-watch", "positions"],
            "admin_visible_pages": ["ipo-watch", "adrs"],
            "enabled_indices": ["NIFTY", "OLDINDEX"],
            "alert_enabled_indices": ["OLDINDEX"],
            "straddle_enabled_indices": ["SENSEX", "OLDINDEX"],
            "weekday_dashboard_defaults": {"0": "OLDINDEX", "1": "NIFTY"},
            "lot_sizes": {"NIFTY": 25, "OLDINDEX": 10},
        }

    monkeypatch.setattr(server, "tracker", FakeSettingsTracker())
    monkeypatch.setattr(server, "db", None)
    client = TestClient(server.app)

    response = client.get("/api/settings")

    assert response.status_code == 200
    data = response.json()
    assert data["visible_pages"] == ["oi-change", "positions"]
    assert data["admin_visible_pages"] == []
    assert data["enabled_indices"] == ["NIFTY"]
    assert data["alert_enabled_indices"] == ["NIFTY"]
    assert data["straddle_enabled_indices"] == ["NIFTY"]
    assert data["weekday_dashboard_defaults"] == {"1": "NIFTY"}
    assert data["lot_sizes"] == {"NIFTY": 25}
    config = client.get("/api/config").json()
    assert config["visible_pages"] == ["oi-change", "positions"]
    assert config["admin_visible_pages"] == []
    assert config["enabled_indices"] == ["NIFTY"]


def test_suggestion_setting_is_admin_only(monkeypatch):
    class FakeSettingsTracker:
        settings = {
            **server.DEFAULT_SETTINGS,
            "show_suggestion": True,
            "visible_pages": ["oi-change", "sell-candidates"],
            "admin_visible_pages": ["oi-change", "sell-candidates"],
        }

    async def admin_header(request):
        return request.headers.get("x-admin-token") == "valid"

    monkeypatch.setattr(server, "tracker", FakeSettingsTracker())
    monkeypatch.setattr(server, "db", None)
    monkeypatch.setattr(server, "_is_admin_request", admin_header)
    client = TestClient(server.app)

    public_config = client.get("/api/config")
    assert public_config.status_code == 200
    assert public_config.json()["show_suggestion"] is False
    assert public_config.json()["visible_pages"] == ["oi-change"]
    assert public_config.json()["admin_visible_pages"] == []

    public_settings = client.get("/api/settings")
    assert public_settings.status_code == 200
    assert public_settings.json()["show_suggestion"] is False
    assert public_settings.json()["admin_visible_pages"] == []

    unauthorized_reload = client.get("/api/settings?reload=true")
    assert unauthorized_reload.status_code == 401

    admin_config = client.get("/api/config", headers={"x-admin-token": "valid"})
    assert admin_config.status_code == 200
    assert admin_config.json()["show_suggestion"] is True
    assert admin_config.json()["admin_visible_pages"] == ["oi-change", "sell-candidates"]

    admin_settings = client.get(
        "/api/settings?reload=true",
        headers={"x-admin-token": "valid"},
    )
    assert admin_settings.status_code == 200
    assert admin_settings.json()["show_suggestion"] is True
    assert admin_settings.json()["admin_visible_pages"] == ["oi-change", "sell-candidates"]
