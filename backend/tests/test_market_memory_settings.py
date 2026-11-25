import asyncio
from types import SimpleNamespace

import pytest
import server
from oi_tracker import OITracker
from starlette.requests import Request


def make_request():
    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    return Request({
        "type": "http",
        "method": "GET",
        "path": "/api/config",
        "headers": [],
        "query_string": b"",
        "server": ("testserver", 80),
        "scheme": "http",
        "client": ("127.0.0.1", 1234),
    }, receive)


class SettingsTracker:
    def __init__(self):
        self.saved = None

    async def save_settings(self, patch):
        self.saved = patch
        return patch


def make_tracker(settings, collection):
    tracker = OITracker.__new__(OITracker)
    tracker.settings = settings
    tracker.db = SimpleNamespace(settings=collection)
    tracker._settings_save_lock = asyncio.Lock()
    return tracker


def test_market_memory_setting_defaults_on_in_config(monkeypatch):
    monkeypatch.setattr(server, "_live_settings", lambda: {})
    monkeypatch.setattr(server, "tracker", None)

    config = asyncio.run(server.get_config(make_request()))

    assert config["show_market_memory"] is True


def test_atm_distance_guides_default_on_with_half_percent_interval(monkeypatch):
    monkeypatch.setattr(server, "_live_settings", lambda: {})
    monkeypatch.setattr(server, "tracker", None)

    config = asyncio.run(server.get_config(make_request()))

    assert config["atm_distance_guides_enabled"] is True
    assert config["atm_distance_guide_interval_pct"] == 0.5


def test_atm_distance_guides_settings_validate_and_persist(monkeypatch):
    tracker = SettingsTracker()
    monkeypatch.setattr(server, "tracker", tracker)

    asyncio.run(server.update_settings(
        server.SettingsIn(
            atm_distance_guides_enabled=False,
            atm_distance_guide_interval_pct=1.25,
        ),
        _admin=True,
    ))

    assert tracker.saved == {
        "atm_distance_guides_enabled": False,
        "atm_distance_guide_interval_pct": 1.25,
    }

    with pytest.raises(server.HTTPException) as error:
        asyncio.run(server.update_settings(
            server.SettingsIn(atm_distance_guide_interval_pct=0.3),
            _admin=True,
        ))
    assert error.value.status_code == 400


def test_market_memory_setting_can_be_disabled_through_admin_settings(monkeypatch):
    tracker = SettingsTracker()
    monkeypatch.setattr(server, "tracker", tracker)
    payload = server.SettingsIn(show_market_memory=False)

    result = asyncio.run(server.update_settings(payload, _admin=True))

    assert tracker.saved == {"show_market_memory": False}
    assert result["show_market_memory"] is False


def test_market_memory_setting_is_persisted_by_tracker():
    class SettingsCollection:
        def __init__(self):
            self.update = None

        async def update_one(self, query, update, upsert):
            self.update = (query, update, upsert)

    collection = SettingsCollection()
    tracker = make_tracker({}, collection)

    asyncio.run(tracker.save_settings({"show_market_memory": False}))

    assert tracker.settings["show_market_memory"] is False
    assert collection.update == (
        {"_id": "alerts"},
        {"$set": {"show_market_memory": False}},
        True,
    )


def test_atm_distance_guides_are_persisted_by_tracker():
    class SettingsCollection:
        def __init__(self):
            self.update = None

        async def update_one(self, query, update, upsert):
            self.update = (query, update, upsert)

    collection = SettingsCollection()
    tracker = make_tracker({}, collection)
    patch = {
        "atm_distance_guides_enabled": False,
        "atm_distance_guide_interval_pct": 1.25,
    }

    asyncio.run(tracker.save_settings(patch))

    assert tracker.settings == patch
    assert collection.update == (
        {"_id": "alerts"},
        {"$set": patch},
        True,
    )


def test_trade_cycle_saving_setting_defaults_on_and_can_be_disabled(monkeypatch):
    assert server.DEFAULT_SETTINGS["trade_cycle_saving_enabled"] is True

    tracker = SettingsTracker()
    monkeypatch.setattr(server, "tracker", tracker)
    result = asyncio.run(server.update_settings(
        server.SettingsIn(trade_cycle_saving_enabled=False),
        _admin=True,
    ))

    assert tracker.saved == {"trade_cycle_saving_enabled": False}
    assert result["trade_cycle_saving_enabled"] is False


def test_tracker_persists_trade_cycle_saving_preference():
    class SettingsCollection:
        def __init__(self):
            self.update = None

        async def update_one(self, query, update, upsert):
            self.update = (query, update, upsert)

    collection = SettingsCollection()
    tracker = make_tracker({"trade_cycle_saving_enabled": True}, collection)

    asyncio.run(tracker.save_settings({"trade_cycle_saving_enabled": False}))

    assert tracker.settings["trade_cycle_saving_enabled"] is False
    assert collection.update == (
        {"_id": "alerts"},
        {"$set": {"trade_cycle_saving_enabled": False}},
        True,
    )

def test_site_walkthrough_setting_is_persisted_by_tracker():
    class SettingsCollection:
        def __init__(self):
            self.update = None

        async def update_one(self, query, update, upsert):
            self.update = (query, update, upsert)

    collection = SettingsCollection()
    tracker = make_tracker({"sitewalkthrough_enabled": True}, collection)

    asyncio.run(tracker.save_settings({"sitewalkthrough_enabled": False}))

    assert tracker.settings["sitewalkthrough_enabled"] is False
    assert collection.update == (
        {"_id": "alerts"},
        {"$set": {"sitewalkthrough_enabled": False}},
        True,
    )

    asyncio.run(tracker.save_settings({"sitewalkthrough_enabled": True}))

    assert tracker.settings["sitewalkthrough_enabled"] is True
    assert collection.update == (
        {"_id": "alerts"},
        {"$set": {"sitewalkthrough_enabled": True}},
        True,
    )


def test_admin_settings_persist_every_currently_exposed_control(monkeypatch):
    class SettingsCollection:
        def __init__(self):
            self.update = None

        async def update_one(self, query, update, upsert):
            self.update = (query, update, upsert)

    collection = SettingsCollection()
    tracker = make_tracker(
        {
            "weekday_dashboard_defaults": {},
            "lot_sizes": {},
            "show_suggestion": True,
        },
        collection,
    )
    monkeypatch.setattr(server, "tracker", tracker)

    result = asyncio.run(server.update_settings(
        server.SettingsIn(
            weekday_dashboard_defaults={"0": "NIFTY", "1": "SENSEX"},
            lot_sizes={"NIFTY": 50},
            show_suggestion=False,
        ),
        _admin=True,
    ))

    expected = {
        "weekday_dashboard_defaults": {"0": "NIFTY", "1": "SENSEX"},
        "lot_sizes": {"NIFTY": 50},
        "show_suggestion": False,
    }
    assert {key: result[key] for key in expected} == expected
    assert {key: tracker.settings[key] for key in expected} == expected
    assert collection.update[1]["$set"] == expected


def test_failed_settings_write_does_not_change_live_settings():
    class FailingSettingsCollection:
        async def update_one(self, *_args, **_kwargs):
            raise RuntimeError("database unavailable")

    tracker = make_tracker(
        {"show_suggestion": True},
        FailingSettingsCollection(),
    )

    with pytest.raises(RuntimeError, match="database unavailable"):
        asyncio.run(tracker.save_settings({"show_suggestion": False}))

    assert tracker.settings["show_suggestion"] is True
