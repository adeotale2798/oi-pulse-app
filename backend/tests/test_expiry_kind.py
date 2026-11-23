from datetime import date, datetime

import pytest

from expiry_kind import (
    annotate_expiries,
    expiry_tag,
    is_monthly_expiry,
    last_weekday_of_month,
    monthly_expiry_date,
    monthly_expiry_weekday,
)


def test_nifty_aug_2026_monthly_is_last_tuesday():
    assert last_weekday_of_month(2026, 8, 1) == date(2026, 8, 25)
    assert is_monthly_expiry("2026-08-25", "NIFTY")
    assert expiry_tag("2026-08-25", "NIFTY") == "M"
    assert expiry_tag("2026-09-01", "NIFTY") == "W"
    assert expiry_tag("2026-08-27", "NIFTY") == "W"


def test_sensex_aug_2026_monthly_is_last_thursday():
    assert is_monthly_expiry("2026-08-27", "SENSEX")
    assert expiry_tag("2026-08-27", "SENSEX") == "M"
    assert expiry_tag("2026-08-25", "SENSEX") == "W"


def test_banknifty_follows_last_tuesday():
    assert expiry_tag("2026-08-25", "BANKNIFTY") == "M"
    assert expiry_tag("2026-09-01", "BANKNIFTY") == "W"


def test_nifty_monthly_expiry_moves_to_previous_session_before_holiday():
    assert monthly_expiry_date(2026, 11, "NIFTY") == date(2026, 11, 23)
    assert is_monthly_expiry("2026-11-23", "NIFTY")
    assert expiry_tag("2026-11-23", "NIFTY") == "M"
    assert expiry_tag("2026-11-24", "NIFTY") == "W"


def test_annotate_mixed_list():
    meta = annotate_expiries(
        ["2026-08-25", "2026-09-01", "2026-09-08"],
        "NIFTY",
        today=date(2026, 8, 25),
    )
    assert [m["tag"] for m in meta] == ["M", "W", "W"]
    sensex = annotate_expiries(["2026-08-25", "2026-08-27"], "SENSEX", today=date(2026, 8, 25))
    assert [m["tag"] for m in sensex] == ["W", "M"]


def test_expiry_helpers_handle_datetime_invalid_values_and_bse_weekday():
    assert is_monthly_expiry(datetime(2026, 8, 25, 12, 0), "NIFTY")
    assert not is_monthly_expiry("not-a-date", "NIFTY")
    assert monthly_expiry_weekday("BANKEX") == 3
    assert annotate_expiries(["not-a-date"], "NIFTY", today=date(2026, 8, 25)) == []
    assert annotate_expiries(None, "NIFTY", today=date(2026, 8, 25)) == []


@pytest.mark.parametrize("index", ["SENSEX", "BANKEX", "MCX"])
def test_non_nse_expiries_follow_thursday(index):
    assert monthly_expiry_weekday(index) == 3
