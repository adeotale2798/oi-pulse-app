import asyncio

from external_api_registry import (
    _configured_desk_llm_rows,
    _source_rows,
    _telemetry,
    build_registry,
    classify_external_url,
)


def test_classifies_only_known_external_providers():
    assert classify_external_url("https://api.twelvedata.com/quote?symbol=INFY")["endpoint"] == "/quote"
    classified = classify_external_url("https://api.kite.trade/quote")
    assert classified["provider"] == "Broker API"
    assert classified["host"] == "Broker API"
    assert classify_external_url("https://striklenz.com/api/oi/NIFTY") is None
    assert classify_external_url("https://www.nseindia.in/api/holiday-master?type=trading")["provider_id"] == "nse-india"


def test_nse_holiday_download_is_in_external_api_monitoring():
    holiday_rows = [row for row in _source_rows() if row["module"] == "NSE Holidays"]
    assert {row["endpoint"] for row in holiday_rows} >= {
        "/resources/exchange-communication-holidays",
        "/api/holiday-year-list",
        "/api/holiday-master",
    }


def test_registry_is_source_derived_and_contains_live_integrations():
    registry = asyncio.run(build_registry(None))
    providers = {row["name"]: row for row in registry["providers"]}
    broker_api = next(row for row in registry["providers"] if row["id"] == "kite-connect")
    assert broker_api["name"] == "Broker API"
    assert "Twelve Data" in providers
    assert any(endpoint["endpoint"] == "/quote" for endpoint in broker_api["endpoints"])
    assert registry["summary"]["endpoints"] >= 1
    assert registry["summary"]["providers"] > 0
    assert registry["summary"]["active"] == 0


def test_registry_includes_runtime_server_and_broker_api_routes():
    registry = asyncio.run(build_registry(None))
    providers = {row["id"]: row for row in registry["providers"]}

    google = {
        (row["method"], row["endpoint"])
        for row in providers["google-oauth"]["endpoints"]
    }
    assert google == {("POST", "/token"), ("GET", "/v1/userinfo")}

    razorpay = {
        (row["method"], row["endpoint"])
        for row in providers["razorpay"]["endpoints"]
    }
    assert razorpay == {
        ("GET", "/v1/plans/{plan_id}"),
        ("POST", "/v1/subscriptions"),
        ("POST", "/v1/subscriptions/{subscription_id}/cancel"),
    }

    telegram = {
        (row["method"], row["endpoint"])
        for row in providers["telegram"]["endpoints"]
    }
    assert telegram == {("POST", "/bot{token}/sendMessage")}

    kite = {
        (row["method"], row["endpoint"])
        for row in providers["kite-connect"]["endpoints"]
    }
    assert ("GET", "/orders") in kite
    assert ("GET", "/orders/{order_id}") in kite
    assert ("DELETE", "/orders/{variety}/{order_id}") in kite
    assert ("POST", "/orders/{variety}") in kite
    assert ("WS", "wss://ws.kite.trade") in kite

    openai = {
        (row["method"], row["endpoint"])
        for row in providers["openai"]["endpoints"]
    }
    assert ("POST", "/v1/chat/completions") in openai
    assert all(endpoint != "/v1" for _, endpoint in openai)


def test_telegram_registry_redacts_bot_token_from_route():
    classified = classify_external_url(
        "https://api.telegram.org/bot123456:private-token/sendMessage?chat_id=secret"
    )
    assert classified["endpoint"] == "/bot{token}/sendMessage"
    assert "private-token" not in classified["endpoint"]


def test_custom_desk_ai_provider_uses_chat_endpoint_without_exposing_credentials(monkeypatch):
    import desk_llm

    async def providers(_db):
        return [{
            "id": "custom-ai",
            "name": "Private Provider",
            "base_url": "https://api.private-ai.example/v1",
            "model": "private-model",
            "has_key": True,
            "selected": True,
        }]

    monkeypatch.setattr(desk_llm, "list_providers", providers)
    monkeypatch.setattr(
        desk_llm,
        "env_llm",
        lambda: {
            "api_key": "must-not-appear",
            "base_url": "https://api.openai.com/v1",
            "model": "gpt-4o-mini",
            "provider_id": "env",
        },
    )
    rows = asyncio.run(_configured_desk_llm_rows(None))

    custom = next(row for row in rows if row["provider"] == "Private Provider")
    assert custom["method"] == "POST"
    assert custom["endpoint"] == "/v1/chat/completions"
    assert "must-not-appear" not in repr(rows)


def test_endpoint_telemetry_is_separated_by_http_method():
    class Cursor:
        def __init__(self, rows):
            self.rows = rows

        def sort(self, *_args, **_kwargs):
            return self

        async def to_list(self, length):
            return self.rows[:length]

    class Telemetry:
        def aggregate(self, _pipeline):
            return Cursor([
                {
                    "_id": {"provider_id": "sample", "endpoint": "/same", "method": "GET"},
                    "requests_today": 1,
                    "errors_today": 0,
                    "latency_total": 50,
                },
                {
                    "_id": {"provider_id": "sample", "endpoint": "/same", "method": "POST"},
                    "requests_today": 3,
                    "errors_today": 3,
                    "latency_total": 600,
                },
            ])

        def find(self, *_args, **_kwargs):
            return Cursor([])

    class Database:
        external_api_telemetry = Telemetry()

    rows = [
        {"provider_id": "sample", "endpoint": "/same", "method": "GET"},
        {"provider_id": "sample", "endpoint": "/same", "method": "POST"},
    ]
    result = asyncio.run(_telemetry(Database(), rows))

    assert result[("sample", "/same", "GET")]["requests_today"] == 1
    assert result[("sample", "/same", "GET")]["status"] == "healthy"
    assert result[("sample", "/same", "POST")]["requests_today"] == 3
    assert result[("sample", "/same", "POST")]["status"] == "failed"


def test_registry_active_count_includes_only_providers_with_requests_today(monkeypatch):
    import external_api_registry

    async def configured_rows(_db):
        return []

    async def telemetry(_db, rows):
        result = {}
        target = next(row for row in rows if row["provider_id"] == "twelve-data")
        result[(target["provider_id"], target["endpoint"], target["method"])] = {
            "requests_today": 2,
            "errors_today": 0,
            "avg_latency_ms": 12,
            "status": "healthy",
            "last_request": None,
            "last_success": None,
            "last_error": None,
            "recent_requests": [],
        }
        return result

    monkeypatch.setattr(external_api_registry, "_configured_market_intel_rows", configured_rows)
    monkeypatch.setattr(external_api_registry, "_telemetry", telemetry)
    registry = asyncio.run(external_api_registry.build_registry(object()))
    assert registry["summary"]["active"] == 1


def test_global_markets_is_discovered_by_the_api_configuration_inventory():
    rows = list(_source_rows())
    assert any(row["module"] == "Global Markets" and row["provider_id"] == "twelve-data" for row in rows)
