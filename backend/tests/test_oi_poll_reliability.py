import asyncio
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import oi_tracker as oi_tracker_module
from oi_tracker import OITracker


ROOT = Path(__file__).resolve().parents[2]
SERVER = (ROOT / "backend" / "server.py").read_text(encoding="utf-8")


class SnapshotCollection:
    def __init__(self):
        self.docs = []
        self.fail_writes = 0

    async def update_one(self, query, update, upsert=False):
        if self.fail_writes:
            self.fail_writes -= 1
            raise ConnectionError("Mongo unavailable")
        doc = {**query, **update["$set"]}
        self.docs.append(doc)

    async def delete_many(self, _query):
        return SimpleNamespace(deleted_count=0)


def _tracker(monkeypatch, service):
    collection = SnapshotCollection()
    tracker = OITracker(
        SimpleNamespace(
            oi_snapshots=collection,
            system_meta=SimpleNamespace(update_one=lambda *_args, **_kwargs: None),
        )
    )
    tracker.mode = "kite"
    tracker.kite_service = service
    tracker._get_service = lambda: service
    tracker.schedule_instruments_fresh = lambda: None
    tracker._schedule_snapshot_followups = lambda *_args: None
    tracker._schedule_snapshot_prune = lambda: None
    tracker._schedule_poll_heartbeat = lambda: None
    tracker.settings["enabled_indices"] = ["NIFTY"]
    monkeypatch.setattr(oi_tracker_module, "FORCE_ALWAYS_POLL", True)
    return tracker, collection


def test_mongo_failure_keeps_snapshot_pending_and_does_not_claim_freshness(monkeypatch):
    timestamps = iter([
        "2026-12-03T03:00:00+00:00",
        "2026-12-03T03:00:15+00:00",
    ])

    class Service:
        _loaded = True

        def get_snapshot(self, index_name, _expiry):
            return {
                "index": index_name,
                "timestamp": next(timestamps),
                "strikes": [],
            }

    tracker, collection = _tracker(monkeypatch, Service())
    collection.fail_writes = 1

    async def run():
        await tracker._poll_once()
        assert tracker.last_snapshot == {}
        assert tracker._last_successful_poll_at is None
        assert "NIFTY" in tracker._pending_snapshot_writes
        assert tracker.metrics["successful_snapshots"] == 0

        await tracker._poll_once()

    asyncio.run(run())

    assert [doc["timestamp"] for doc in collection.docs] == [
        "2026-12-03T03:00:00+00:00",
        "2026-12-03T03:00:15+00:00",
    ]
    assert tracker._pending_snapshot_writes == {}
    assert tracker.last_snapshot["NIFTY"]["timestamp"] == collection.docs[-1]["timestamp"]
    assert tracker._last_successful_poll_at == datetime(
        2026, 12, 3, 3, 0, 15, tzinfo=timezone.utc
    )
    assert tracker.metrics["snapshot_persistence_retries"] == 1


def test_timed_out_kite_call_is_reused_instead_of_started_again(monkeypatch):
    started = threading.Event()
    finished = threading.Event()
    release = threading.Event()

    class Service:
        calls = 0

        def get_snapshot(self, index_name, _expiry):
            self.calls += 1
            started.set()
            release.wait(timeout=2)
            finished.set()
            return {"index": index_name, "timestamp": datetime.now(timezone.utc).isoformat()}

    service = Service()
    tracker = OITracker(SimpleNamespace())
    monkeypatch.setattr(oi_tracker_module, "OI_SNAPSHOT_FETCH_TIMEOUT_SECONDS", 0.02)

    async def run():
        try:
            first, first_error = await tracker._fetch_snapshot_single_flight(
                service, "NIFTY", None
            )
            assert first is None
            assert isinstance(first_error, asyncio.TimeoutError)
            assert await asyncio.to_thread(started.wait, 1)

            second, second_error = await tracker._fetch_snapshot_single_flight(
                service, "NIFTY", None
            )
            assert second is None
            assert isinstance(second_error, asyncio.TimeoutError)
            assert service.calls == 1
        finally:
            release.set()

        assert await asyncio.to_thread(finished.wait, 1)
        snapshot, error = await tracker._fetch_snapshot_single_flight(
            service, "NIFTY", None
        )
        assert error is None
        assert snapshot["index"] == "NIFTY"
        assert service.calls == 1

    asyncio.run(run())


def test_fresh_pull_discards_pre_reset_fetch_before_committing_new_snapshot(monkeypatch):
    started = threading.Event()
    release = threading.Event()

    class Service:
        _loaded = True

        def __init__(self):
            self.calls = 0

        def get_snapshot(self, index_name, _expiry):
            self.calls += 1
            call_number = self.calls
            if call_number == 1:
                started.set()
                release.wait(timeout=2)
            return {
                "index": index_name,
                "timestamp": (
                    datetime.now(timezone.utc) - timedelta(seconds=30)
                ).isoformat(),
                "strikes": [],
                "call_number": call_number,
            }

    service = Service()
    tracker, collection = _tracker(monkeypatch, service)
    monkeypatch.setattr(oi_tracker_module, "OI_SNAPSHOT_FETCH_TIMEOUT_SECONDS", 0.02)

    async def run():
        try:
            snapshot, error = await tracker._fetch_snapshot_single_flight(
                service, "NIFTY", None
            )
            assert snapshot is None
            assert isinstance(error, asyncio.TimeoutError)
            assert await asyncio.to_thread(started.wait, 1)

            _deleted, pulled, errors = await tracker.fresh_pull_snapshots(["NIFTY"])
            assert pulled == []
            assert errors and errors[0][0] == "NIFTY"
            assert tracker.last_snapshot == {}
            assert collection.docs == []
            assert service.calls == 1
        finally:
            release.set()

        old_task = tracker._snapshot_fetch_tasks["NIFTY"][3]
        await asyncio.wait_for(old_task, timeout=1)
        await tracker._poll_once()

    asyncio.run(run())

    assert service.calls == 2
    assert [doc["call_number"] for doc in collection.docs] == [2]
    assert tracker.last_snapshot["NIFTY"]["call_number"] == 2


def test_poll_lock_coalesces_triggers_without_overlapping_kite_calls(monkeypatch):
    started = threading.Event()
    release = threading.Event()
    lock = threading.Lock()

    class Service:
        _loaded = True

        def __init__(self):
            self.calls = 0
            self.active = 0
            self.max_active = 0

        def get_snapshot(self, index_name, _expiry):
            with lock:
                self.calls += 1
                self.active += 1
                self.max_active = max(self.max_active, self.active)
                call_number = self.calls
            started.set()
            release.wait(timeout=2)
            with lock:
                self.active -= 1
            return {
                "index": index_name,
                "timestamp": f"2026-12-03T03:00:{call_number:02d}+00:00",
                "strikes": [],
            }

    service = Service()
    tracker, _collection = _tracker(monkeypatch, service)

    async def run():
        first_cycle = asyncio.create_task(tracker._poll_once())
        assert await asyncio.to_thread(started.wait, 1)
        await tracker._poll_once()
        release.set()
        await first_cycle

    asyncio.run(run())

    assert service.calls == 2
    assert service.max_active == 1
    assert tracker.metrics["poll_cycle_skips"] == 1


def test_slow_secondary_followups_do_not_block_snapshot_poll(monkeypatch):
    started = threading.Event()
    release = asyncio.Event()

    class Service:
        _loaded = True

        def get_snapshot(self, index_name, _expiry):
            return {
                "index": index_name,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "strikes": [],
            }

    tracker, collection = _tracker(monkeypatch, Service())

    async def slow_followup(_index_name, _snapshot):
        started.set()
        await release.wait()

    tracker._process_snapshot_followups = slow_followup

    async def run():
        await tracker._poll_once()
        assert collection.docs
        assert await asyncio.to_thread(started.wait, 1)
        release.set()
        await asyncio.gather(*tracker._snapshot_followup_tasks.values())

    asyncio.run(run())


def test_oi_read_routes_do_not_trigger_publisher_kite_refresh():
    def function_source(name):
        start = SERVER.index(f"async def {name}")
        end = SERVER.find("\n@api_router.", start + 1)
        return SERVER[start:end if end >= 0 else None]

    assert "request_background_refresh" not in function_source("get_oi_change")
    assert "request_background_refresh" not in function_source("get_login_preview_oi")
    assert "get_snapshot(" not in function_source("get_oi_change")
    fresh_pull = function_source("admin_refresh_day")
    assert "fresh_pull_snapshots" in fresh_pull
    assert "get_snapshot(" not in fresh_pull
