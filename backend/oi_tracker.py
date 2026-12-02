"""
Background OI tracker - polls Kite every N seconds, stores snapshots in Mongo,
and evaluates alert rules for OI reversal spikes.

Browser-independent: on working market days with live Kite credentials the poller
keeps writing OI Change / Open Interest / straddle samples to the DB whether or
not any client has the app open.

Polls ONLY during NSE market hours (regular 09:15–15:40 IST, or Muhurat /
special-session hours on Diwali Laxmi Pujan) when FORCE_ALWAYS_POLL=false.
Kite Connect has no exchange-open API; a fresh quote last_trade_time also
starts polling if the tape is printing on a listed holiday.
Retains 24 h of snapshots so any timeframe from 5 min – 4 h has data available.
"""
import asyncio
import base64
import hashlib
import json
import logging
import os
from collections import Counter
from datetime import datetime, timezone, timedelta
from typing import Any, Awaitable, Dict, List, Optional, Tuple

from oi_service import INDEX_CONFIG, KiteService
from universe import DESK_IDS
from poll_intervals import (
    clamp_straddle_poll_seconds,
    clamp_oi_poll_seconds,
    apply_poll_fields_from_doc,
)
# Import MockService only in development when explicitly enabled so production
# deployments never accidentally import demo generators.
try:
    if os.environ.get("ENABLE_DEV_MOCK", "false").lower() == "true":
        from dev.mock_service import MockService
    else:
        MockService = None
except Exception:
    MockService = None
from market_hours import (
    market_status, now_ist, configure_hours,
    default_alert_indices_for_today, is_holiday, is_trading_day,
    session_window_utc, IST,
    is_special_session_day, is_full_holiday, mark_quote_session_live,
    index_in_session,
    any_index_in_session,
    is_market_open,
)
import notifier

OI_SNAPSHOT_FETCH_TIMEOUT_SECONDS = 15.0
OI_SNAPSHOT_PERSIST_TIMEOUT_SECONDS = 5.0
OI_SNAPSHOT_MAX_CONCURRENT_FETCHES = 2


class JsonLogFormatter(logging.Formatter):
    """Structured JSON logger for OI tracker events."""

    def format(self, record: logging.LogRecord) -> str:
        record_dict = {
            "timestamp": self.formatTime(record, self.datefmt),
            "level": record.levelname.lower(),
            "logger": record.name,
            "message": record.getMessage(),
            "module": record.module,
            "func": record.funcName,
            "line": record.lineno,
        }
        if record.exc_info:
            record_dict["exception"] = self.formatException(record.exc_info)

        for key, value in record.__dict__.items():
            if key in {
                "name",
                "msg",
                "args",
                "levelname",
                "levelno",
                "pathname",
                "filename",
                "module",
                "exc_info",
                "exc_text",
                "stack_info",
                "lineno",
                "funcName",
                "created",
                "msecs",
                "relativeCreated",
                "thread",
                "threadName",
                "processName",
                "process",
                "message",
                "level",
                "timestamp",
            }:
                continue
            if key.startswith("_"):
                continue
            if key not in record_dict:
                try:
                    json.dumps(value, default=str)
                    record_dict[key] = value
                except TypeError:
                    record_dict[key] = str(value)

        return json.dumps(record_dict, default=str)


logger = logging.getLogger(__name__)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonLogFormatter())
    logger.addHandler(handler)
logger.propagate = False


def _fernet():
    from cryptography.fernet import Fernet
    explicit = (os.environ.get("CREDENTIALS_FERNET_KEY") or os.environ.get("OI_VAULT_KEY") or "").strip()
    if explicit:
        try:
            return Fernet(explicit.encode() if isinstance(explicit, str) else explicit)
        except Exception:
            key = base64.urlsafe_b64encode(hashlib.sha256(explicit.encode()).digest())
            return Fernet(key)
    seed = os.environ.get("MONGO_URL", "seed") + os.environ.get("DB_NAME", "db")
    key = base64.urlsafe_b64encode(hashlib.sha256(seed.encode()).digest())
    return Fernet(key)


def _encrypt_secret(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    return _fernet().encrypt(value.encode("utf-8")).decode("utf-8")


def _decrypt_secret(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    try:
        return _fernet().decrypt(value.encode("utf-8")).decode("utf-8")
    except Exception:
        return None


POLL_INTERVAL_SECONDS = 15  # DEFAULT_SETTINGS fallback only; live value is Mongo
INDICES = list(DESK_IDS)

# Data retention: keep ≥96h so Friday's session survives the weekend and
# is still available Monday pre-open. Long weekends (Fri holiday → Tue) still
# fit. Override with SNAPSHOT_RETENTION_HOURS / STRADDLE_RETENTION_HOURS.
SNAPSHOT_RETENTION_HOURS = int(os.environ.get("SNAPSHOT_RETENTION_HOURS", "96"))
STRADDLE_RETENTION_HOURS = int(os.environ.get("STRADDLE_RETENTION_HOURS", "96"))

# When true, poll 24/7 (dev / mock). When false, poll only inside NSE hours.
FORCE_ALWAYS_POLL = os.environ.get("FORCE_ALWAYS_POLL", "false").lower() == "true"

# Sleep interval when market is closed — check every 60s if window has opened.
CLOSED_MARKET_SLEEP_SECONDS = 60

def resolve_desk_ai(settings: Optional[Dict[str, Any]] = None) -> Dict[str, bool]:
    """One Desk AI flag for the whole desk. Radar/Positions remain extra surfaces."""
    s = settings or {}
    if "desk_ai_show" in s:
        show = bool(s.get("desk_ai_show"))
        admin = show
        public = show
    else:
        admin = bool(s.get("desk_ai_admin", False))
        public = bool(s.get("desk_ai_public", False))
        show = admin or public
    ask = True if show else bool(s.get("desk_ai_ask", True))
    positions = bool(s.get("desk_ai_positions", False))
    radar = bool(s.get("desk_ai_radar", False))
    carry = bool(s.get("desk_ai_carry", False))
    return {
        "desk_ai_show": show,
        "desk_ai_ask": ask,
        "desk_ai_positions": positions,
        "desk_ai_radar": radar,
        "desk_ai_carry": carry,
        "desk_ai_admin": admin,
        "desk_ai_public": public,
    }


DEFAULT_SETTINGS = {
    "sitewalkthrough_enabled": True,
    "threshold_pct": 15.0,      # % OI change to trigger alert
    "cooldown_seconds": 120,    # per-index alert cooldown
    "compare_minutes": 3,       # compare with snapshot from N minutes ago
    "enabled_indices": list(DESK_IDS),  # pollable desk underlyings only
    "oi_poll_interval_seconds": 15,  # OI data pull interval (15/30/60 seconds)
    "straddle_poll_interval_seconds": 15,  # Dense straddle chart samples (FinanceDeft-style)
    "positions_poll_interval_seconds": 2,  # Positions desk auto-refresh (admin)
    "trade_cycle_saving_enabled": True,  # Keep admin cycle history unless explicitly disabled in the Journal
    "straddle_enabled_indices": ["NIFTY", "SENSEX"],  # Which indices to track for straddle
    "visible_pages": ["oi-change", "open-interest", "strike-table", "buildup", "positions", "alerts", "activity", "holidays", "straddle", "index-events", "market-intel", "adrs"],
    # Admin's own dashboard tabs (independent of guest visibility)
    "admin_visible_pages": [
        "oi-change", "open-interest", "strike-table", "buildup",
        "sell-candidates", "positions", "alerts", "activity", "holidays", "straddle", "index-events", "cas", "market-intel", "adrs",
    ],
    # Sidebar Strike Range steppers — off by default (ATM quick-picks cover most use)
    "show_strike_range": False,
    "show_market_memory": True,
    # Writer Defense map on Open Interest tab (admin-togglable)
    "show_writer_defense": True,
    # Suggestion posture card under the right panel (admin-togglable)
    "show_suggestion": True,
    # Desk AI — one header on/off for the whole desk. Radar stays a Positions tick.
    "desk_ai_ask": True,
    "desk_ai_positions": False,
    "desk_ai_radar": False,
    "desk_ai_carry": False,
    "desk_ai_admin": False,
    "desk_ai_public": False,
    # MCX majors (GOLD/CRUDE/…) — off until Admin turns this on, then Enable per name.
    "mcx_desk_on": False,
    "lot_sizes": {"NIFTY": 65, "SENSEX": 20, "BANKNIFTY": 30},
    "market_intel_ingest_seconds": 60,
    "market_intel_retention_days": 5,
    "market_intel_min_history_days": 2,
    "market_intel_popup_enabled": True,
    "market_intel_popup_dock_until_next": True,
    "cas_iep_enabled": True,
    "cas_iep_start_ist": "15:20",
    "cas_iep_end_ist": "15:30",
    "cas_iep_interval_seconds": 5,
    "cas_iep_force": False,
    # Gamma-wall / institution / velocity chips under OI Change chart (off by default)
    "show_chart_signals": False,
    # Shared Admin-controlled distance guides on the OI Change chart.
    "atm_distance_guides_enabled": True,
    "atm_distance_guide_interval_pct": 0.5,
    # Keep the near-ATM position ring visible after the configured F&O close.
    # The close itself remains market_close_ist; this only chooses the after-close policy.
    "position_mark_glow_after_close": True,
    # Chart S/L aura appears only when its strike is this close to the live spot.
    # Stored as a human-facing percentage (1.0 = one percent), Admin-only.
    "position_mark_glow_pct": 1.0,
    # Desktop toast transparency. Phone toasts use their own high-contrast tray.
    "alert_toast_opacity": 90,
    # Floating desk panels keep their own opacity, separately from alert toasts.
    "overnight_popup_opacity": 92,
    "market_intel_popup_opacity": 92,
    "indicative_popup_opacity": 92,
    # Index F&O / CAS: poll through 15:40 (configurable in Admin Settings)
    "market_open_ist": "09:15",
    "market_close_ist": "15:40",
    "second_session_ist": "12:00",  # BigClock 2nd-session notify (configurable)
    "expire_admin_on_market_close": False,  # stay signed in past market close (Remember me / long sessions)
    "admin_session_ttl_minutes": 480,
    # Alert focus indices — weekday defaults applied unless user overrides today
    "alert_enabled_indices": None,  # filled on load from weekday default
    "alert_indices_override_date": None,  # IST date string when user last overrode
}

_INT_SETTING_KEYS = (
    "cooldown_seconds",
    "compare_minutes",
    "oi_poll_interval_seconds",
    "straddle_poll_interval_seconds",
    "positions_poll_interval_seconds",
    "market_intel_ingest_seconds",
    "market_intel_retention_days",
    "market_intel_min_history_days",
    "admin_session_ttl_minutes",
    "cas_iep_interval_seconds", "alert_toast_opacity", "overnight_popup_opacity",
    "market_intel_popup_opacity", "indicative_popup_opacity",
)
_FLOAT_SETTING_KEYS = (
    "threshold_pct",
    "position_mark_glow_pct",
    "atm_distance_guide_interval_pct",
)


def coerce_settings_types(settings: Dict[str, Any]) -> Dict[str, Any]:
    """JSON/Mongo may store poll seconds as str or float — keep ints for the admin form."""
    if not isinstance(settings, dict):
        return settings
    for key in _INT_SETTING_KEYS:
        raw = settings.get(key)
        if raw is None or raw == "":
            continue
        try:
            settings[key] = int(raw)
        except (TypeError, ValueError):
            pass
    for key in _FLOAT_SETTING_KEYS:
        raw = settings.get(key)
        if raw is None or raw == "":
            continue
        try:
            settings[key] = float(raw)
        except (TypeError, ValueError):
            pass
    return settings


def overlay_settings_doc(settings: Dict[str, Any], doc: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if doc:
        settings.update({
            k: v for k, v in doc.items()
            if k not in ("_id", ADMIN_RECOMMENDATIONS_MIGRATION_KEY)
        })
    return coerce_settings_types(settings)


ADMIN_RECOMMENDATIONS_MIGRATION_KEY = "_admin_recommendations_restored_v21_06"


def straddle_tracking_indices(settings):
    """Straddle history follows the configured OI universe, not a second toggle."""
    enabled = settings.get("enabled_indices") if isinstance(settings, dict) else None
    return list(dict.fromkeys(enabled or INDICES))


class OITracker:
    def __init__(self, db):
        self.db = db
        self.kite_service: Optional[KiteService] = None
        # Do not enable demo/mock fallback in production. When no Kite
        # credentials are present the tracker enters OFFLINE mode and serves
        # historical DB snapshots only. This prevents synthetic/demo data being
        # shown to end users accidentally.
        self.mock_service = None
        self.mode = "offline"  # 'kite' or 'offline'
        self.running = False
        self._task: Optional[asyncio.Task] = None
        self._poll_lock = asyncio.Lock()
        self._poll_requested = False
        self._snapshots_must_start_after: Optional[datetime] = None
        self._snapshot_fetch_tasks: Dict[
            str, Tuple[Any, Optional[str], datetime, asyncio.Task]
        ] = {}
        self._pending_snapshot_writes: Dict[str, Dict[str, Any]] = {}
        self._snapshot_followup_pending: Dict[str, Dict[str, Any]] = {}
        self._snapshot_followup_tasks: Dict[str, asyncio.Task] = {}
        self._snapshot_followup_semaphore = asyncio.Semaphore(2)
        self._background_tasks = set()
        self._retention_prune_task: Optional[asyncio.Task] = None
        self._heartbeat_task: Optional[asyncio.Task] = None
        self.last_error: Optional[str] = None
        self.kite_user_id: Optional[str] = None
        self.kite_maintenance: Optional[Dict[str, Any]] = None
        # When True, admin intentionally set offline / signed out — Positions must not heal.
        self.offline_sticky: bool = False
        self.last_snapshot: Dict[str, Dict[str, Any]] = {}
        self.last_updated_at: Optional[str] = None
        self._instruments_loaded_at: Optional[datetime] = None
        self.settings: Dict[str, Any] = dict(DEFAULT_SETTINGS)
        self._settings_save_lock = asyncio.Lock()
        self.selected_expiry: Dict[str, Optional[str]] = {i: None for i in INDICES}
        # Throttle straddle history to ~1 sample per straddle_poll_interval (default 15s).
        self._last_straddle_sample_at: Dict[str, datetime] = {}
        self.last_straddle_quote: Dict[str, Dict[str, Any]] = {}
        self._last_successful_poll_at: Optional[datetime] = None
        
        self.metrics = Counter({
            "poll_cycles": 0,
            "poll_timeouts": 0,
            "snapshot_fetch_errors": 0,
            "snapshot_missing_count": 0,
            "snapshot_upsert_errors": 0,
            "retention_prune_errors": 0,
            "straddle_store_errors": 0,
            "alert_eval_errors": 0,
            "successful_snapshots": 0,
            "snapshot_persistence_retries": 0,
            "poll_cycle_skips": 0,
            "snapshot_followup_coalesced": 0,
        })
        # Track which IST trading date we already purged prior-day alerts for.
        self._alerts_purged_for: Optional[str] = None
        self._fno_preload_task: Optional[asyncio.Task] = None
        self._instruments_lock = asyncio.Lock()
        self._instruments_dump_task: Optional[asyncio.Task] = None

    def ensure_index_slots(self, ids: List[str]) -> None:
        for idx in ids:
            if not idx:
                continue
            self.selected_expiry.setdefault(idx, None)

    async def load_settings(self):
        try:
            doc = await asyncio.wait_for(
                self.db.settings.find_one({"_id": "alerts"}, maxTimeMS=2000),
                timeout=3.0,
            )
        except TypeError:
            doc = await asyncio.wait_for(
                self.db.settings.find_one({"_id": "alerts"}),
                timeout=3.0,
            )
        except Exception:
            doc = None
        doc = dict(doc or {})
        recommendations_migrated = bool(
            doc.pop(ADMIN_RECOMMENDATIONS_MIGRATION_KEY, False)
        )
        overlay_settings_doc(self.settings, doc)
        if not recommendations_migrated:
            # V21.05 removed these Admin controls; restore them once for existing
            # desks, then preserve any later visibility choice made by Admin.
            admin_pages = self.settings.get("admin_visible_pages")
            if not isinstance(admin_pages, list):
                admin_pages = list(DEFAULT_SETTINGS["admin_visible_pages"])
            else:
                admin_pages = list(dict.fromkeys(
                    page for page in admin_pages if isinstance(page, str)
                ))
            if "sell-candidates" not in admin_pages:
                admin_pages.append("sell-candidates")
            self.settings["admin_visible_pages"] = admin_pages
            self.settings["show_suggestion"] = True
            try:
                await self.db.settings.update_one(
                    {"_id": "alerts"},
                    {"$set": {
                        "admin_visible_pages": admin_pages,
                        "show_suggestion": True,
                        ADMIN_RECOMMENDATIONS_MIGRATION_KEY: True,
                    }},
                    upsert=True,
                )
                logger.info("Restored sell-side analysis to the Admin desk")
            except Exception as e:
                logger.warning("Could not persist Admin recommendation settings: %s", e)
        # Product default: do NOT kick admin at market close. Persist so UI +
        # /auth/state stay consistent after upgrades from the old True default.
        if self.settings.get("expire_admin_on_market_close") is True:
            self.settings["expire_admin_on_market_close"] = False
            try:
                await self.db.settings.update_one(
                    {"_id": "alerts"},
                    {"$set": {"expire_admin_on_market_close": False}},
                    upsert=True,
                )
                logger.info("Migrated expire_admin_on_market_close → False (admin stays signed in past close)")
            except Exception as e:
                logger.warning("Could not persist expire_admin_on_market_close=False: %s", e)
        # Apply market hours + weekday alert defaults
        self._apply_market_hours()
        self._refresh_alert_indices_for_today()
        try:
            from index_registry import bootstrap_registry

            await asyncio.wait_for(bootstrap_registry(self.db, self.settings), timeout=5.0)
            self.ensure_index_slots(list(INDEX_CONFIG.keys()))
        except Exception as e:
            logger.warning("index registry bootstrap failed: %s", e)
        self._apply_mcx_desk_flag()
        try:
            from holiday_calendar import load_uploaded_holidays
            await asyncio.wait_for(load_uploaded_holidays(self.db), timeout=3.0)
        except Exception as e:
            logger.warning("load uploaded NSE holidays failed: %s", e)

    async def reload_settings_from_db(self):
        """Re-read Admin configuration from Mongo. Hard-capped so a stuck DB cannot pin HTTP."""
        try:
            doc = await asyncio.wait_for(
                self.db.settings.find_one({"_id": "alerts"}, maxTimeMS=2000),
                timeout=2.5,
            )
        except TypeError:
            doc = await asyncio.wait_for(
                self.db.settings.find_one({"_id": "alerts"}),
                timeout=2.5,
            )
        except Exception:
            return self.settings
        overlay_settings_doc(self.settings, doc)
        self._apply_market_hours()
        self._apply_mcx_desk_flag()
        return self.settings

    async def sync_poll_intervals_from_db(self):
        """Poll seconds come from Admin configuration in Mongo, not worker memory/env."""
        try:
            doc = await asyncio.wait_for(
                self.db.settings.find_one(
                    {"_id": "alerts"},
                    {
                        "oi_poll_interval_seconds": 1,
                        "straddle_poll_interval_seconds": 1,
                        "positions_poll_interval_seconds": 1,
                    },
                    maxTimeMS=1500,
                ),
                timeout=2.0,
            )
        except TypeError:
            try:
                doc = await asyncio.wait_for(
                    self.db.settings.find_one(
                        {"_id": "alerts"},
                        {
                            "oi_poll_interval_seconds": 1,
                            "straddle_poll_interval_seconds": 1,
                            "positions_poll_interval_seconds": 1,
                        },
                    ),
                    timeout=2.0,
                )
            except Exception:
                return self.settings
        except Exception:
            return self.settings
        apply_poll_fields_from_doc(self.settings, doc)
        return self.settings

    def _apply_mcx_desk_flag(self):
        """Apply Admin MCX on/off. Does not wipe Enable ticks; poll/UI skip majors when off."""
        try:
            from universe import set_mcx_desk_available
            on = bool(self.settings.get("mcx_desk_on"))
            set_mcx_desk_available(on)
        except Exception as e:
            logger.warning("apply MCX desk flag failed: %s", e)

    async def _pause_mcx_on_desk(self):
        self._apply_mcx_desk_flag()

    def _apply_market_hours(self):
        try:
            configure_hours(
                self.settings.get("market_open_ist", "09:15"),
                self.settings.get("market_close_ist", "15:40"),
            )
            from market_hours import configure_cas_iep
            configure_cas_iep(
                self.settings.get("cas_iep_enabled", True),
                self.settings.get("cas_iep_start_ist", "15:20"),
                self.settings.get("cas_iep_end_ist", "15:30"),
                self.settings.get("cas_iep_interval_seconds", 5),
                self.settings.get("cas_iep_force", False),
            )
        except Exception as e:
            logger.warning("configure_hours failed: %s", e)

    def _refresh_alert_indices_for_today(self):
        """Reset alert focus to weekday defaults unless user overrode today.

        Day change clears yesterday's override. Persistence to Mongo is best-effort
        so GET /settings stays consistent across restarts without blocking alerts.
        """
        today = now_ist().date().isoformat()
        override_date = self.settings.get("alert_indices_override_date")
        if override_date == today and self.settings.get("alert_enabled_indices"):
            return  # keep today's explicit choice
        configured = self.settings.get("weekday_dashboard_defaults")
        defaults = default_alert_indices_for_today()
        if isinstance(configured, dict):
            key = str(now_ist().weekday())
            selected = str(configured.get(key) or "").upper()
            if selected in {"NIFTY", "SENSEX", "BANKNIFTY"}:
                defaults = [selected]
        prev = self.settings.get("alert_enabled_indices")
        prev_override = self.settings.get("alert_indices_override_date")
        self.settings["alert_enabled_indices"] = defaults
        self.settings["alert_indices_override_date"] = None
        if prev != defaults or prev_override:
            try:
                loop = asyncio.get_running_loop()
                loop.create_task(self.db.settings.update_one(
                    {"_id": "alerts"},
                    {"$set": {
                        "alert_enabled_indices": defaults,
                        "alert_indices_override_date": None,
                    }},
                    upsert=True,
                ))
            except Exception:
                pass

    async def save_settings(self, patch: Dict[str, Any]):
        allowed = {
            "sitewalkthrough_enabled",
            "threshold_pct", "cooldown_seconds", "compare_minutes", "enabled_indices",
            "oi_poll_interval_seconds", "straddle_poll_interval_seconds",
            "positions_poll_interval_seconds",
            "trade_cycle_saving_enabled",
            "straddle_enabled_indices", "visible_pages", "admin_visible_pages",
            "show_market_memory",
            "market_open_ist", "market_close_ist", "second_session_ist",
            "expire_admin_on_market_close", "admin_session_ttl_minutes",
            "alert_enabled_indices", "alert_indices_override_date",
            "show_strike_range", "show_writer_defense",
            "show_chart_signals", "atm_distance_guides_enabled",
            "atm_distance_guide_interval_pct",
            "position_mark_glow_after_close", "position_mark_glow_pct",
            "alert_toast_opacity",
            "overnight_popup_opacity", "market_intel_popup_opacity", "indicative_popup_opacity",
            "weekday_dashboard_defaults", "lot_sizes", "show_suggestion",
            "desk_ai_show", "desk_ai_ask", "desk_ai_positions", "desk_ai_radar",
            "desk_ai_carry",
            "desk_ai_admin", "desk_ai_public",
            "mcx_desk_on",
            "market_intel_ingest_seconds", "market_intel_retention_days",
            "market_intel_min_history_days", "market_intel_popup_enabled",
            "market_intel_popup_dock_until_next",
            "cas_iep_enabled", "cas_iep_start_ist", "cas_iep_end_ist",
            "cas_iep_interval_seconds", "cas_iep_force",
        }
        clean = {k: v for k, v in patch.items() if k in allowed}
        coerce_settings_types(clean)
        if "enabled_indices" in clean:
            clean["straddle_enabled_indices"] = list(clean["enabled_indices"])
        if "desk_ai_show" in clean:
            show = bool(clean["desk_ai_show"])
            clean["desk_ai_admin"] = show
            clean["desk_ai_public"] = show
        # Explicit alert-index change → mark as today's override
        if "alert_enabled_indices" in clean:
            clean["alert_indices_override_date"] = now_ist().date().isoformat()
        async with self._settings_save_lock:
            prev_enabled = list(self.settings.get("enabled_indices") or [])
            # Callers read this object immediately, so failed DB writes must not appear saved.
            await self.db.settings.update_one(
                {"_id": "alerts"}, {"$set": clean}, upsert=True
            )
            self.settings.update(clean)
            coerce_settings_types(self.settings)
            if (
                "market_open_ist" in clean
                or "market_close_ist" in clean
                or "cas_iep_enabled" in clean
                or "cas_iep_start_ist" in clean
                or "cas_iep_end_ist" in clean
                or "cas_iep_interval_seconds" in clean
                or "cas_iep_force" in clean
            ):
                self._apply_market_hours()
            if "mcx_desk_on" in clean:
                self._apply_mcx_desk_flag()
            next_enabled = list(self.settings.get("enabled_indices") or [])
        if "enabled_indices" in clean and next_enabled != prev_enabled:
            try:
                await self.seed_default_expiries()
            except Exception as e:
                logger.warning("seed_default_expiries after settings save failed: %s", e)
        return self.settings

    def list_expiries(self, index_name: str):
        svc = self._get_service()
        try:
            dates = list(svc.list_expiries(index_name) if svc else [])
        except Exception as e:
            logger.error(f"list_expiries failed: {e}")
            dates = []
        snap = (self.last_snapshot or {}).get(index_name) or {}
        extra = []
        for item in (snap.get("expiries") or []):
            s = str(item or "")[:10]
            if s:
                extra.append(s)
        if snap.get("expiry"):
            extra.append(str(snap.get("expiry"))[:10])
        merged = sorted({d for d in (list(dates) + extra) if d})
        return merged

    def set_expiry(self, index_name: str, expiry: Optional[str]):
        self.selected_expiry[index_name] = expiry

    async def persist_snapshot(self, snapshot: Dict[str, Any], *, index_name: Optional[str] = None):
        """Persist one OI snapshot idempotently per (index, timestamp, expiry)."""
        doc = dict(snapshot or {})
        if index_name:
            doc.setdefault("index", index_name)
        doc["timestamp"] = doc.get("timestamp") or datetime.now(timezone.utc).isoformat()
        # Never rewrite created_at on re-upsert — keep first-seen time for retention/debug.
        created_at = datetime.now(timezone.utc).isoformat()
        set_doc = {k: v for k, v in doc.items() if k != "created_at"}
        try:
            await asyncio.wait_for(
                self.db.oi_snapshots.update_one(
                    {
                        "index": doc.get("index"),
                        "timestamp": doc.get("timestamp"),
                        "expiry": doc.get("expiry"),
                    },
                    {"$set": set_doc, "$setOnInsert": {"created_at": created_at}},
                    upsert=True,
                ),
                timeout=OI_SNAPSHOT_PERSIST_TIMEOUT_SECONDS,
            )
        except Exception as e:
            self.metrics["snapshot_upsert_errors"] += 1
            logger.warning(
                "[persist_snapshot] failed to upsert snapshot for %s: %s",
                index_name or doc.get("index"),
                e,
                exc_info=True,
                extra={"metrics": dict(self.metrics)},
            )
            raise

    def snapshot_age_seconds(self, snap: Optional[Dict[str, Any]]) -> Optional[float]:
        if not snap or not snap.get("timestamp"):
            return None
        try:
            ts = datetime.fromisoformat(snap["timestamp"])
            if ts.tzinfo is None:
                ts = ts.replace(tzinfo=timezone.utc)
            return (datetime.now(timezone.utc) - ts).total_seconds()
        except Exception:
            return None

    def poll_interval_seconds(self) -> int:
        return clamp_oi_poll_seconds(self.settings)

    def straddle_poll_interval_seconds(self) -> int:
        return clamp_straddle_poll_seconds(self.settings)

    def effective_oi_poll_seconds(self) -> int:
        """Admin may save 15s; until the Kite dump is in memory, floor at 30s.

        A 15s cadence plus extra enabled names floods Kite and the GIL (pandas
        dump) so /health and AuthGate stop answering.
        """
        raw = self.poll_interval_seconds()
        loaded = bool(self.kite_service and getattr(self.kite_service, "_loaded", False))
        if not loaded:
            return max(30, raw)
        return raw

    def stale_after_seconds(self) -> int:
        """Age before UI marks STALE while market is open.

        Must exceed one full poll cadence with headroom so a 60s interval does
        not false-STALE between successful ticks (old hard-coded 45s did).
        """
        return max(90, self.poll_interval_seconds() * 3)

    def mcx_on_desk(self) -> bool:
        from universe import MCX_DESK_AVAILABLE
        if not MCX_DESK_AVAILABLE:
            return False
        enabled = self.settings.get("enabled_indices") or []
        for i in enabled:
            cfg = INDEX_CONFIG.get(i) or {}
            if (cfg.get("quote_kind") or "") == "mcx_fut":
                return True
            if str(cfg.get("segment") or "").upper().startswith("MCX"):
                return True
        return False

    def oi_session_open(self) -> bool:
        if FORCE_ALWAYS_POLL:
            return True
        enabled = self.settings.get("enabled_indices") or []
        return any_index_in_session(enabled, configs=INDEX_CONFIG)

    async def load_credentials(self):
        """Load saved kite credentials from DB and initialize KiteService if present.

        Bootstrap fallback: if the DB has no Kite credentials but KITE_API_KEY /
        KITE_ACCESS_TOKEN env vars are present, seed the DB (encrypted) from
        those and initialize the KiteService. This lets a fresh deploy come
        online in LIVE mode without requiring the user to open the credentials
        modal on every boot.
        """
        doc = await self.db.credentials.find_one({"_id": "kite"})
        api_key = _decrypt_secret(doc.get("api_key_enc")) if doc else None
        access_token = _decrypt_secret(doc.get("access_token_enc")) if doc else None
        if not api_key and doc and doc.get("api_key"):
            api_key = doc.get("api_key")
        if not access_token and doc and doc.get("access_token"):
            access_token = doc.get("access_token")
        # Env-var bootstrap: only used when DB has NOTHING stored yet, so that
        # subsequent in-app updates from the credentials modal take precedence.
        if not (api_key and access_token):
            env_key = (os.environ.get("KITE_API_KEY") or "").strip()
            env_tok = (os.environ.get("KITE_ACCESS_TOKEN") or "").strip()
            if env_key and env_tok:
                api_key = api_key or env_key
                access_token = access_token or env_tok
                try:
                    await self.db.credentials.update_one(
                        {"_id": "kite"},
                        {"$set": {
                            "api_key_enc": _encrypt_secret(api_key),
                            "access_token_enc": _encrypt_secret(access_token),
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                            "source": "env_bootstrap",
                        }},
                        upsert=True,
                    )
                    logger.info("Seeded Kite credentials from KITE_API_KEY / KITE_ACCESS_TOKEN env vars.")
                except Exception as e:
                    logger.warning(f"env-var Kite credentials seed failed: {e}")
        if doc and (doc.get("api_key") or doc.get("access_token")) and not (doc.get("api_key_enc") and doc.get("access_token_enc")):
            try:
                await self.db.credentials.update_one(
                    {"_id": "kite"},
                    {
                        "$set": {
                            "api_key_enc": _encrypt_secret(api_key),
                            "access_token_enc": _encrypt_secret(access_token),
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                        },
                        "$unset": {"api_key": "", "access_token": ""},
                    },
                    upsert=True,
                )
                logger.warning("Migrated legacy plaintext Kite credentials to encrypted storage.")
            except Exception as e:
                logger.warning(f"Failed to migrate plaintext Kite credentials: {e}")
        if doc and doc.get("kite_user_id"):
            self.kite_user_id = str(doc.get("kite_user_id"))
        if api_key and access_token:
            try:
                self.kite_service = KiteService(api_key, access_token)
                self.mode = "kite"
                self.last_error = None
                self.offline_sticky = False
                logger.info("KiteService initialized from stored credentials.")
                # Refresh profile identity when missing (admin UI shows user id).
                if not self.kite_user_id:
                    try:
                        profile = await asyncio.wait_for(
                            asyncio.to_thread(self.kite_service.kite.profile),
                            timeout=8,
                        )
                        uid = profile.get("user_id") if isinstance(profile, dict) else None
                        if uid:
                            self.kite_user_id = str(uid)
                            await self.db.credentials.update_one(
                                {"_id": "kite"},
                                {"$set": {"kite_user_id": self.kite_user_id}},
                                upsert=True,
                            )
                    except Exception as e:
                        logger.warning("kite profile bootstrap failed: %s", e)
                return True
            except Exception as e:
                self.last_error = f"Kite init failed: {e}"
                self.kite_service = None
                self.mode = "offline"
                logger.error(self.last_error)
                return False
        # No credentials configured: go to OFFLINE mode. Do not enable a demo
        # synthetic mode in production.
        self.mode = "offline"
        return False

    async def set_credentials(self, api_key: str, access_token: str):
        # Surface the actual Kite error to the user for easier debugging.
        try:
            svc = KiteService(api_key, access_token)
        except Exception as e:
            raise RuntimeError(f"Kite SDK init failed: {type(e).__name__}: {e}")
        try:
            profile = svc.kite.profile()
            logger.info(f"Kite profile loaded for user: {profile.get('user_id')}")
        except Exception as e:
            # Common causes: expired access_token (daily), wrong api_key, wrong secret used to compute token
            hint = ""
            msg = str(e).lower()
            if "token" in msg or "api_key" in msg or "signature" in msg:
                hint = " (Tip: access_token expires every trading day around 6 AM IST — regenerate via the Kite login flow.)"
            raise RuntimeError(f"{type(e).__name__}: {e}{hint}")
        uid = None
        if isinstance(profile, dict) and profile.get("user_id"):
            uid = str(profile.get("user_id"))
        await self.db.credentials.update_one(
            {"_id": "kite"},
            {"$set": {
                "api_key_enc": _encrypt_secret(api_key),
                "access_token_enc": _encrypt_secret(access_token),
                "updated_at": datetime.now(timezone.utc).isoformat(),
                **({"kite_user_id": uid} if uid else {}),
            }, "$unset": {"api_key": "", "access_token": ""}},
            upsert=True,
        )
        self.kite_service = svc
        self.mode = "kite"
        self.last_error = None
        self.kite_user_id = uid or self.kite_user_id
        self.kite_maintenance = None
        self.offline_sticky = False
        # Do not dump F&O here — Index management search/sync loads it on demand.
        try:
            await self.start()
        except Exception as e:
            logger.warning("tracker.start after set_credentials failed: %s", e)
        self.schedule_live_refresh()

    def schedule_live_refresh(self) -> None:
        """Fetch a fresh live snapshot promptly after credentials become valid."""
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        current = getattr(self, "_live_refresh_task", None)
        if current is not None and not current.done():
            return

        async def _refresh():
            try:
                if self.mode == "kite" and self.kite_service and self.oi_session_open():
                    if not getattr(self.kite_service, "_loaded", False):
                        await self.ensure_instruments_fresh()
                    await self._poll_once()
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.warning("immediate live refresh failed: %s", e)

        self._live_refresh_task = loop.create_task(_refresh())

    async def set_mode(self, mode: str):
        # Supported modes: 'kite' (live) and 'offline' (no live polling).
        if mode not in ("kite", "offline"):
            raise ValueError("mode must be 'kite' or 'offline'")
        if mode == "kite" and self.kite_service is None:
            raise RuntimeError("No Kite credentials configured")
        self.mode = mode
        if mode == "offline":
            self.offline_sticky = True
        else:
            self.offline_sticky = False
            try:
                await self.start()
            except Exception as e:
                logger.warning("tracker.start after set_mode(kite) failed: %s", e)

    def _get_service(self):
        # Only return Kite service when in LIVE mode. Do not return a mock/demo
        # service — production must not expose synthetic data to end users.
        if self.mode == "kite" and self.kite_service:
            return self.kite_service
        return None

    async def seed_default_expiries(self, *, force_roll: bool = False):
        """Lock nearest unexpired expiry for every enabled index.

        Re-seeds when missing, when force_roll=True (morning / after instrument
        reload), when the selected expiry is past, or when it disappeared from
        the current instrument dump (for example after a holiday shift).
        """
        if self.mode != "kite" or not self.kite_service:
            return
        today = now_ist().date()
        enabled = self.settings.get("enabled_indices", INDICES)
        for idx in enabled:
            if idx not in INDEX_CONFIG:
                continue
            current = self.selected_expiry.get(idx)
            need = force_roll or not current
            current_iso = str(current or "")[:10]
            if current and not need:
                try:
                    from datetime import date as _date, datetime as _datetime
                    d = (
                        _datetime.fromisoformat(current).date()
                        if "T" in str(current)
                        else _date.fromisoformat(str(current)[:10])
                    )
                    if d < today:
                        need = True
                except Exception:
                    need = True
            try:
                dates = await asyncio.wait_for(
                    asyncio.to_thread(self.kite_service.list_expiries, idx),
                    timeout=15,
                )
                available = [str(value)[:10] for value in (dates or []) if value]
                if current and current_iso not in available:
                    need = True
                if need and available:
                    self.selected_expiry[idx] = available[0]
                    logger.info("Seeded default expiry for %s → %s", idx, available[0])
            except Exception as e:
                logger.warning("seed_default_expiries(%s) failed: %s", idx, e)

    def schedule_fno_preload(self, *, force: bool = False) -> None:
        """Background Kite dump → kite_underlyings. Safe to call after every token save."""
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        task = self._fno_preload_task
        if task is not None and not task.done():
            return
        self._fno_preload_task = loop.create_task(self._run_fno_preload(force=force))

    async def _run_fno_preload(self, *, force: bool = False) -> None:
        try:
            n = await self.preload_fno_dump(force=force)
            if n:
                logger.info("F&O underlyings cache ready (%s names)", n)
            try:
                await self.seed_default_expiries(force_roll=True)
            except Exception as e:
                logger.warning("seed after F&O preload failed: %s", e)
        except Exception as e:
            logger.warning("F&O preload failed: %s", e)

    async def persist_fno_underlyings(self) -> int:
        """Write Index-management cache from the in-memory Kite dump (no extra Kite call)."""
        if not self.kite_service:
            return 0
        from index_registry import persist_underlyings, summarize_underlyings

        rows = self.kite_service.instrument_rows() or []
        if not rows:
            return 0
        summaries = summarize_underlyings(rows, q="", limit=None)
        n = await persist_underlyings(self.db, summaries)
        logger.info("preloaded %s F&O underlyings (%s instruments)", n, len(rows))
        return n

    async def preload_fno_dump(self, *, force: bool = False) -> int:
        """Reload the Kite instrument dump when needed, then persist kite_underlyings."""
        if self.mode != "kite" or not self.kite_service:
            return 0
        loaded = getattr(self.kite_service, "instruments_df", None)
        if force or loaded is None:
            await asyncio.to_thread(self.kite_service.reload_instruments, True)
            self._instruments_loaded_at = datetime.now(timezone.utc)
        return await self.persist_fno_underlyings()

    def schedule_instruments_fresh(self) -> None:
        """Kick the daily dump without awaiting it (HTTP / poll must stay live)."""
        if self.mode != "kite" or not self.kite_service:
            return
        t = self._instruments_dump_task
        if t is not None and not t.done():
            return
        self._instruments_dump_task = asyncio.create_task(self.ensure_instruments_fresh())

    async def ensure_instruments_fresh(self) -> None:
        """Reload Kite instruments at most once per IST trading day (expiry roll)."""
        if self.mode != "kite" or not self.kite_service:
            return
        async with self._instruments_lock:
            now = datetime.now(timezone.utc)
            loaded = self._instruments_loaded_at
            ist_today = now_ist().date()
            need = loaded is None
            if loaded is not None:
                try:
                    loaded_ist = loaded.astimezone(IST).date() if loaded.tzinfo else loaded.date()
                    need = loaded_ist < ist_today
                except Exception:
                    need = True
            if not need:
                await self.seed_default_expiries(force_roll=False)
                return
            try:
                await asyncio.wait_for(
                    asyncio.to_thread(self.kite_service.reload_instruments, True),
                    timeout=40,
                )
                self._instruments_loaded_at = now
                await self.seed_default_expiries(force_roll=True)
                logger.info("Reloaded Kite instruments + rolled default expiries for %s", ist_today)
            except Exception as e:
                logger.warning("ensure_instruments_fresh failed: %s", e)

    async def start(self):
        if self.running and self._task is not None and not self._task.done():
            return
        self.running = True
        self._task = asyncio.create_task(self._loop())
        # Expiry seed hits kite.instruments() (huge) — never block API bind / k8s ready.
        asyncio.create_task(self._seed_expiries_safe())
        logger.info("OI tracker started (browser-independent DB writer)")

    async def _seed_expiries_safe(self):
        # Skip until the poller has a dump — do not kite.instruments() for Index management.
        svc = self.kite_service
        if not svc or not getattr(svc, "_loaded", False):
            return
        try:
            await asyncio.wait_for(self.seed_default_expiries(), timeout=20)
        except Exception as e:
            logger.warning("seed_default_expiries on start failed: %s", e)

    async def stop(self):
        self.running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        logger.info("OI tracker stopped")

    async def ensure_market_day_polling(self) -> None:
        """Watchdog: keep OI/straddle DB writes alive on trading days with live creds.

        Called periodically from the server lifespan task so a dead loop or a
        long gap without successful polls is healed even with zero browsers open.
        """
        if self.mode != "kite" or not self.kite_service:
            return
        await self._refresh_quote_session_flag()
        if not (self.oi_session_open()):
            return

        if not self.running or self._task is None or self._task.done():
            logger.warning(
                "OI poller not running on market day — restarting (browser-independent)."
            )
            self.running = False
            self._task = None
            await self.start()
            return

        thr = float(self.stale_after_seconds())
        age: Optional[float] = None
        if self._last_successful_poll_at is not None:
            last = self._last_successful_poll_at
            if last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
            age = (datetime.now(timezone.utc) - last.astimezone(timezone.utc)).total_seconds()
        else:
            ages = [
                a for a in (self.snapshot_age_seconds(s) for s in self.last_snapshot.values())
                if a is not None
            ]
            # No success yet this process — treat seeded/old cache as stalled so we force a warm poll.
            age = max(ages) if ages else thr + 1.0

        if age is not None and age <= thr:
            return

        logger.warning(
            "OI poller stalled (%.0fs since last success, threshold %ss) — forcing poll.",
            age if age is not None else -1,
            int(thr),
        )
        try:
            await self._poll_once()
        except Exception as e:
            logger.error("watchdog forced poll failed: %s", e)

    async def _refresh_quote_session_flag(self) -> None:
        """Kite has no holidays/session-open API — use a fresh index last_trade_time."""
        dt = now_ist()
        should_probe = is_special_session_day(dt) or is_holiday(dt) or dt.weekday() >= 5
        if not should_probe:
            mark_quote_session_live(False)
            return
        if self.mode != "kite" or not self.kite_service:
            mark_quote_session_live(False)
            return
        try:
            quotes = await asyncio.wait_for(
                asyncio.to_thread(self.kite_service.kite.quote, ["NSE:NIFTY 50", "BSE:SENSEX"]),
                timeout=8.0,
            )
        except Exception as e:
            logger.debug("quote session probe failed: %s", e)
            return
        from kite_charges import quote_session_live_now
        live = quote_session_live_now(quotes or {}, now=dt, max_age_seconds=180)
        mark_quote_session_live(live)
        if live:
            logger.debug("Kite last_trade_time is live — treating tape as open.")

    async def _loop(self):
        """
        Main polling loop.

        Behavior:
          * If FORCE_ALWAYS_POLL=true → poll every configured OI interval regardless of time.
          * Else → poll only while NSE cash/F&O is in session (regular hours or
            Muhurat; Kite last_trade_time covers unlisted specials). Outside the
            window, sleep 60s and re-check. Announce open/close to Telegram once/day.
          * Polls every configured interval (15/30/60s) after the previous cycle,
            keeping wall-clock seconds (10:27:47, then 10:28:02). Not snapped to
            :00 / :15 / :30 clock marks.
        """
        was_open = False
        while self.running:
            try:
                await self.sync_poll_intervals_from_db()
                poll_interval_seconds = self.effective_oi_poll_seconds()
                await self._refresh_quote_session_flag()
                self._schedule_background(self._maybe_eod_telegram(), "daily OI digest")
                if self.oi_session_open():
                    if not was_open:
                        logger.info("Market OPEN — starting continuous OI / straddle polling (browser-independent).")
                        self._schedule_background(notifier.alert_market_open(), "market-open notification")
                        self._schedule_background(
                            self._purge_prior_session_alerts(),
                            "prior-session alert purge",
                        )
                        was_open = True
                    cycle_started = asyncio.get_running_loop().time()
                    await self._poll_once()
                    if not self.running:
                        break
                    elapsed = asyncio.get_running_loop().time() - cycle_started
                    wait = max(0.0, float(poll_interval_seconds) - elapsed)
                    await asyncio.sleep(wait)
                else:
                    if was_open:
                        logger.info("Market CLOSED — pausing polling.")
                        self._schedule_background(notifier.alert_market_close(), "market-close notification")
                        was_open = False
                    # opportunistic pre-market check: warn if kite creds seem stale
                    await self._premarket_check()
                    await asyncio.sleep(min(poll_interval_seconds, CLOSED_MARKET_SLEEP_SECONDS))
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.exception("loop error: %s", e)
                self.last_error = str(e)
                self._schedule_background(notifier.alert_tracker_error(str(e)), "tracker-error notification")
                await asyncio.sleep(self.effective_oi_poll_seconds())

    def _schedule_background(self, awaitable: Awaitable[Any], label: str) -> None:
        async def _run():
            try:
                await awaitable
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.warning("OI tracker background task failed (%s)", label, exc_info=True)

        task = asyncio.create_task(_run())
        self._background_tasks.add(task)
        task.add_done_callback(self._background_tasks.discard)

    async def _maybe_eod_telegram(self):
        """One session wrap at 15:15 IST: OI recap + next-session calendar. Never the book."""
        try:
            dt = now_ist()
            if dt.hour != 15 or dt.minute < 15:
                return
            if dt.weekday() >= 5:
                return
            from market_hours import is_full_holiday
            if is_full_holiday(dt):
                return
            key = dt.date().isoformat()
            if getattr(self, "_eod_tg_for", None) == key:
                return
            self._eod_tg_for = key
            digest = await self.build_daily_digest()
            await notifier.send_daily_digest(digest)
        except Exception as e:
            logger.warning("eod telegram failed: %s", e)

    async def _purge_prior_session_alerts(self):
        """On a new trading day open, drop alerts from prior sessions.

        Keeps the Alerts panel focused on today's session so weekend/holiday
        leftovers are not misread as live signals.
        """
        dt = now_ist()
        if not is_trading_day(dt):
            return
        today = dt.date().isoformat()
        if self._alerts_purged_for == today:
            return
        start_utc, _ = session_window_utc(dt.date(), dt)
        cutoff = start_utc.isoformat()
        result = await asyncio.wait_for(
            self.db.alerts.delete_many({"created_at": {"$lt": cutoff}}),
            timeout=3.0,
        )
        deleted = getattr(result, "deleted_count", 0) or 0
        self._alerts_purged_for = today
        if deleted:
            logger.info(
                "Purged %s prior-session alert(s) before %s (session %s)",
                deleted,
                cutoff,
                today,
            )

    async def _premarket_check(self):
        """Between 8:45 and 9:00 IST on trading days, verify Kite is usable.
        If not, ping the user on Telegram (once per day)."""
        try:
            dt = now_ist()
            if dt.weekday() >= 5 or is_full_holiday(dt):
                return
            if not (dt.hour == 8 and dt.minute >= 45):
                return
            if self.mode != "kite" or self.kite_service is None:
                await notifier.alert_kite_token_issue(
                    "Tracker is OFFLINE — no Kite credentials configured. Live polling will not run until credentials are provided."
                )
                return
            # Cheap validation: profile() call
            try:
                await asyncio.wait_for(
                    asyncio.to_thread(self.kite_service.kite.profile),
                    timeout=8.0,
                )
            except Exception as e:
                await notifier.alert_kite_token_issue(
                    f"Kite token check failed: {type(e).__name__}: {e}"
                )
        except Exception as e:
            logger.warning(f"premarket_check error: {e}")

    @staticmethod
    def _consume_snapshot_fetch_exception(task: asyncio.Task) -> None:
        if not task.cancelled():
            task.exception()

    async def _fetch_snapshot_single_flight(
        self,
        service,
        index_name: str,
        expiry: Optional[str],
        *,
        not_before: Optional[datetime] = None,
    ) -> Tuple[Optional[Dict[str, Any]], Optional[BaseException]]:
        entry = self._snapshot_fetch_tasks.get(index_name)
        task = None
        requested_at = None

        if entry:
            old_service, old_expiry, old_started_at, old_task = entry
            same_request = old_service is service and old_expiry == expiry
            if old_task.done():
                self._snapshot_fetch_tasks.pop(index_name, None)
                if same_request and (not_before is None or old_started_at >= not_before):
                    if not old_task.cancelled():
                        try:
                            return old_task.result(), None
                        except Exception as exc:
                            return None, exc
            elif not same_request:
                return None, RuntimeError(
                    f"previous snapshot request still running for {index_name}"
                )
            elif not_before is not None and old_started_at < not_before:
                return None, RuntimeError(
                    f"snapshot request still running from before refresh for {index_name}"
                )
            else:
                task = old_task
                requested_at = old_started_at

        if task is None:
            requested_at = datetime.now(timezone.utc)
            task = asyncio.create_task(
                asyncio.to_thread(service.get_snapshot, index_name, expiry)
            )
            self._snapshot_fetch_tasks[index_name] = (
                service,
                expiry,
                requested_at,
                task,
            )
            task.add_done_callback(self._consume_snapshot_fetch_exception)

        try:
            snapshot = await asyncio.wait_for(
                asyncio.shield(task),
                timeout=OI_SNAPSHOT_FETCH_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError:
            return None, asyncio.TimeoutError()
        except Exception as exc:
            current = self._snapshot_fetch_tasks.get(index_name)
            if current and current[3] is task:
                self._snapshot_fetch_tasks.pop(index_name, None)
            return None, exc

        current = self._snapshot_fetch_tasks.get(index_name)
        if current and current[3] is task:
            self._snapshot_fetch_tasks.pop(index_name, None)
        if not_before is not None and requested_at < not_before:
            return None, RuntimeError(
                f"snapshot request started before refresh for {index_name}"
            )
        return snapshot, None

    async def _commit_live_snapshot(
        self,
        index_name: str,
        snapshot: Dict[str, Any],
        *,
        source: Optional[str] = None,
    ) -> bool:
        committed = dict(snapshot)
        committed.setdefault("index", index_name)
        committed["timestamp"] = committed.get("timestamp") or datetime.now(timezone.utc).isoformat()
        committed["mode"] = self.mode
        if source:
            committed["source"] = source

        try:
            await self.persist_snapshot(committed, index_name=index_name)
        except Exception as exc:
            self._pending_snapshot_writes[index_name] = committed
            self.last_error = f"snapshot persistence failed for {index_name}: {type(exc).__name__}"
            return False

        self._pending_snapshot_writes.pop(index_name, None)
        self.last_snapshot[index_name] = committed
        self.metrics["successful_snapshots"] += 1
        try:
            timestamp = datetime.fromisoformat(
                str(committed["timestamp"]).replace("Z", "+00:00")
            )
            if timestamp.tzinfo is None:
                timestamp = timestamp.replace(tzinfo=timezone.utc)
            if (
                self._last_successful_poll_at is None
                or timestamp > self._last_successful_poll_at
            ):
                self._last_successful_poll_at = timestamp.astimezone(timezone.utc)
        except (TypeError, ValueError):
            logger.warning("invalid OI snapshot timestamp for %s", index_name)
        self._queue_snapshot_followups(index_name, committed)
        return True

    async def _retry_pending_snapshot(self, index_name: str) -> bool:
        snapshot = self._pending_snapshot_writes.get(index_name)
        if snapshot is None:
            return True
        self.metrics["snapshot_persistence_retries"] += 1
        return await self._commit_live_snapshot(index_name, snapshot)

    def _queue_snapshot_followups(self, index_name: str, snapshot: Dict[str, Any]) -> None:
        if index_name in self._snapshot_followup_pending:
            self.metrics["snapshot_followup_coalesced"] += 1
        self._snapshot_followup_pending[index_name] = snapshot
        task = self._snapshot_followup_tasks.get(index_name)
        if task is not None and not task.done():
            return
        task = asyncio.create_task(self._drain_snapshot_followups(index_name))
        self._snapshot_followup_tasks[index_name] = task
        task.add_done_callback(
            lambda completed, idx=index_name: self._finish_snapshot_followup(idx, completed)
        )

    def _finish_snapshot_followup(self, index_name: str, task: asyncio.Task) -> None:
        if self._snapshot_followup_tasks.get(index_name) is task:
            self._snapshot_followup_tasks.pop(index_name, None)
        if index_name in self._snapshot_followup_pending:
            self._queue_snapshot_followups(
                index_name,
                self._snapshot_followup_pending.pop(index_name),
            )

    async def _drain_snapshot_followups(self, index_name: str) -> None:
        while index_name in self._snapshot_followup_pending:
            snapshot = self._snapshot_followup_pending.pop(index_name)
            async with self._snapshot_followup_semaphore:
                await self._process_snapshot_followups(index_name, snapshot)

    async def _process_snapshot_followups(
        self,
        index_name: str,
        snapshot: Dict[str, Any],
    ) -> None:
        try:
            import market_memory
            await market_memory.capture(self.db, index_name, snapshot)
        except Exception:
            logger.debug(
                "market memory capture %s failed",
                index_name,
                exc_info=True,
                extra={"metrics": dict(self.metrics)},
            )
        try:
            if index_name in straddle_tracking_indices(self.settings):
                await self._store_straddle_sample(index_name, snapshot)
        except Exception:
            logger.debug(
                "[_store_straddle_sample] %s failed",
                index_name,
                exc_info=True,
                extra={"metrics": dict(self.metrics)},
            )
        try:
            await self._evaluate_alerts(index_name, snapshot)
        except Exception:
            self.metrics["alert_eval_errors"] += 1
            logger.debug(
                "[_evaluate_alerts] %s failed",
                index_name,
                exc_info=True,
                extra={"metrics": dict(self.metrics)},
            )

    async def _write_poll_heartbeat(self) -> None:
        successful_at = self._last_successful_poll_at
        if successful_at is None:
            return
        try:
            await asyncio.wait_for(
                self.db.system_meta.update_one(
                    {"_id": "oi_poll_heartbeat"},
                    {
                        "$set": {
                            "last_successful_poll_at": successful_at.isoformat(),
                            "mode": self.mode,
                            "updated_at": datetime.now(timezone.utc).isoformat(),
                        }
                    },
                    upsert=True,
                ),
                timeout=OI_SNAPSHOT_PERSIST_TIMEOUT_SECONDS,
            )
        except Exception:
            logger.warning("could not persist OI poll heartbeat", exc_info=True)

    def _schedule_poll_heartbeat(self) -> None:
        if self._heartbeat_task is not None and not self._heartbeat_task.done():
            return
        self._heartbeat_task = asyncio.create_task(self._write_poll_heartbeat())

    async def _prune_old_snapshots(self) -> None:
        try:
            from market_hours import previous_trading_day, session_window_utc, now_ist as _now_ist
            prev_start_utc, _ = session_window_utc(previous_trading_day(_now_ist()))
            hours_cutoff = datetime.now(timezone.utc) - timedelta(hours=SNAPSHOT_RETENTION_HOURS)
            cutoff_dt = min(hours_cutoff, prev_start_utc)
            await self.db.oi_snapshots.delete_many({"created_at": {"$lt": cutoff_dt.isoformat()}})
        except Exception:
            self.metrics["retention_prune_errors"] += 1
            logger.warning(
                "[_poll_once] retention prune failed",
                exc_info=True,
                extra={"metrics": dict(self.metrics)},
            )

    def _schedule_snapshot_prune(self) -> None:
        if self._retention_prune_task is None or self._retention_prune_task.done():
            self._retention_prune_task = asyncio.create_task(self._prune_old_snapshots())

    async def _poll_enabled_indices(
        self,
        enabled: List[str],
        service,
        *,
        not_before: Optional[datetime] = None,
        source: Optional[str] = None,
    ) -> Tuple[List[str], List[Tuple[str, str]]]:
        semaphore = asyncio.Semaphore(OI_SNAPSHOT_MAX_CONCURRENT_FETCHES)

        async def _poll_index(index_name: str):
            persisted = False
            async with semaphore:
                if index_name in self._pending_snapshot_writes:
                    persisted = await self._retry_pending_snapshot(index_name)
                    if not persisted:
                        return index_name, persisted, "snapshot persistence retry failed"

                snapshot, error = await self._fetch_snapshot_single_flight(
                    service,
                    index_name,
                    self.selected_expiry.get(index_name),
                    not_before=not_before,
                )
                if isinstance(error, asyncio.TimeoutError):
                    self.metrics["poll_timeouts"] += 1
                    logger.error(
                        "[_poll_once] snapshot TIMEOUT for %s after %.0fs; retaining the in-flight request.",
                        index_name,
                        OI_SNAPSHOT_FETCH_TIMEOUT_SECONDS,
                        extra={"metrics": dict(self.metrics)},
                    )
                    return index_name, persisted, f"snapshot timeout for {index_name}"
                if error is not None:
                    self.metrics["snapshot_fetch_errors"] += 1
                    logger.error(
                        "[_poll_once] snapshot failed for %s: %s",
                        index_name,
                        f"{type(error).__name__}: {error}",
                        extra={"metrics": dict(self.metrics)},
                    )
                    return index_name, persisted, f"snapshot fetch failed for {index_name}"
                if not snapshot:
                    self.metrics["snapshot_missing_count"] += 1
                    logger.warning(
                        "[_poll_once] get_snapshot(%s) returned None — see oi_service logs above for reason.",
                        index_name,
                        extra={"metrics": dict(self.metrics)},
                    )
                    return index_name, persisted, f"snapshot missing for {index_name}"

                if isinstance(self.kite_maintenance, dict) and self.kite_maintenance.get("source") == "kite_api":
                    self.kite_maintenance = None
                committed = await self._commit_live_snapshot(
                    index_name,
                    snapshot,
                    source=source,
                )
                return index_name, persisted or committed, (
                    None if committed else f"snapshot persistence failed for {index_name}"
                )

        results = await asyncio.gather(*(_poll_index(idx) for idx in enabled))
        persisted_indices = []
        errors = []
        for index_name, persisted, error in results:
            if persisted:
                persisted_indices.append(index_name)
            if error:
                errors.append((index_name, error))

        if persisted_indices:
            self._schedule_poll_heartbeat()
        if errors:
            self.last_error = errors[-1][1]
            try:
                from kite_maintenance import notice_from_error, merge_maintenance
                if notice_from_error(self.last_error):
                    self.kite_maintenance = merge_maintenance(
                        self.kite_maintenance,
                        api_error=self.last_error,
                    )
            except Exception:
                logger.debug("could not update Kite maintenance status", exc_info=True)
        elif persisted_indices:
            self.last_error = None
        return persisted_indices, errors

    async def _poll_once(self):
        if self._poll_lock.locked():
            self.metrics["poll_cycle_skips"] += 1
            self._poll_requested = True
            logger.debug("OI poll trigger coalesced with an in-flight poll cycle")
            return
        async with self._poll_lock:
            await self._run_poll_cycle()
            if self._poll_requested:
                self._poll_requested = False
                await self._run_poll_cycle()

    async def _run_poll_cycle(self):
        """Fetch and durably commit OI before scheduling non-critical consumers."""
        self.metrics["poll_cycles"] += 1
        if self.mode != "kite" or not self.kite_service:
            logger.debug(
                "[_poll_once] tracker offline: skipping live fetch cycle",
                extra={"metrics": dict(self.metrics)},
            )
            self.last_updated_at = datetime.now(timezone.utc).isoformat()
            return

        try:
            self.schedule_instruments_fresh()
        except Exception as exc:
            logger.warning("schedule_instruments_fresh in poll: %s", exc)

        service = self._get_service()
        if not service or not getattr(service, "_loaded", False):
            logger.info("[_poll_once] instruments dump not ready — serving cached snapshots this tick")
            self.last_updated_at = datetime.now(timezone.utc).isoformat()
            return
        enabled = [
            index_name
            for index_name in self.settings.get("enabled_indices", INDICES)
            if index_name in INDEX_CONFIG
        ]
        try:
            from universe import without_paused_mcx
            enabled = without_paused_mcx(enabled, INDEX_CONFIG)
        except Exception:
            logger.debug("could not filter paused MCX indices", exc_info=True)
        if not FORCE_ALWAYS_POLL:
            enabled = [
                index_name
                for index_name in enabled
                if index_in_session(index_name, cfg=INDEX_CONFIG.get(index_name))
            ]
        if enabled:
            await self._poll_enabled_indices(
                enabled,
                service,
                not_before=self._snapshots_must_start_after,
            )
        self.last_updated_at = datetime.now(timezone.utc).isoformat()
        self._schedule_snapshot_prune()

    async def fresh_pull_snapshots(
        self,
        enabled: List[str],
    ) -> Tuple[int, List[str], List[Tuple[str, str]]]:
        """Explicit Admin reset, serialized with the sole publisher OI poller."""
        async with self._poll_lock:
            started_at = datetime.now(timezone.utc)
            deleted = await self.db.oi_snapshots.delete_many({})
            self._snapshots_must_start_after = started_at
            self.last_snapshot.clear()
            self._pending_snapshot_writes.clear()
            self._last_successful_poll_at = None
            self.last_error = None
            service = self._get_service() if self.mode == "kite" else None
            if service:
                pulled, errors = await self._poll_enabled_indices(
                    enabled,
                    service,
                    not_before=started_at,
                    source="live",
                )
            else:
                pulled, errors = [], []
            self._poll_requested = False
            self.last_updated_at = datetime.now(timezone.utc).isoformat()
            return deleted.deleted_count, pulled, errors

    async def _store_straddle_sample(self, index_name: str, snap: Dict[str, Any]):
        try:
            interval = self.straddle_poll_interval_seconds()
            now_utc = datetime.now(timezone.utc)
            last = self._last_straddle_sample_at.get(index_name)
            if last is not None and (now_utc - last).total_seconds() < max(3, interval - 2):
                return

            atm = int(snap.get("atm") or 0)
            price = float(snap.get("price") or 0.0)
            # Prefer pre-computed premium from lightweight ATM quote.
            if snap.get("premium") is not None and snap.get("ce_ltp") is not None:
                ce_p = float(snap.get("ce_ltp") or 0)
                pe_p = float(snap.get("pe_ltp") or 0)
                premium = round(float(snap.get("premium")), 2)
            else:
                strikes = snap.get("strikes", [])
                strike_obj = None
                for s in strikes:
                    if int(s.get("strike")) == atm:
                        strike_obj = s
                        break
                if not strike_obj and strikes:
                    strikes_list = sorted([int(s.get("strike")) for s in strikes if s.get("strike") is not None])
                    if strikes_list:
                        closest = min(strikes_list, key=lambda x: abs(x - atm))
                        for s in strikes:
                            if int(s.get("strike")) == closest:
                                strike_obj = s
                                atm = closest
                                break
                ce_p = float(strike_obj.get("ce_ltp", 0) if strike_obj else 0)
                pe_p = float(strike_obj.get("pe_ltp", 0) if strike_obj else 0)
                premium = round(ce_p + pe_p, 2)

            # Reject garbage quotes that blow up the chart (spikes to 1000+).
            if premium <= 0 or ce_p <= 0 or pe_p <= 0 or price <= 0:
                return
            # Sticky ATM: keep last ATM until spot moves ≥ 0.6× step to avoid
            # half-step flicker swapping CE/PE legs mid-bucket.
            try:
                from oi_service import INDEX_CONFIG
                step = float((INDEX_CONFIG.get(index_name) or {}).get("step") or 50)
            except Exception:
                step = 50.0
            prev_q = self.last_straddle_quote.get(index_name) or {}
            sample_ts = snap.get("timestamp") or now_utc.isoformat()
            if prev_q.get("ts") == sample_ts:
                # The OI fallback can be reused across several straddle ticks; store each source quote once.
                return
            prev_atm = int(prev_q.get("atm") or 0)
            if prev_atm and abs(price - prev_atm) < 0.6 * step:
                # Recompute premium at sticky ATM only when quote already matches.
                if atm != prev_atm and snap.get("ce_ltp") is not None:
                    # Quote was for a new ATM — skip until sticky zone is left.
                    return
                atm = prev_atm
            prev_prem = float(prev_q.get("premium") or 0)
            if prev_prem > 0 and premium > max(prev_prem * 3.0, prev_prem + 200):
                logger.warning(
                    "[_store_straddle_sample] skip outlier %s premium=%.2f vs prev=%.2f",
                    index_name, premium, prev_prem,
                )
                return

            trade_date = now_ist().date().isoformat()
            doc = {
                "index": index_name,
                "expiry": snap.get("expiry"),
                "trade_date": trade_date,
                "ts": sample_ts,
                "premium": premium,
                "underlying": round(price, 2),
                "atm": atm,
                "ce_ltp": round(ce_p, 2),
                "pe_ltp": round(pe_p, 2),
                "created_at": now_utc.isoformat(),
            }
            await self.db.straddle_samples.insert_one(doc)
            self._last_straddle_sample_at[index_name] = now_utc
            self.last_straddle_quote[index_name] = {
                "ts": doc["ts"],
                "premium": premium,
                "underlying": round(price, 2),
                "atm": atm,
                "ce_ltp": round(ce_p, 2),
                "pe_ltp": round(pe_p, 2),
                "expiry": snap.get("expiry"),
            }
            await self._prune_straddle_history(index_name)
        except Exception as e:
            self.metrics["straddle_store_errors"] += 1
            logger.warning(
                "[_store_straddle_sample] failed for %s: %s",
                index_name,
                e,
                exc_info=True,
                extra={"metrics": dict(self.metrics)},
            )

    async def _prune_straddle_history(self, index_name: str):
        try:
            today_ist = now_ist().date().isoformat()
            await self.db.straddle_samples.delete_many({"index": index_name, "expiry": {"$lt": today_ist}})
            cutoff = (datetime.now(timezone.utc) - timedelta(hours=STRADDLE_RETENTION_HOURS)).isoformat()
            await self.db.straddle_samples.delete_many({"index": index_name, "expiry": {"$exists": False}, "created_at": {"$lt": cutoff}})
        except Exception as e:
            logger.debug(f"[_prune_straddle_history] failed for {index_name}: {e}")

    async def _evaluate_alerts(self, index_name: str, current: Dict[str, Any]):
        """Compare current OI vs snapshot ~N minutes ago and detect reversal spikes.

        Only runs when the NSE market is currently OPEN. Prevents "market closed"
        stale-data alerts from firing during pre-open / post-close / weekend / holiday
        windows — the user was seeing bullish/bearish alerts long after 3:30 PM.
        """
        if not is_market_open():
            return
        # Weekday alert focus (NIFTY Mon/Tue/Fri, SENSEX Wed/Thu) unless overridden today.
        self._refresh_alert_indices_for_today()
        alert_idxs = self.settings.get("alert_enabled_indices") or []
        if isinstance(alert_idxs, str):
            alert_idxs = [alert_idxs]
        elif not isinstance(alert_idxs, (list, tuple)):
            alert_idxs = []
        alert_idxs = [str(x) for x in alert_idxs if x]
        # Never silently alert nobody — fall back to weekday defaults if empty.
        if not alert_idxs:
            alert_idxs = list(default_alert_indices_for_today() or [])
            self.settings["alert_enabled_indices"] = alert_idxs
        # Admin alert focus is authoritative: non-selected indices never alert,
        # even while their OI data continues to poll/load.
        if index_name not in alert_idxs:
            return
        cutoff_min = int(self.settings.get("compare_minutes", 3))
        threshold_pct = float(self.settings.get("threshold_pct", 15.0))
        cooldown = int(self.settings.get("cooldown_seconds", 120))
        target = datetime.now(timezone.utc) - timedelta(minutes=cutoff_min)
        cursor = self.db.oi_snapshots.find(
            {"index": index_name, "timestamp": {"$lte": target.isoformat()}},
            {"_id": 0}
        ).sort("timestamp", -1).limit(1)
        prev_list = await cursor.to_list(length=1)
        if not prev_list:
            return
        prev = prev_list[0]
        prev_map = {s["strike"]: s for s in prev["strikes"]}

        spike_strikes = []
        for s in current["strikes"]:
            p = prev_map.get(s["strike"])
            if not p:
                continue
            ce_change = s["ce_oi"] - p["ce_oi"]
            pe_change = s["pe_oi"] - p["pe_oi"]
            ce_pct = (ce_change / p["ce_oi"] * 100) if p["ce_oi"] else 0
            pe_pct = (pe_change / p["pe_oi"] * 100) if p["pe_oi"] else 0
            # thresholds
            if abs(ce_pct) >= threshold_pct or abs(pe_pct) >= threshold_pct:
                spike_strikes.append({
                    "strike": s["strike"],
                    "ce_pct": round(ce_pct, 2),
                    "pe_pct": round(pe_pct, 2),
                    "ce_abs": ce_change,
                    "pe_abs": pe_change,
                })

        if not spike_strikes:
            return
        # dedupe: don't alert twice within 2 minutes for the same index
        recent = await self.db.alerts.find_one(
            {"index": index_name},
            sort=[("created_at", -1)],
        )
        if recent:
            try:
                last_ts = datetime.fromisoformat(recent["created_at"])
                if (datetime.now(timezone.utc) - last_ts).total_seconds() < cooldown:
                    return
            except Exception:
                pass

        # classify direction (bullish reversal = PE OI dropping / CE OI dropping)
        avg_ce = sum(x["ce_pct"] for x in spike_strikes) / len(spike_strikes)
        avg_pe = sum(x["pe_pct"] for x in spike_strikes) / len(spike_strikes)
        if avg_ce > avg_pe:
            direction = "Bearish pressure (Call OI building)"
            severity = "warning"
        elif avg_pe > avg_ce:
            direction = "Bullish pressure (Put OI building)"
            severity = "info"
        else:
            direction = "OI reversal spike"
            severity = "warning"

        alert = {
            "index": index_name,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "price": current["price"],
            "atm": current["atm"],
            "direction": direction,
            "severity": severity,
            "strikes": spike_strikes[:10],
            "message": f"{index_name}: {direction} detected across {len(spike_strikes)} strike(s)",
        }
        await self.db.alerts.insert_one(alert)
        logger.warning("ALERT: %s", alert["message"])
        # Forward to Telegram (fire-and-forget; graceful no-op if not configured)
        try:
            await notifier.alert_oi_spike(alert)
        except Exception as e:
            logger.warning(f"telegram forward failed: {e}")

    async def build_daily_digest(self) -> dict:
        """Aggregate today's alerts and closing snapshots for the daily Telegram digest."""
        from market_hours import IST
        today_ist = now_ist().date()
        start_utc = datetime.combine(today_ist, datetime.min.time()).replace(tzinfo=IST).astimezone(timezone.utc)
        alerts_today = await self.db.alerts.find(
            {"created_at": {"$gte": start_utc.isoformat()}},
            {"_id": 0}
        ).sort("created_at", -1).to_list(length=1000)

        indices_out = []
        for idx in INDICES:
            snap = self.last_snapshot.get(idx) or {}
            idx_alerts = [a for a in alerts_today if a.get("index") == idx]
            # biggest bullish PE build (highest positive pe_pct across all alert strikes today)
            top_bullish = None
            top_bearish = None
            best_pe = -1e9
            best_ce = -1e9
            for a in idx_alerts:
                for s in a.get("strikes", []):
                    if s.get("pe_pct", 0) > best_pe:
                        best_pe = s["pe_pct"]
                        top_bullish = {"index": idx, "strike": s.get("strike"), "pe_pct": s.get("pe_pct", 0)}
                    if s.get("ce_pct", 0) > best_ce:
                        best_ce = s["ce_pct"]
                        top_bearish = {"index": idx, "strike": s.get("strike"), "ce_pct": s.get("ce_pct", 0)}
            indices_out.append({
                "index": idx,
                "closing_price": snap.get("price"),
                "atm": snap.get("atm"),
                "total_alerts": len(idx_alerts),
                "top_bullish": top_bullish,
                "top_bearish": top_bearish,
            })

        return {
            "date": today_ist.isoformat(),
            "alerts_total": len(alerts_today),
            "indices": indices_out,
        }

    async def get_status(self):
        ms = market_status()
        poll_interval_seconds = self.poll_interval_seconds()
        err = (self.last_error or "").lower()
        # Only real auth/token failures — do NOT match generic "incorrect" / bare "token"
        # (those false-positive on transient snapshot errors and flash Reconnect in the UI).
        token_bad = bool(
            self.kite_service is not None
            and any(
                k in err
                for k in (
                    "tokenexception",
                    "invalid token",
                    "access_token",
                    "incorrect `api_key`",
                    "incorrect api_key",
                    "unauthorized",
                    "forbidden",
                    "signature mismatch",
                )
            )
        )
        kite_ok = self.mode == "kite" and self.kite_service is not None and not token_bad
        last_ok = self._last_successful_poll_at.isoformat() if self._last_successful_poll_at else None
        maint = self.kite_maintenance if isinstance(self.kite_maintenance, dict) else None
        try:
            from kite_maintenance import stale_overnight_notice
            if stale_overnight_notice(maint):
                self.kite_maintenance = None
                maint = None
        except Exception:
            pass
        return {
            "running": self.running,
            "mode": self.mode,
            "last_updated_at": self.last_updated_at,
            "last_successful_poll_at": last_ok,
            "last_error": self.last_error,
            "has_kite_credentials": self.kite_service is not None,
            "kite_ok": kite_ok,
            # Missing credentials → has_kite_credentials=false. Token death only.
            "kite_token_issue": bool(token_bad),
            "kite_user_id": self.kite_user_id,
            "kite_maintenance": maint,
            "poll_interval_seconds": poll_interval_seconds,
            "stale_after_seconds": self.stale_after_seconds(),
            "market": {
                **ms,
                "oi_session_open": self.oi_session_open(),
                "mcx_on_desk": self.mcx_on_desk(),
                "mcx_desk_on": bool(self.settings.get("mcx_desk_on")),
            },
            "telegram_configured": notifier.is_configured(),
            "retention_hours": SNAPSHOT_RETENTION_HOURS,
            "always_poll": FORCE_ALWAYS_POLL,
            "metrics": {
                "poll_cycles": int(self.metrics.get("poll_cycles", 0)),
                "poll_timeouts": int(self.metrics.get("poll_timeouts", 0)),
                "snapshot_fetch_errors": int(self.metrics.get("snapshot_fetch_errors", 0)),
                "snapshot_missing_count": int(self.metrics.get("snapshot_missing_count", 0)),
                "snapshot_upsert_errors": int(self.metrics.get("snapshot_upsert_errors", 0)),
                "retention_prune_errors": int(self.metrics.get("retention_prune_errors", 0)),
                "straddle_store_errors": int(self.metrics.get("straddle_store_errors", 0)),
                "alert_eval_errors": int(self.metrics.get("alert_eval_errors", 0)),
                "successful_snapshots": int(self.metrics.get("successful_snapshots", 0)),
                "snapshot_persistence_retries": int(self.metrics.get("snapshot_persistence_retries", 0)),
                "pending_snapshot_writes": len(self._pending_snapshot_writes),
                "snapshot_fetches_in_flight": sum(
                    1 for entry in self._snapshot_fetch_tasks.values() if not entry[3].done()
                ),
                "poll_cycle_skips": int(self.metrics.get("poll_cycle_skips", 0)),
                "snapshot_followup_coalesced": int(self.metrics.get("snapshot_followup_coalesced", 0)),
            },
        }
