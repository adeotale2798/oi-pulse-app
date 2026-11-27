"""NSE cash/F&O holiday circular upload.

Admin drops a CSV/XLSX in Upload. On success the file replaces that calendar
year in Mongo (`nse_holidays`). Runtime hours merge uploaded years over the
built-in 2025–2026 list in market_hours.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from event_risk_service import _pick_col, parse_event_date, read_upload_bytes
from market_hours import apply_uploaded_holidays, now_ist


META_ID = "nse_holidays_meta"
COLLECTION = "nse_holidays"
STALE_AFTER_DAYS = 365


def _cell(row, col) -> str:
    import pandas as pd
    if not col:
        return ""
    raw = row.get(col)
    if raw is None or (isinstance(raw, float) and raw != raw) or pd.isna(raw):
        return ""
    return str(raw).strip()


def _parse_hm(raw: str) -> Optional[str]:
    s = (raw or "").strip()
    if not s:
        return None
    parts = s.replace(".", ":").split(":")
    try:
        h = int(parts[0])
        m = int(parts[1]) if len(parts) > 1 else 0
    except Exception:
        return None
    if not (0 <= h <= 23 and 0 <= m <= 59):
        return None
    return f"{h:02d}:{m:02d}"


def parse_holidays(df) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Return (rows, errors). rows is empty when errors is non-empty."""
    import pandas as pd

    errors: List[str] = []
    if df is None or df.empty:
        return [], ["File contains no data rows."]

    col_date = _pick_col(df, ["DATE", "Date", "Holiday Date"])
    col_name = _pick_col(df, ["NAME", "Name", "Holiday", "Holiday Name", "Description"])
    col_session = _pick_col(df, ["SESSION", "Session", "Type"])
    col_open = _pick_col(df, ["OPEN", "Open", "Open IST", "Session Open"])
    col_close = _pick_col(df, ["CLOSE", "Close", "Close IST", "Session Close"])

    missing: List[str] = []
    if not col_date:
        missing.append("DATE")
    if not col_name:
        missing.append("NAME")
    if missing:
        errors.append(
            f"Missing required column(s): {', '.join(missing)}. "
            f"Found columns: {list(df.columns)}"
        )
        return [], errors

    rows: List[Dict[str, Any]] = []
    seen = set()
    for i, r in df.iterrows():
        excel_row = i + 2
        date_raw = r.get(col_date)
        name = _cell(r, col_name)
        session_raw = _cell(r, col_session).lower()
        open_raw = _cell(r, col_open)
        close_raw = _cell(r, col_close)

        empty_date = date_raw is None or (isinstance(date_raw, float) and date_raw != date_raw) or pd.isna(date_raw) or str(date_raw).strip() == ""
        if empty_date and not name and not session_raw:
            continue

        hol_date = parse_event_date(date_raw)
        if not hol_date:
            errors.append(f"Row {excel_row}: Invalid DATE ('{date_raw}'). Use YYYY-MM-DD or DD-MM-YYYY.")
            continue
        if not name:
            errors.append(f"Row {excel_row}: NAME is missing.")
            continue

        iso = hol_date.isoformat()
        if iso in seen:
            errors.append(f"Row {excel_row}: Duplicate DATE '{iso}'.")
            continue
        seen.add(iso)

        session = None
        if session_raw in ("muhurat", "muhurat trading", "special", "special session"):
            session = "muhurat"
        elif session_raw and session_raw not in ("", "closed", "holiday", "full"):
            errors.append(
                f"Row {excel_row}: SESSION '{session_raw}' is not recognised. "
                "Use blank (full holiday) or muhurat."
            )
            continue

        open_hm = _parse_hm(open_raw)
        close_hm = _parse_hm(close_raw)
        if session == "muhurat":
            if open_raw and not open_hm:
                errors.append(f"Row {excel_row}: OPEN must be HH:MM IST (got '{open_raw}').")
                continue
            if close_raw and not close_hm:
                errors.append(f"Row {excel_row}: CLOSE must be HH:MM IST (got '{close_raw}').")
                continue
            open_hm = open_hm or "13:30"
            close_hm = close_hm or "14:45"
        else:
            open_hm = None
            close_hm = None

        rows.append({
            "id": str(uuid.uuid4()),
            "date": iso,
            "name": name,
            "session": session,
            "open": open_hm,
            "close": close_hm,
            "uploaded_at": datetime.now(timezone.utc).isoformat(),
        })

    if errors:
        return [], errors
    if not rows:
        return [], ["No valid rows found after parsing."]
    rows.sort(key=lambda r: r["date"])
    return rows, []


async def save_holidays(db, rows: List[Dict[str, Any]], source_filename: str = "") -> Dict[str, Any]:
    await db.nse_holidays.delete_many({})
    if rows:
        await db.nse_holidays.insert_many(rows)
    uploaded_at = datetime.now(timezone.utc).isoformat()
    await db.settings.update_one(
        {"_id": META_ID},
        {"$set": {
            "uploaded_at": uploaded_at,
            "confirmed_at": uploaded_at,
            "source_filename": source_filename,
            "row_count": len(rows),
        }},
        upsert=True,
    )
    apply_uploaded_holidays(rows)
    return {"ok": True, "rows_saved": len(rows), "uploaded_at": uploaded_at}


async def fetch_nse_holiday_rows() -> Tuple[List[Dict[str, Any]], str]:
    """Fetch NSE's latest published Equity trading-holiday year and validate it.

    NSE publishes a year list separately from the holiday endpoint. Selecting
    its latest published year avoids guessing a future URL before NSE releases it.
    """
    import httpx

    page_url = "https://www.nseindia.com/resources/exchange-communication-holidays"
    headers = {
        "Accept": "application/json,text/plain,*/*",
        "Referer": page_url,
        "User-Agent": "Mozilla/5.0 (compatible; StrikLenz/1.0)",
    }
    async with httpx.AsyncClient(timeout=20.0, headers=headers, follow_redirects=True) as client:
        page = await client.get(page_url)
        page.raise_for_status()
        years_response = await client.get("https://www.nseindia.com/api/holiday-year-list")
        years_response.raise_for_status()
        years_payload = years_response.json()
        if not isinstance(years_payload, dict) or not isinstance(years_payload.get("year"), list):
            raise ValueError("NSE holiday year-list response had an unexpected format.")
        years = [str(value) for value in years_payload["year"]]
        valid_years = [value for value in years if len(value) == 4 and value.isdigit()]
        if not valid_years:
            raise ValueError("NSE did not provide a valid published holiday year.")
        latest_year = max(valid_years)
        response = await client.get(
            "https://www.nseindia.com/api/holiday-master",
            params={"type": "trading", "year": latest_year},
        )
        response.raise_for_status()

    payload = response.json()
    source_rows = payload.get("CM") if isinstance(payload, dict) else None
    if not isinstance(source_rows, list) or not source_rows or len(source_rows) > 100:
        raise ValueError("NSE Equity holiday response was empty or had an unexpected format.")

    rows: List[Dict[str, Any]] = []
    seen = set()
    for item in source_rows:
        if not isinstance(item, dict):
            raise ValueError("NSE Equity holiday response contains an invalid row.")
        hol_date = parse_event_date(item.get("tradingDate"))
        name = str(item.get("description") or "").strip()
        if not hol_date or str(hol_date.year) != latest_year or not name:
            raise ValueError("NSE Equity holiday response contains an invalid date or name.")
        iso = hol_date.isoformat()
        if iso in seen:
            raise ValueError(f"NSE Equity holiday response contains duplicate date {iso}.")
        seen.add(iso)
        is_muhurat = "laxmi pujan" in name.casefold()
        rows.append({
            "id": str(uuid.uuid4()),
            "date": iso,
            "name": name,
            # NSE's holiday endpoint does not expose session hours; preserve the
            # app's established Muhurat defaults and let admins correct by upload.
            "session": "muhurat" if is_muhurat else None,
            "open": "13:30" if is_muhurat else None,
            "close": "14:45" if is_muhurat else None,
            "uploaded_at": datetime.now(timezone.utc).isoformat(),
        })
    rows.sort(key=lambda row: row["date"])
    return rows, latest_year


async def save_fetched_holidays(db, rows: List[Dict[str, Any]], year: str) -> Dict[str, Any]:
    """Replace only the fetched year, retaining manually uploaded other years."""
    if not rows or any(str(row.get("date", ""))[:4] != year for row in rows):
        raise ValueError("Fetched holiday rows do not match the published year.")
    existing = await fetch_holiday_rows(db)
    merged = [row for row in existing if str(row.get("date", ""))[:4] != year]
    merged.extend(rows)
    merged.sort(key=lambda row: row["date"])
    uploaded_at = datetime.now(timezone.utc).isoformat()
    source_filename = f"NSE Download: Equity trading holidays ({year})"
    # Validate upstream data fully before replacing storage; years outside the
    # refresh remain active so a new annual circular cannot erase older uploads.
    await db.nse_holidays.delete_many({})
    if merged:
        await db.nse_holidays.insert_many(merged)
    await db.settings.update_one(
        {"_id": META_ID},
        {"$set": {
            "uploaded_at": uploaded_at,
            "confirmed_at": uploaded_at,
            "source_filename": source_filename,
            "row_count": len(merged),
            "refreshed_year": year,
        }},
        upsert=True,
    )
    apply_uploaded_holidays(merged)
    return {"ok": True, "rows_saved": len(rows), "row_count": len(merged), "uploaded_at": uploaded_at, "source_filename": source_filename}


async def fetch_holiday_rows(db) -> List[Dict[str, Any]]:
    docs = await db.nse_holidays.find({}, {"_id": 0}).sort("date", 1).to_list(length=500)
    return docs or []


async def fetch_holidays_payload(db) -> Dict[str, Any]:
    rows = await fetch_holiday_rows(db)
    meta = await db.settings.find_one({"_id": META_ID}) or {}
    apply_uploaded_holidays(rows or None)
    return {
        "source": "upload" if rows else "builtin",
        "holidays": rows,
        "uploaded_at": meta.get("uploaded_at"),
        "source_filename": meta.get("source_filename"),
        "row_count": meta.get("row_count") if rows else 0,
        "today_ist": now_ist().date().isoformat(),
    }


async def load_uploaded_holidays(db) -> None:
    """Apply Mongo overlay at process start. Empty collection → built-in list."""
    try:
        rows = await fetch_holiday_rows(db)
        apply_uploaded_holidays(rows or None)
    except Exception:
        apply_uploaded_holidays(None)
