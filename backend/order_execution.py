"""Account-isolated order-execution policy and safety primitives."""

from __future__ import annotations

import asyncio
import copy
import hashlib
import hmac
import math
from datetime import datetime, time as dtime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_CEILING, ROUND_FLOOR
from typing import Any, Mapping, Sequence, TypeGuard

from universe import match_symbol_prefix


ORDER_TYPES = ("MARKET", "LIMIT", "SL", "SL-M")
OPTION_TYPES = ("CE", "PE")
PROTECTION_STATES = (
    "DISABLED",
    "STARTING",
    "MONITORING",
    "ACTIVE",
    "DEGRADED",
    "ERROR",
    "RECONCILING",
)

DEFAULT_GLOBAL_SETTINGS: dict[str, Any] = {
    "public_rollout_enabled": False,
    "availability": {
        "kill_switch": {"admin": True, "public": False},
        "auto_rm": {"admin": True, "public": False},
    },
    "kill_switch": {
        "atm_exclusion_percentage": 0.5,
        "maximum_atm_exclusion_percentage": 5.0,
        "indices": {"NIFTY": True, "BANKNIFTY": True, "SENSEX": True},
        "additional_indices": [],
        "cancel_pending_buy_orders": True,
        "square_off_partially_filled_buys": True,
        "order_types": list(ORDER_TYPES),
        "allowlisted_symbols": [],
        "allowlisted_tags": [],
        "session_restriction": {"enabled": False, "start": "09:15", "end": "15:30"},
    },
    "auto_rm": {
        "multiplier": 2.0,
        "minimum_multiplier": 1.0,
        "maximum_multiplier": 10.0,
        "additional_premium": 0.0,
        "maximum_additional_premium": 100000.0,
        "eligible_exchanges": ["NFO", "BFO"],
        "eligible_segments": ["NFO-OPT", "BFO-OPT"],
        "order_type": "SL",
        "limit_offset_ticks": 1,
        "rejection_behavior": "degraded",
        "connectivity_behavior": "degraded",
    },
    "live_execution_allowed": False,
    "egress_ip_confirmed": False,
    "operator_readiness_confirmed": False,
}

DEFAULT_ACCOUNT_SETTINGS: dict[str, Any] = {
    "kill_switch": {
        "enabled": False,
        "mode": "monitor",
        "atm_exclusion_percentage": 0.5,
        "indices": {"NIFTY": True, "BANKNIFTY": True, "SENSEX": True},
        "additional_indices": [],
        "order_types": list(ORDER_TYPES),
        "cancel_pending_buy_orders": True,
        "square_off_partially_filled_buys": True,
        "allowlisted_symbols": [],
        "allowlisted_tags": [],
        "session_restriction": {"enabled": False, "start": "09:15", "end": "15:30"},
    },
    "auto_rm": {
        "enabled": False,
        "mode": "monitor",
        "multiplier": 2.0,
        "additional_premium": 0.0,
        "segments": ["NFO-OPT", "BFO-OPT"],
        "eligible_exchanges": ["NFO", "BFO"],
        "option_types": list(OPTION_TYPES),
        "adopt_existing_positions": False,
        "order_type": "SL",
        "limit_offset_ticks": 1,
        "rejection_behavior": "degraded",
        "connectivity_behavior": "degraded",
    },
}


def normalize_runtime_error(value: Any) -> str | None:
    """Replace legacy/raw exception labels stored in Mongo with safe UI text."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if text.lower() in {"valueerror", "typeerror", "keyerror"}:
        return (
            "Broker data or account configuration was invalid; reconnect Kite and "
            "verify the linked account before retrying."
        )
    if text.lower() in {"connectionerror", "timeouterror", "oserror"}:
        return "Broker connection failed; reconnect Kite and retry."
    if text.lower() in {"runtimeerror"}:
        return "Order Execution could not reconcile this account; check server logs and retry."
    return text[:300]


def _is_bool(value: Any) -> TypeGuard[bool]:
    return isinstance(value, bool)


def _number(value: Any, label: str, minimum: float, maximum: float) -> float:
    if isinstance(value, bool):
        raise ValueError(f"{label} must be a number from {minimum} to {maximum}")
    try:
        result = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{label} must be a number from {minimum} to {maximum}") from exc
    if not math.isfinite(result) or not minimum <= result <= maximum:
        raise ValueError(f"{label} must be a number from {minimum} to {maximum}")
    return result


def _enum_list(value: Any, allowed: Sequence[str], label: str) -> list[str]:
    if not isinstance(value, list) or not value:
        raise ValueError(f"{label} must contain at least one supported value")
    values = [str(item).strip().upper() for item in value]
    if any(item not in allowed for item in values):
        raise ValueError(f"{label} contains an unsupported value")
    return list(dict.fromkeys(values))


def _string_list(value: Any, label: str, limit: int = 50) -> list[str]:
    if not isinstance(value, list) or len(value) > limit:
        raise ValueError(f"{label} must be a list of at most {limit} values")
    result = []
    for item in value:
        if not isinstance(item, str):
            raise ValueError(f"{label} values must be strings")
        cleaned = item.strip().upper()
        if not cleaned or len(cleaned) > 64:
            raise ValueError(f"{label} values must contain 1 to 64 characters")
        if cleaned not in result:
            result.append(cleaned)
    return result


def _clock(value: Any, label: str) -> str:
    if not isinstance(value, str) or len(value) != 5 or value[2] != ":":
        raise ValueError(f"{label} must use HH:MM")
    try:
        hour, minute = (int(part) for part in value.split(":"))
    except ValueError as exc:
        raise ValueError(f"{label} must use HH:MM") from exc
    if not 0 <= hour <= 23 or not 0 <= minute <= 59:
        raise ValueError(f"{label} must use HH:MM")
    return f"{hour:02d}:{minute:02d}"


def normalize_global_settings(payload: Any) -> dict[str, Any]:
    """Validate the complete admin policy document without accepting unknowns."""
    if not isinstance(payload, Mapping):
        raise ValueError("Order execution settings must be an object")

    availability = payload.get("availability")
    if not isinstance(availability, Mapping):
        raise ValueError("Availability settings are required")
    normalized_availability: dict[str, dict[str, bool]] = {}
    for feature in ("kill_switch", "auto_rm"):
        row = availability.get(feature)
        if not isinstance(row, Mapping):
            raise ValueError(f"{feature} availability settings are required")
        admin, public = row.get("admin"), row.get("public")
        if not _is_bool(admin) or not _is_bool(public):
            raise ValueError(f"{feature} Admin and Public settings must be booleans")
        normalized_availability[feature] = {"admin": admin, "public": public}

    public_rollout = payload.get(
        "public_rollout_enabled",
        any(feature["public"] for feature in normalized_availability.values()),
    )
    if not _is_bool(public_rollout):
        raise ValueError("Public rollout setting must be a boolean")

    kill = payload.get("kill_switch")
    auto = payload.get("auto_rm")
    if not isinstance(kill, Mapping) or not isinstance(auto, Mapping):
        raise ValueError("Kill Switch and Auto RM defaults are required")

    kill_indices = kill.get("indices")
    if not isinstance(kill_indices, Mapping):
        raise ValueError("Kill Switch index coverage is required")
    normalized_indices: dict[str, bool] = {}
    for index in ("NIFTY", "BANKNIFTY", "SENSEX"):
        enabled = kill_indices.get(index)
        if not _is_bool(enabled):
            raise ValueError(f"{index} coverage must be a boolean")
        normalized_indices[index] = enabled

    session = kill.get("session_restriction")
    if not isinstance(session, Mapping) or not _is_bool(session.get("enabled")):
        raise ValueError("Kill Switch session restriction settings are invalid")
    normalized_session = {
        "enabled": session["enabled"],
        "start": _clock(session.get("start"), "Session start"),
        "end": _clock(session.get("end"), "Session end"),
    }

    normalized_kill = {
        "atm_exclusion_percentage": _number(
            kill.get("atm_exclusion_percentage"), "ATM exclusion percentage", 0.0, 10.0
        ),
        "maximum_atm_exclusion_percentage": _number(
            kill.get("maximum_atm_exclusion_percentage"),
            "Maximum ATM exclusion percentage",
            0.0,
            10.0,
        ),
        "indices": normalized_indices,
        "additional_indices": _string_list(
            kill.get("additional_indices"), "Additional index coverage"
        ),
        "cancel_pending_buy_orders": kill.get("cancel_pending_buy_orders"),
        "square_off_partially_filled_buys": kill.get("square_off_partially_filled_buys"),
        "order_types": _enum_list(kill.get("order_types"), ORDER_TYPES, "Kill Switch order types"),
        "allowlisted_symbols": _string_list(kill.get("allowlisted_symbols"), "Allowlisted symbols"),
        "allowlisted_tags": _string_list(kill.get("allowlisted_tags"), "Allowlisted tags"),
        "session_restriction": normalized_session,
    }
    for key in ("cancel_pending_buy_orders", "square_off_partially_filled_buys"):
        if not _is_bool(normalized_kill[key]):
            raise ValueError(f"{key} must be a boolean")

    normalized_auto = {
        "multiplier": _number(auto.get("multiplier"), "Auto RM multiplier", 1.0, 20.0),
        "minimum_multiplier": _number(
            auto.get("minimum_multiplier"), "Minimum Auto RM multiplier", 1.0, 20.0
        ),
        "maximum_multiplier": _number(
            auto.get("maximum_multiplier"), "Maximum Auto RM multiplier", 1.0, 20.0
        ),
        "additional_premium": _number(
            auto.get("additional_premium"), "Additional premium", 0.0, 100000.0
        ),
        "maximum_additional_premium": _number(
            auto.get("maximum_additional_premium"),
            "Maximum additional premium",
            0.0,
            100000.0,
        ),
        "eligible_exchanges": _enum_list(
            auto.get("eligible_exchanges"), ("NFO", "BFO"), "Eligible exchanges"
        ),
        "eligible_segments": _enum_list(
            auto.get("eligible_segments"), ("NFO-OPT", "BFO-OPT"), "Eligible segments"
        ),
        "order_type": auto.get("order_type"),
        "limit_offset_ticks": auto.get("limit_offset_ticks"),
        "rejection_behavior": auto.get("rejection_behavior"),
        "connectivity_behavior": auto.get("connectivity_behavior"),
    }
    if normalized_auto["order_type"] != "SL":
        raise ValueError("Auto RM protective order type must be SL")
    if normalized_auto["minimum_multiplier"] > normalized_auto["multiplier"]:
        raise ValueError("Default Auto RM multiplier cannot be below the Admin minimum")
    if normalized_auto["maximum_multiplier"] < normalized_auto["multiplier"]:
        raise ValueError("Default Auto RM multiplier cannot exceed the Admin maximum")
    if normalized_auto["maximum_additional_premium"] < normalized_auto["additional_premium"]:
        raise ValueError("Default additional premium cannot exceed the Admin maximum")
    if (
        normalized_kill["maximum_atm_exclusion_percentage"]
        < normalized_kill["atm_exclusion_percentage"]
    ):
        raise ValueError("Default ATM exclusion percentage cannot exceed the Admin maximum")
    if (
        isinstance(normalized_auto["limit_offset_ticks"], bool)
        or not isinstance(normalized_auto["limit_offset_ticks"], int)
        or not 1 <= normalized_auto["limit_offset_ticks"] <= 20
    ):
        raise ValueError("Auto RM limit offset must be an integer from 1 to 20 ticks")
    for key in ("rejection_behavior", "connectivity_behavior"):
        if normalized_auto[key] not in ("degraded", "stop_new_protection"):
            raise ValueError(f"Unsupported Auto RM {key.replace('_', ' ')}")

    live_allowed = payload.get("live_execution_allowed")
    ip_confirmed = payload.get("egress_ip_confirmed")
    operator_readiness_confirmed = payload.get("operator_readiness_confirmed")
    if (
        not _is_bool(live_allowed)
        or not _is_bool(ip_confirmed)
        or not _is_bool(operator_readiness_confirmed)
    ):
        raise ValueError("Live readiness settings must be booleans")

    return {
        "public_rollout_enabled": public_rollout,
        "availability": normalized_availability,
        "kill_switch": normalized_kill,
        "auto_rm": normalized_auto,
        "live_execution_allowed": live_allowed,
        "egress_ip_confirmed": ip_confirmed,
        "operator_readiness_confirmed": operator_readiness_confirmed,
    }


def load_global_settings(stored: Any = None) -> dict[str, Any]:
    """Overlay saved settings on defaults, then validate the full policy."""
    if stored is None:
        return copy.deepcopy(DEFAULT_GLOBAL_SETTINGS)
    if not isinstance(stored, Mapping):
        raise ValueError("Saved order execution settings are malformed")
    stored = copy.deepcopy(dict(stored))
    legacy_auto = stored.get("auto_rm")
    if isinstance(legacy_auto, dict):
        # Older policy documents could opt new accounts into protection; account
        # owners must now explicitly enable it, so discard that legacy default.
        legacy_auto.pop("enabled_for_new_users", None)
    merged = copy.deepcopy(DEFAULT_GLOBAL_SETTINGS)
    if "public_rollout_enabled" not in stored:
        legacy_availability = stored.get("availability")
        if isinstance(legacy_availability, Mapping):
            merged["public_rollout_enabled"] = any(
                isinstance(feature, Mapping) and feature.get("public") is True
                for feature in legacy_availability.values()
            )

    def overlay(target: dict[str, Any], updates: Mapping[str, Any]) -> None:
        for key, value in updates.items():
            if key not in target:
                raise ValueError(f"Unknown order execution setting: {key}")
            if isinstance(target[key], dict):
                if not isinstance(value, Mapping):
                    raise ValueError(f"Malformed order execution setting: {key}")
                overlay(target[key], value)
            else:
                target[key] = value

    overlay(merged, stored)
    return normalize_global_settings(merged)


def account_defaults_from_global(global_settings: Mapping[str, Any]) -> dict[str, Any]:
    defaults = copy.deepcopy(DEFAULT_ACCOUNT_SETTINGS)
    kill = global_settings["kill_switch"]
    defaults["kill_switch"].update({
        "atm_exclusion_percentage": kill["atm_exclusion_percentage"],
        "indices": copy.deepcopy(kill["indices"]),
        "additional_indices": list(kill["additional_indices"]),
        "order_types": list(kill["order_types"]),
        "cancel_pending_buy_orders": kill["cancel_pending_buy_orders"],
        "square_off_partially_filled_buys": kill["square_off_partially_filled_buys"],
        "allowlisted_symbols": list(kill["allowlisted_symbols"]),
        "allowlisted_tags": list(kill["allowlisted_tags"]),
        "session_restriction": copy.deepcopy(kill["session_restriction"]),
    })
    auto = global_settings["auto_rm"]
    defaults["auto_rm"].update({
        "enabled": False,
        "multiplier": auto["multiplier"],
        "additional_premium": auto["additional_premium"],
        "segments": list(auto["eligible_segments"]),
        "eligible_exchanges": list(auto["eligible_exchanges"]),
        "order_type": auto["order_type"],
        "limit_offset_ticks": auto["limit_offset_ticks"],
        "rejection_behavior": auto["rejection_behavior"],
        "connectivity_behavior": auto["connectivity_behavior"],
    })
    return defaults


def load_account_settings(
    stored: Any, global_settings: Mapping[str, Any]
) -> dict[str, Any]:
    defaults = account_defaults_from_global(global_settings)
    if stored is None:
        return defaults
    if not isinstance(stored, Mapping):
        raise ValueError("Saved account order execution settings are malformed")
    for feature in ("kill_switch", "auto_rm"):
        value = stored.get(feature)
        if value is not None:
            if not isinstance(value, Mapping):
                raise ValueError(f"Saved {feature} settings are malformed")
            defaults[feature].update(copy.deepcopy(value))
    return normalize_account_settings(defaults, global_settings)


def feature_is_available(
    feature: str, role: str, global_settings: Mapping[str, Any]
) -> bool:
    if feature not in ("kill_switch", "auto_rm"):
        raise ValueError("Unknown order execution feature")
    audience = "admin" if role == "admin" else "public"
    if audience == "public" and not global_settings["public_rollout_enabled"]:
        return False
    return bool(global_settings["availability"][feature][audience])


def normalize_account_settings(payload: Any, global_defaults: Mapping[str, Any]) -> dict[str, Any]:
    """Validate account-owned settings while keeping live execution opt-in."""
    if not isinstance(payload, Mapping):
        raise ValueError("Account settings must be an object")
    normalized: dict[str, Any] = {}

    kill = payload.get("kill_switch")
    if not isinstance(kill, Mapping):
        raise ValueError("Kill Switch settings are required")
    if not _is_bool(kill.get("enabled")):
        raise ValueError("Kill Switch enabled state must be a boolean")
    if kill.get("mode") not in ("monitor", "live"):
        raise ValueError("Kill Switch mode must be monitor or live")
    indices = kill.get("indices")
    if not isinstance(indices, Mapping):
        raise ValueError("Kill Switch index coverage is required")
    normalized_indices = {}
    for index in ("NIFTY", "BANKNIFTY", "SENSEX"):
        if not _is_bool(indices.get(index)):
            raise ValueError(f"{index} coverage must be a boolean")
        normalized_indices[index] = indices[index]
    session = kill.get("session_restriction")
    if not isinstance(session, Mapping) or not _is_bool(session.get("enabled")):
        raise ValueError("Kill Switch session restriction settings are invalid")
    normalized["kill_switch"] = {
        "enabled": kill["enabled"],
        "mode": kill["mode"],
        "atm_exclusion_percentage": _number(
            kill.get("atm_exclusion_percentage"), "ATM exclusion percentage", 0.0, 10.0
        ),
        "indices": normalized_indices,
        "additional_indices": _string_list(
            kill.get("additional_indices"), "Additional index coverage"
        ),
        "order_types": _enum_list(kill.get("order_types"), ORDER_TYPES, "Kill Switch order types"),
        "cancel_pending_buy_orders": kill.get("cancel_pending_buy_orders"),
        "square_off_partially_filled_buys": kill.get("square_off_partially_filled_buys"),
        "allowlisted_symbols": _string_list(kill.get("allowlisted_symbols"), "Allowlisted symbols"),
        "allowlisted_tags": _string_list(kill.get("allowlisted_tags"), "Allowlisted tags"),
        "session_restriction": {
            "enabled": session["enabled"],
            "start": _clock(session.get("start"), "Session start"),
            "end": _clock(session.get("end"), "Session end"),
        },
    }
    for key in ("cancel_pending_buy_orders", "square_off_partially_filled_buys"):
        if not _is_bool(normalized["kill_switch"][key]):
            raise ValueError(f"{key} must be a boolean")

    auto = payload.get("auto_rm")
    if not isinstance(auto, Mapping):
        raise ValueError("Auto RM settings are required")
    if not _is_bool(auto.get("enabled")):
        raise ValueError("Auto RM enabled state must be a boolean")
    if auto.get("mode") not in ("monitor", "live"):
        raise ValueError("Auto RM mode must be monitor or live")
    if not _is_bool(auto.get("adopt_existing_positions")):
        raise ValueError("Existing-position adoption must be a boolean")
    if auto.get("order_type") != "SL":
        raise ValueError("Auto RM protective order type must be SL")
    offset = auto.get("limit_offset_ticks")
    if isinstance(offset, bool) or not isinstance(offset, int) or not 1 <= offset <= 20:
        raise ValueError("Auto RM limit offset must be an integer from 1 to 20 ticks")
    if auto.get("rejection_behavior") not in ("degraded", "stop_new_protection"):
        raise ValueError("Unsupported Auto RM rejection behavior")
    if auto.get("connectivity_behavior") not in ("degraded", "stop_new_protection"):
        raise ValueError("Unsupported Auto RM connectivity behavior")
    segments = _enum_list(
        auto.get("segments"), ("NFO-OPT", "BFO-OPT"), "Auto RM segments"
    )
    exchanges = _enum_list(
        auto.get("eligible_exchanges"), ("NFO", "BFO"), "Auto RM eligible exchanges"
    )
    option_types = _enum_list(auto.get("option_types"), OPTION_TYPES, "Auto RM option types")
    normalized["auto_rm"] = {
        "enabled": auto["enabled"],
        "mode": auto["mode"],
        "multiplier": _number(auto.get("multiplier"), "Auto RM multiplier", 1.0, 20.0),
        "additional_premium": _number(
            auto.get("additional_premium"), "Additional premium", 0.0, 100000.0
        ),
        "segments": segments,
        "eligible_exchanges": exchanges,
        "option_types": option_types,
        "adopt_existing_positions": auto["adopt_existing_positions"],
        "order_type": auto["order_type"],
        "limit_offset_ticks": offset,
        "rejection_behavior": auto["rejection_behavior"],
        "connectivity_behavior": auto["connectivity_behavior"],
    }

    global_kill = global_defaults.get("kill_switch", {})
    global_auto = global_defaults.get("auto_rm", {})
    if normalized["kill_switch"]["atm_exclusion_percentage"] > global_kill.get(
        "maximum_atm_exclusion_percentage", 0
    ):
        raise ValueError("Account ATM exclusion cannot exceed the Admin maximum")
    if any(
        enabled and not global_kill.get("indices", {}).get(index, False)
        for index, enabled in normalized["kill_switch"]["indices"].items()
    ):
        raise ValueError("Account index coverage cannot exceed Admin coverage")
    if any(
        index not in global_kill.get("additional_indices", [])
        for index in normalized["kill_switch"]["additional_indices"]
    ):
        raise ValueError("Account additional index coverage is not enabled by Admin")
    if any(
        order_type not in global_kill.get("order_types", [])
        for order_type in normalized["kill_switch"]["order_types"]
    ):
        raise ValueError("Account order type is not enabled by Admin")
    if normalized["auto_rm"]["multiplier"] < global_auto.get("minimum_multiplier", 1):
        raise ValueError("Account Auto RM multiplier is below the Admin minimum")
    if normalized["auto_rm"]["multiplier"] > global_auto.get("maximum_multiplier", 20):
        raise ValueError("Account Auto RM multiplier cannot exceed the Admin maximum")
    if normalized["auto_rm"]["additional_premium"] > global_auto.get(
        "maximum_additional_premium", 100000
    ):
        raise ValueError("Account additional premium cannot exceed the Admin maximum")
    if any(segment not in global_auto.get("eligible_segments", []) for segment in segments):
        raise ValueError("Account Auto RM segment is not enabled by Admin")
    if any(exchange not in global_auto.get("eligible_exchanges", []) for exchange in exchanges):
        raise ValueError("Account Auto RM exchange is not enabled by Admin")
    return normalized


def recognized_index_option(
    instrument: Mapping[str, Any], index_configs: Mapping[str, Mapping[str, Any]]
) -> dict[str, Any] | None:
    """Resolve Kite contract data, mapping unnamed index rows by symbol prefix."""
    instrument_type = str(instrument.get("instrument_type") or "").upper()
    if instrument_type not in OPTION_TYPES:
        return None
    name = str(instrument.get("name") or "").upper()
    exchange = str(instrument.get("exchange") or "").upper()
    segment = str(instrument.get("segment") or "").upper()
    symbol = str(instrument.get("tradingsymbol") or "").upper()
    # Kite's CSV can omit index derivative names; use the shared prefix resolver
    # only for identity.
    symbol_index = match_symbol_prefix(symbol) if not name else None
    candidates: list[tuple[str, str]] = []
    for index_id, config in index_configs.items():
        if str(config.get("quote_kind") or "index").lower() != "index":
            continue
        if str(config.get("exchange") or "").upper() != exchange:
            continue
        if str(config.get("segment") or "").upper() != segment:
            continue
        configured_name = str(config.get("name") or "").upper()
        if name:
            if configured_name != name:
                continue
        elif not configured_name or symbol_index != configured_name:
            continue
        candidates.append((configured_name, index_id))
    if not candidates:
        return None
    longest_name = max(len(configured_name) for configured_name, _ in candidates)
    matches = [
        index_id
        for configured_name, index_id in candidates
        if len(configured_name) == longest_name
    ]
    if len(matches) != 1:
        return None
    index_id = matches[0]
    try:
        strike = float(instrument["strike"])
        token = int(instrument["instrument_token"])
    except (KeyError, TypeError, ValueError):
        return None
    if not math.isfinite(strike) or strike <= 0 or token <= 0:
        return None
    expiry = instrument.get("expiry")
    if expiry is None:
        return None
    return {
        "index": str(index_id).upper(),
        "strike": strike,
        "option_type": instrument_type,
        "expiry": expiry,
        "exchange": exchange,
        "segment": segment,
        "instrument_token": token,
        "tradingsymbol": str(instrument.get("tradingsymbol") or ""),
        "tick_size": instrument.get("tick_size"),
    }


def atm_distance_percentage(strike: Any, spot: Any) -> float:
    """Return absolute strike-to-underlying distance in percent."""
    strike_value = _number(strike, "Option strike", 0.000001, 1_000_000_000)
    spot_value = _number(spot, "Underlying spot", 0.000001, 1_000_000_000)
    return abs(strike_value - spot_value) / spot_value * 100.0


def is_within_session_window(
    enabled: bool, start: str, end: str, now: datetime | None = None
) -> bool:
    if not enabled:
        return True
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    india = current.astimezone(timezone(timedelta(hours=5, minutes=30)))
    local_time = india.time().replace(tzinfo=None)
    start_hour, start_minute = (int(part) for part in start.split(":"))
    end_hour, end_minute = (int(part) for part in end.split(":"))
    start_time = dtime(start_hour, start_minute)
    end_time = dtime(end_hour, end_minute)
    if start_time <= end_time:
        return start_time <= local_time <= end_time
    return local_time >= start_time or local_time <= end_time


def is_near_atm_index_buy(
    *,
    order: Mapping[str, Any],
    contract: Mapping[str, Any] | None,
    spot: Any,
    settings: Mapping[str, Any],
) -> tuple[bool, float | None]:
    if not contract or str(order.get("transaction_type") or "").upper() != "BUY":
        return False, None
    order_type = str(order.get("order_type") or "").upper()
    if order_type not in settings.get("order_types", []):
        return False, None
    index = str(contract.get("index") or "").upper()
    if not (
        settings.get("indices", {}).get(index, False)
        or index in settings.get("additional_indices", [])
    ):
        return False, None
    symbol = str(order.get("tradingsymbol") or "").upper()
    tag = str(order.get("tag") or "").upper()
    if symbol in settings.get("allowlisted_symbols", []) or tag in settings.get(
        "allowlisted_tags", []
    ):
        return False, None
    distance = atm_distance_percentage(contract.get("strike"), spot)
    return distance <= float(settings["atm_exclusion_percentage"]), distance


def opening_buy_quantity(net_before: Any, filled_buy_quantity: Any, net_after: Any) -> int:
    """Count only net exposure opened by this buy, excluding short buybacks."""
    before = _signed_integer_quantity(net_before)
    filled = _integer_quantity(filled_buy_quantity)
    after = _signed_integer_quantity(net_after)
    newly_opened_long = max(0, after) - max(0, before)
    return min(filled, max(0, newly_opened_long))


def _integer_quantity(value: Any) -> int:
    if isinstance(value, bool):
        raise ValueError("Quantity must be a non-negative integer")
    try:
        numeric = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Quantity must be a non-negative integer") from exc
    if not numeric.is_finite() or numeric != numeric.to_integral_value():
        raise ValueError("Quantity must be a non-negative integer")
    return int(numeric)


def _signed_integer_quantity(value: Any) -> int:
    if isinstance(value, bool):
        raise ValueError("Position quantity must be an integer")
    try:
        numeric = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Position quantity must be an integer") from exc
    if not numeric.is_finite() or numeric != numeric.to_integral_value():
        raise ValueError("Position quantity must be an integer")
    return int(numeric)


def safe_exit_quantity(opening_quantity: Any, current_net_long: Any) -> int:
    """Never sell more than the verified long quantity currently available."""
    opened = _integer_quantity(opening_quantity)
    current = _signed_integer_quantity(current_net_long)
    return min(opened, max(0, current))


def protective_prices(
    average_sell_price: Any,
    multiplier: Any,
    additional_premium: Any,
    tick_size: Any,
    limit_offset_ticks: Any = 1,
) -> tuple[float, float]:
    """Round a BUY stop trigger down and its limit price up to valid ticks."""
    average = Decimal(str(_number(average_sell_price, "Average sell price", 0.000001, 1e9)))
    multiple = Decimal(str(_number(multiplier, "Auto RM multiplier", 1.0, 20.0)))
    extra = Decimal(str(_number(additional_premium, "Additional premium", 0.0, 100000.0)))
    tick = Decimal(str(_number(tick_size, "Instrument tick size", 0.000001, 10000.0)))
    if isinstance(limit_offset_ticks, bool) or not isinstance(limit_offset_ticks, int):
        raise ValueError("Limit offset must be a positive integer number of ticks")
    if not 1 <= limit_offset_ticks <= 20:
        raise ValueError("Limit offset must be a positive integer number of ticks")
    trigger_exact = average * multiple + extra
    trigger = (trigger_exact / tick).to_integral_value(rounding=ROUND_FLOOR) * tick
    limit = trigger + tick * limit_offset_ticks
    return float(trigger), float(
        (limit / tick).to_integral_value(rounding=ROUND_CEILING) * tick
    )


def is_eligible_short_option(
    position: Mapping[str, Any],
    contract: Mapping[str, Any] | None,
    settings: Mapping[str, Any],
) -> bool:
    if not contract:
        return False
    if str(contract.get("option_type") or "").upper() not in settings.get(
        "option_types", []
    ):
        return False
    if str(contract.get("segment") or "").upper() not in settings.get("segments", []):
        return False
    if str(contract.get("exchange") or "").upper() not in settings.get("eligible_exchanges", ["NFO", "BFO"]):
        return False
    try:
        return float(position.get("quantity") or 0) < 0
    except (TypeError, ValueError):
        return False


def order_event_key(owner_id: str, order: Mapping[str, Any]) -> str:
    """Stable idempotency key for duplicate broker update payloads."""
    fields = (
        str(owner_id),
        str(order.get("order_id") or ""),
        str(order.get("status") or "").upper(),
        str(order.get("filled_quantity") or 0),
        str(order.get("pending_quantity") or 0),
        str(order.get("average_price") or 0),
        str(order.get("exchange_update_timestamp") or ""),
    )
    if not fields[0] or not fields[1]:
        raise ValueError("Account and broker order identifiers are required")
    return hashlib.sha256("\x1f".join(fields).encode("utf-8")).hexdigest()


def protective_order_tag(owner_id: str, symbol: str, product: str) -> str:
    """Generate an account-scoped Kite tag (20-character broker limit)."""
    key = hashlib.sha256(
        f"{owner_id}\x1f{symbol}\x1f{product}".encode("utf-8")
    ).hexdigest()[:14].upper()
    return f"SLZRM{key}"


def stream_token_hash(token: str) -> str:
    if not isinstance(token, str) or len(token) < 32:
        raise ValueError("A valid one-time stream token is required")
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def order_execution_scope_id(user_id: str, broker_account_id: str) -> str:
    """Return a stable opaque key for one authenticated user and broker account."""
    user = str(user_id or "").strip()
    broker = str(broker_account_id or "").strip()
    if not user or not broker:
        raise ValueError("User and broker account IDs are required")
    scope = f"{len(user)}:{user}{len(broker)}:{broker}"
    digest = hashlib.sha256(scope.encode("utf-8")).hexdigest()
    return f"oe:{digest}"


def valid_kite_postback_checksum(payload: Mapping[str, Any], api_secret: str) -> bool:
    """Verify Kite's SHA-256(order_id + order_timestamp + api_secret) postback signature."""
    order_id = payload.get("order_id")
    order_timestamp = payload.get("order_timestamp")
    checksum = payload.get("checksum")
    if (
        not isinstance(order_id, str)
        or not order_id
        or not isinstance(order_timestamp, str)
        or not order_timestamp
        or not isinstance(checksum, str)
        or not checksum
        or not api_secret
    ):
        return False
    expected = hashlib.sha256(
        f"{order_id}{order_timestamp}{api_secret}".encode("utf-8")
    ).hexdigest()
    return hmac.compare_digest(expected, checksum.lower())


class ExecutionEventHub:
    """In-process authenticated event fan-out; Mongo remains the durable log."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue]] = {}

    def subscribe(self, owner_id: str) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        self._subscribers.setdefault(owner_id, set()).add(queue)
        return queue

    def unsubscribe(self, owner_id: str, queue: asyncio.Queue) -> None:
        subscribers = self._subscribers.get(owner_id)
        if subscribers is None:
            return
        subscribers.discard(queue)
        if not subscribers:
            self._subscribers.pop(owner_id, None)

    def publish(self, owner_id: str, event: Mapping[str, Any]) -> None:
        for queue in tuple(self._subscribers.get(owner_id, ())):
            try:
                queue.put_nowait(dict(event))
            except asyncio.QueueFull:
                # The durable history endpoint remains the recovery source.
                try:
                    queue.get_nowait()
                    queue.put_nowait({"type": "refresh_required"})
                except (asyncio.QueueEmpty, asyncio.QueueFull):
                    pass


order_execution_hub = ExecutionEventHub()


async def ensure_indexes(db: Any) -> None:
    cursor = db.order_execution_accounts.find(
        {
            "$or": [
                {"user_id": {"$exists": False}},
                {"broker_account_id": {"$exists": False}},
                {"settings_version": {"$exists": False}},
            ]
        },
        {"owner_id": 1, "user_id": 1, "broker_user_id": 1, "broker_account_id": 1},
    )
    async for account in cursor:
        owner_id = str(account.get("owner_id") or "")
        broker_account_id = str(
            account.get("broker_account_id") or account.get("broker_user_id") or ""
        ).strip()
        if owner_id:
            await db.order_execution_accounts.update_one(
                {"owner_id": owner_id},
                {"$set": {
                    "user_id": str(account.get("user_id") or owner_id),
                    "broker_account_id": broker_account_id or None,
                    "settings_version": int(account.get("settings_version") or 1),
                }},
            )
    await db.order_execution_accounts.create_index(
        "owner_id", unique=True, name="uniq_order_execution_owner"
    )
    await db.order_execution_accounts.create_index(
        [("user_id", 1), ("broker_account_id", 1)],
        unique=True,
        name="uniq_order_execution_user_broker_account",
    )
    await db.order_execution_leases.create_index(
        "owner_id", unique=True, name="uniq_order_execution_lease_owner"
    )
    await db.order_execution_connection_leases.create_index(
        [("api_key_hash", 1), ("slot", 1)],
        unique=True,
        name="uniq_order_execution_connection_slot",
    )
    await db.order_execution_states.create_index(
        "owner_id", unique=True, name="uniq_order_execution_state_owner"
    )
    await db.order_execution_events.create_index(
        [("owner_id", 1), ("feature", 1), ("created_at", -1)],
        name="idx_order_execution_owner_feature_time",
    )
    await db.order_execution_events.create_index(
        [("owner_id", 1), ("broker_order_id", 1)],
        name="idx_order_execution_owner_broker_order",
    )
    await db.order_execution_events.create_index(
        "event_key", unique=True, name="uniq_order_execution_event_key"
    )
    await db.order_execution_protections.create_index(
        [("owner_id", 1), ("tradingsymbol", 1), ("product", 1)],
        unique=True,
        name="uniq_order_execution_protection_position",
    )
    await db.order_execution_protections.create_index(
        [("owner_id", 1), ("broker_order_id", 1)],
        name="idx_order_execution_protection_broker_order",
    )
    await db.order_execution_stream_tokens.create_index(
        "token_hash", unique=True, name="uniq_order_execution_stream_token"
    )
    await db.order_execution_stream_tokens.create_index(
        "expires_at", expireAfterSeconds=0, name="ttl_order_execution_stream_token"
    )
