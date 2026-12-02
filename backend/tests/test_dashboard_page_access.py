import asyncio
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import server


PAGE_ROUTES = [
    ("/api/market-intel", "market-intel", "market_intel"),
    ("/api/global-markets/overview", "adrs", "global_markets"),
    ("/api/adrs", "adrs", "global_markets"),
    ("/api/alerts", "alerts", "alerts"),
]


def _install_guest_auth(monkeypatch, visible_pages):
    async def no_admin(_request):
        return None

    async def no_member(_request):
        return None

    async def guest_from_request(request):
        if request.headers.get("x-guest-token") == "approved-guest":
            return {"_id": "approved-guest"}
        return None

    monkeypatch.setattr(server, "_admin_from_request", no_admin)
    monkeypatch.setattr(server, "_member_session_from_request", no_member)
    monkeypatch.setattr(server, "_guest_from_request", guest_from_request)
    monkeypatch.setattr(
        server,
        "_live_settings",
        lambda: {
            "visible_pages": visible_pages,
            "admin_visible_pages": ["oi-change"],
        },
    )


@pytest.mark.parametrize(("path", "_page_id", "_feature"), PAGE_ROUTES)
def test_guest_api_routes_are_denied_when_the_page_is_hidden(
    monkeypatch,
    path,
    _page_id,
    _feature,
):
    _install_guest_auth(monkeypatch, ["oi-change"])
    client = TestClient(server.app)

    response = client.get(path, headers={"X-Guest-Token": "approved-guest"})

    assert response.status_code == 403
    assert response.json() == {"detail": "This dashboard page is not available"}


@pytest.mark.parametrize(("path", "page_id", "feature"), PAGE_ROUTES)
def test_page_gate_preserves_member_entitlement_checks(
    monkeypatch,
    path,
    page_id,
    feature,
):
    checked_features = []

    async def check_member_feature(_request, checked_feature):
        checked_features.append(checked_feature)

    monkeypatch.setattr(server, "_member_context", check_member_feature)
    monkeypatch.setattr(server, "_live_settings", lambda: {"visible_pages": []})
    request = SimpleNamespace(url=SimpleNamespace(path=path))

    asyncio.run(server._enforce_market_data_access(request, "member"))

    assert checked_features == [feature]


@pytest.mark.parametrize(("path", "page_id", "_feature"), PAGE_ROUTES)
def test_guest_page_access_is_preserved_when_enabled(
    monkeypatch,
    path,
    page_id,
    _feature,
):
    monkeypatch.setattr(
        server,
        "_live_settings",
        lambda: {"visible_pages": [page_id]},
    )
    request = SimpleNamespace(url=SimpleNamespace(path=path))

    asyncio.run(server._enforce_market_data_access(request, "guest"))


def test_straddle_websocket_requires_an_authenticated_session(monkeypatch):
    _install_guest_auth(monkeypatch, ["straddle"])
    client = TestClient(server.app)

    with client.websocket_connect(
        "/api/ws/straddle/NIFTY?guest_token=approved-guest"
    ) as websocket:
        with pytest.raises(WebSocketDisconnect) as disconnected:
            websocket.receive_json()

    assert disconnected.value.code == 4401


def test_straddle_websocket_requires_the_public_page_to_be_enabled(monkeypatch):
    _install_guest_auth(monkeypatch, ["oi-change"])
    client = TestClient(server.app)

    with client.websocket_connect(
        "/api/ws/straddle/NIFTY",
        subprotocols=["straddle-auth", "guest.approved-guest"],
    ) as websocket:
        with pytest.raises(WebSocketDisconnect) as disconnected:
            websocket.receive_json()

    assert disconnected.value.code == 4403


def test_straddle_websocket_accepts_auth_via_subprotocol_without_url_token(monkeypatch):
    _install_guest_auth(monkeypatch, ["straddle"])
    monkeypatch.setattr("market_hours.is_market_open", lambda _now: False)

    async def disconnect_after_status(_seconds):
        raise WebSocketDisconnect(code=1000)

    monkeypatch.setattr(server.asyncio, "sleep", disconnect_after_status)
    client = TestClient(server.app)

    with client.websocket_connect(
        "/api/ws/straddle/NIFTY",
        subprotocols=["straddle-auth", "guest.approved-guest"],
    ) as websocket:
        assert websocket.accepted_subprotocol == "straddle-auth"
        assert websocket.receive_json() == {"status": "market_closed"}


def test_straddle_websocket_streams_for_an_authenticated_guest_with_page_access(
    monkeypatch,
):
    _install_guest_auth(monkeypatch, ["straddle"])
    monkeypatch.setattr(
        "market_hours.is_market_open",
        lambda _now: False,
    )

    async def disconnect_after_status(_seconds):
        raise WebSocketDisconnect(code=1000)

    monkeypatch.setattr(server.asyncio, "sleep", disconnect_after_status)
    client = TestClient(server.app)

    with client.websocket_connect(
        "/api/ws/straddle/NIFTY",
        subprotocols=["straddle-auth", "guest.approved-guest"],
    ) as websocket:
        assert websocket.receive_json() == {"status": "market_closed"}
