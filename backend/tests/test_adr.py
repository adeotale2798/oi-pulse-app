import asyncio
from datetime import datetime, timezone

import pytest
from fastapi import Request
from fastapi.testclient import TestClient
from pydantic import ValidationError

import adr
import server
from adr import (
    DEFAULT_LARGE_MOVE,
    SEED_ADRS,
    et_date_iso,
    is_banking_sector,
    is_de_equity_session,
    is_indian_adr_listing,
    is_listing_session_open,
    is_nyse_holiday,
    is_us_equity_session,
    large_move,
    listing_flag,
    listing_country_code,
    meaningful_new_move,
    normalize_quote,
    now_et,
    public_prefs,
    quote_credit_wait_s,
    quote_spec,
    row_view,
    should_poll_now,
    universe_doc,
    validate_universe_row,
)
from adr_api import (
    PrefsIn,
    UniverseIn,
    _remove_private_adr_source_metadata,
)


INFY_QUOTE = {
    "symbol": "INFY",
    "name": "Infosys Limited",
    "exchange": "NYSE",
    "mic_code": "XNYS",
    "currency": "USD",
    "datetime": "2026-09-16 15:59:00",
    "timestamp": 1758052740,
    "open": "11.30",
    "high": "11.22",
    "low": "11.01",
    "close": "11.08",
    "volume": "11500000",
    "previous_close": "11.32",
    "change": "-0.24",
    "percent_change": "-2.12",
    "average_volume": "9800000",
    "rolling_1d_change": "-2.12",
    "rolling_7d_change": "-1.40",
    "is_market_open": False,
    "fifty_two_week": {
        "low": "9.50",
        "high": "23.10",
        "low_change": "1.58",
        "high_change": "-12.02",
        "low_change_percent": "16.63",
        "high_change_percent": "-52.03",
        "range": "9.50 - 23.10",
    },
}


def test_public_adr_payload_removes_provider_metadata_recursively():
    payload = {
        "prefs": {
            "provider": "twelve_data",
            "api_key_configured": True,
            "enabled": True,
        },
        "items": [{
            "provider": "twelve_data",
            "provider_symbol": "INFY.N",
            "observation": {
                "provider": "twelve_data",
                "provider_extra": {"vendor": "Twelve Data"},
                "last_price": 11.08,
            },
        }],
    }

    sanitized = _remove_private_adr_source_metadata(payload)

    assert sanitized == {
        "prefs": {"enabled": True},
        "items": [{"observation": {"last_price": 11.08}}],
    }


def test_adr_routes_hide_provider_details_from_members_but_keep_admin_diagnostics(monkeypatch):
    role = {"value": "guest"}
    snapshot = {
        "prefs": {"provider": "twelve_data", "api_key_configured": True, "enabled": True},
        "items": [{
            "id": "adr-infy",
            "provider": "twelve_data",
            "provider_symbol": "INFY.N",
            "observation": {"provider": "twelve_data", "last_price": 11.08},
        }],
    }

    async def allow_role(_request: Request):
        return role["value"]

    async def no_op(_db):
        return None

    async def snapshot_for_test(_db):
        return snapshot

    async def history_for_test(_db, _adr_id, _range):
        return [{"provider": "twelve_data", "last_price": 11.08}]

    monkeypatch.setattr(server, "db", object())
    monkeypatch.setattr(adr, "seed_universe", no_op)
    monkeypatch.setattr(adr, "desk_snapshot", snapshot_for_test)
    monkeypatch.setattr(adr, "history", history_for_test)
    server.app.dependency_overrides[server.require_desk_user] = allow_role
    client = TestClient(server.app)
    try:
        member_snapshot = client.get("/api/adrs")
        assert member_snapshot.status_code == 200
        assert "twelve_data" not in member_snapshot.text
        assert "INFY.N" not in member_snapshot.text
        assert "api_key_configured" not in member_snapshot.text

        member_history = client.get("/api/adrs/history/adr-infy")
        assert member_history.status_code == 200
        assert "twelve_data" not in member_history.text

        role["value"] = "admin"
        admin_snapshot = client.get("/api/adrs")
        assert admin_snapshot.status_code == 200
        assert admin_snapshot.json()["prefs"]["provider"] == "twelve_data"
        assert admin_snapshot.json()["items"][0]["provider_symbol"] == "INFY.N"
    finally:
        server.app.dependency_overrides.pop(server.require_desk_user, None)


def test_normalize_infy_quote():
    q = normalize_quote(INFY_QUOTE)
    assert q["symbol"] == "INFY"
    assert q["last_price"] == 11.08
    assert q["change"] == -0.24
    assert q["change_percent"] == -2.12
    assert q["volume"] == 11500000
    assert q["week52_low"] == 9.50
    assert q["currency"] == "USD"
    assert "percent_change" not in q


def test_public_prefs_never_leaks_key():
    pub = public_prefs({"api_key_enc": "gAAAA_secretblob", "api_key": "td_live_key_should_never_leak", "poll_interval_seconds": 300})
    blob = str(pub)
    assert "api_key" not in pub
    assert "api_key_enc" not in pub
    assert "td_live_key_should_never_leak" not in blob
    assert "secretblob" not in blob
    assert pub["poll_interval_seconds"] == 300


def test_indian_adr_filter_excludes_generic_listings():
    assert is_indian_adr_listing({"symbol": "INFY", "exchange": "NYSE", "type": "American Depositary Receipt", "name": "Infosys Limited ADR"})
    assert is_indian_adr_listing({"symbol": "HDB", "exchange": "NYSE", "name": "HDFC Bank"})
    assert is_indian_adr_listing({"symbol": "RIL", "exchange": "XETRA", "name": "Reliance Industries Ltd", "country": "Germany"})
    assert not is_indian_adr_listing({"symbol": "SAP", "exchange": "XETRA", "name": "SAP SE", "country": "Germany"})
    assert not is_indian_adr_listing({"symbol": "AAPL", "exchange": "NASDAQ", "type": "Common Stock", "country": "United States", "name": "Apple Inc"})


def test_seed_covers_required_names():
    ticks = {r["adr_symbol"] for r in SEED_ADRS}
    assert {"INFY", "HDB", "IBN", "WIT", "RDY", "SIFY", "WNS"} <= ticks


def test_large_move_and_dedupe():
    assert large_move({"change_percent": -6.2}, DEFAULT_LARGE_MOVE)
    assert not large_move({"change_percent": -4.9}, 5)
    assert meaningful_new_move(None, -5.1, 5)
    assert not meaningful_new_move(-5.1, -5.3, 5)
    assert meaningful_new_move(-5.1, -7.2, 5)
    assert is_banking_sector("BANKING")
    assert not is_banking_sector("IT")


def test_invalid_adr_move_thresholds_never_match_quotes():
    unchanged = {"change_percent": 0}
    assert not large_move(unchanged, -0.1)
    assert not large_move(unchanged, 0)
    assert not large_move(unchanged, float("nan"))


@pytest.mark.parametrize("value", [0, -0.1, float("nan"), float("inf")])
def test_adr_admin_thresholds_require_finite_positive_values(value):
    with pytest.raises(ValidationError):
        PrefsIn(large_move_threshold_percent=value)
    with pytest.raises(ValidationError):
        PrefsIn(banking_move_threshold_percent=value)
    with pytest.raises(ValidationError):
        UniverseIn(large_move_threshold_percent=value)


def test_adr_admin_thresholds_accept_positive_values():
    prefs = PrefsIn(large_move_threshold_percent=0.1, banking_move_threshold_percent=5)
    row = UniverseIn(large_move_threshold_percent=2.5)
    assert prefs.large_move_threshold_percent == 0.1
    assert row.large_move_threshold_percent == 2.5


def test_us_session_dst_holidays_and_close():
    # 09:30 EDT = 13:30 UTC (2026-07-10 Friday)
    assert is_us_equity_session(datetime(2026, 7, 10, 13, 30, tzinfo=timezone.utc))
    # 09:30 EST = 14:30 UTC (2026-01-09 Friday)
    assert is_us_equity_session(datetime(2026, 1, 9, 14, 30, tzinfo=timezone.utc))
    # 16:00 EDT = 20:00 UTC — closed
    assert is_us_equity_session(datetime(2026, 7, 10, 19, 59, tzinfo=timezone.utc))
    assert not is_us_equity_session(datetime(2026, 7, 10, 20, 0, tzinfo=timezone.utc))
    assert is_nyse_holiday("2026-04-03")
    assert not is_us_equity_session(datetime(2026, 4, 3, 15, 0, tzinfo=timezone.utc))
    assert now_et(datetime(2026, 7, 10, 13, 30, tzinfo=timezone.utc)).hour == 9
    assert listing_country_code("XETRA") == "DE"
    assert listing_flag("NYSE") == "🇺🇸"
    assert listing_flag("XETRA") == "🇩🇪"
    assert is_de_equity_session(datetime(2026, 7, 10, 11, 0, tzinfo=timezone.utc))
    assert is_listing_session_open("XETRA", datetime(2026, 7, 10, 11, 0, tzinfo=timezone.utc))
    assert not is_listing_session_open("NYSE", datetime(2026, 7, 10, 11, 0, tzinfo=timezone.utc))


def test_should_poll_us_open_interval_and_close():
    prefs = {"poll_interval_seconds": 600, "indian_open_refresh": True, "enabled": True}
    open_dt = datetime(2026, 7, 10, 13, 30, tzinfo=timezone.utc)
    go, reason = should_poll_now({}, prefs, open_dt)
    assert go and reason == "us_open"
    state = {"last_us_open_day": et_date_iso(open_dt), "last_ok_at": open_dt.isoformat()}
    go, reason = should_poll_now(state, prefs, open_dt)
    assert not go
    later = datetime(2026, 7, 10, 14, 1, tzinfo=timezone.utc)
    go, reason = should_poll_now(state, prefs, later)
    assert go and reason == "interval"
    closed = datetime(2026, 7, 10, 20, 5, tzinfo=timezone.utc)
    go, reason = should_poll_now({**state, "last_ok_at": later.isoformat(), "last_us_open_day": et_date_iso(open_dt)}, prefs, closed)
    assert not go and reason == "us_closed"
    de_hours = datetime(2026, 7, 10, 11, 0, tzinfo=timezone.utc)
    go, reason = should_poll_now({"last_us_open_day": "x"}, prefs, de_hours)
    assert not go and reason == "us_closed"
    go, reason = should_poll_now(
        {"last_us_open_day": "x", "last_attempt_at": de_hours.isoformat(), "rate_limit_backoff_s": 90},
        prefs,
        de_hours,
    )
    assert not go and reason == "wait"
    go, reason = should_poll_now(
        {"last_us_open_day": "x", "last_attempt_at": de_hours.isoformat()},
        prefs,
        de_hours,
    )
    assert not go and reason == "us_closed"


def test_twelve_data_credit_gap():
    assert quote_credit_wait_s(0, 100) == 0
    assert quote_credit_wait_s(100.0, 100.0) == 8.5
    assert quote_credit_wait_s(100.0, 108.0) == 0.5


def test_twelve_data_daily_budget_is_shared_and_persistent(monkeypatch):
    class CreditCollection:
        def __init__(self):
            self.document = None

        async def find_one_and_update(self, query, update, **_kwargs):
            if self.document is None:
                self.document = {"_id": query["_id"], **update["$setOnInsert"]}
            self.document["credits"] = self.document.get("credits", 0) + update["$inc"]["credits"]
            return dict(self.document)

        async def update_one(self, _query, update):
            self.document["credits"] += update["$inc"]["credits"]

    class Database:
        def __init__(self):
            self.credits = CreditCollection()

        def __getitem__(self, _name):
            return self.credits

    monkeypatch.setattr(adr, "TD_CREDITS_PER_DAY", 2)
    db = Database()

    assert asyncio.run(adr._reserve_daily_td_credit(db)) is True
    assert asyncio.run(adr._reserve_daily_td_credit(db)) is True
    assert asyncio.run(adr._reserve_daily_td_credit(db)) is False
    assert db.credits.document["credits"] == 2


def test_quote_fetch_stops_when_daily_budget_is_exhausted(monkeypatch):
    async def no_credit(_db):
        return False

    async def unexpected_request(*_args, **_kwargs):
        raise AssertionError("provider request must not run after budget exhaustion")

    monkeypatch.setattr(adr, "_consume_td_credit", no_credit)
    monkeypatch.setattr(adr, "_http_get", unexpected_request)

    quotes, error = asyncio.run(adr.fetch_quotes("configured-key", ["INFY"], db=object()))

    assert quotes == {}
    assert error == "daily_budget_exhausted"


def test_no_ist_open_refresh_before_us_session():
    prefs = {"poll_interval_seconds": 600, "indian_open_refresh": True}
    # 2026-08-14 Friday 09:15 IST = 03:45 UTC; no ADR request is allowed yet.
    ist_open = datetime(2026, 8, 14, 3, 45, tzinfo=timezone.utc)
    go, reason = should_poll_now({"last_us_open_day": "x"}, prefs, ist_open)
    assert not go and reason == "us_closed"


def test_quote_spec_tata_wns():
    desk, td, exch = quote_spec({"adr_symbol": "TTM", "provider_symbol": "TTM", "exchange": "NYSE"})
    assert desk == "TTM" and td == "TATAY" and exch == "OTC"
    desk, td, exch = quote_spec(universe_doc(SEED_ADRS[-1] if SEED_ADRS[-1]["adr_symbol"] == "TTM" else next(r for r in SEED_ADRS if r["adr_symbol"] == "TTM")))
    assert td == "TATAY"
    wns = quote_spec(next(r for r in SEED_ADRS if r["adr_symbol"] == "WNS"))
    assert wns[1] == "WNS" and wns[0] == "WNS"
    assert validate_universe_row({"company_name": "X"}) == "Indian symbol required"
    assert validate_universe_row(universe_doc(SEED_ADRS[0])) == ""
    assert validate_universe_row({**SEED_ADRS[0], "adr_ratio": "nope"}) == "ADR ratio must look like 1:1"


def test_row_view_closed_when_venue_closed(monkeypatch):
    import adr as adr_mod
    monkeypatch.setattr(adr_mod, "is_listing_session_open", lambda exch, dt=None: False)
    view = adr_mod.row_view(
        {"id": "infy", "adr_symbol": "INFY", "exchange": "NYSE", "company_name": "Infosys"},
        {"is_market_open": True, "last_price": 11.0, "poll_status": "ok", "fetched_at": "2026-09-18T12:00:00+00:00"},
        us_open=False,
    )
    assert view["listing_open"] is False
    assert view["is_market_open"] is False
    assert view["stale"] is True
