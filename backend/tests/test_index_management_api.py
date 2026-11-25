import asyncio
from types import SimpleNamespace

import index_registry
import server


class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, key, direction):
        self.rows.sort(key=lambda row: row.get(key), reverse=direction < 0)
        return self

    def __aiter__(self):
        self._rows = iter(self.rows)
        return self

    async def __anext__(self):
        try:
            return next(self._rows)
        except StopIteration:
            raise StopAsyncIteration


class _Registry:
    def __init__(self, rows):
        self.rows = rows

    async def find_one(self, query):
        return next((row for row in self.rows if row.get("_id") == query.get("_id")), None)

    def find(self, _query):
        return _Cursor(list(self.rows))


class _Metadata:
    async def find_one(self, _query):
        return None


def test_admin_index_list_uses_live_enabled_indices_not_registry_flags(monkeypatch):
    async def no_bootstrap(_db, _settings):
        return None

    monkeypatch.setattr(index_registry, "bootstrap_registry", no_bootstrap)
    monkeypatch.setattr(server, "db", SimpleNamespace(
        index_registry=_Registry([
            {"_id": "NIFTY", "name": "NIFTY", "enabled": False},
            {"_id": "BANKNIFTY", "name": "BANKNIFTY", "enabled": True},
        ]),
        kite_underlyings_meta=_Metadata(),
    ))
    monkeypatch.setattr(server, "tracker", SimpleNamespace(
        settings={"enabled_indices": ["NIFTY"]},
    ))

    response = asyncio.run(server.admin_list_indices(_admin=True))

    rows = {row["id"]: row for row in response["indices"]}
    assert response["enabled"] == ["NIFTY"]
    assert rows["NIFTY"]["enabled"] is True
    assert rows["BANKNIFTY"]["enabled"] is False


def test_admin_index_inspect_uses_the_same_active_setting_as_the_list(monkeypatch):
    async def no_instruments():
        return []

    monkeypatch.setattr(server, "_kite_instrument_rows", no_instruments)
    monkeypatch.setattr(index_registry, "inspect_underlying", lambda _rows, name: {
        "id": name,
        "can_enable_oi": True,
    })
    monkeypatch.setattr(server, "db", SimpleNamespace(
        index_registry=_Registry([
            {"_id": "BANKNIFTY", "enabled": True},
        ]),
    ))
    monkeypatch.setattr(server, "tracker", SimpleNamespace(
        settings={"enabled_indices": ["NIFTY"]},
    ))

    response = asyncio.run(server.admin_inspect_index(name="BANKNIFTY", _admin=True))

    assert response["enabled"] is False
    assert response["can_enable_oi"] is True


def test_admin_index_inspect_keeps_registry_fallback_without_tracker(monkeypatch):
    async def no_instruments():
        return []

    monkeypatch.setattr(server, "_kite_instrument_rows", no_instruments)
    monkeypatch.setattr(index_registry, "inspect_underlying", lambda _rows, name: {
        "id": name,
        "can_enable_oi": True,
    })
    monkeypatch.setattr(server, "db", SimpleNamespace(
        index_registry=_Registry([
            {"_id": "BANKNIFTY", "enabled": True},
        ]),
    ))
    monkeypatch.setattr(server, "tracker", None)

    response = asyncio.run(server.admin_inspect_index(name="BANKNIFTY", _admin=True))

    assert response["enabled"] is True
