"""Kite REST rate-limit error detection helpers."""

from __future__ import annotations


def is_kite_rate_limited(exc: BaseException) -> bool:
    status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if str(status_code) == "429":
        return True
    return (
        type(exc).__name__.casefold() == "networkexception"
        and "too many requests" in str(exc).casefold()
    )
