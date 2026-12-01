import asyncio
from types import SimpleNamespace

import pytest

from kite_quote_scheduler import KiteQuoteProxy, is_kite_rate_limited
from oi_service import KiteService
from oi_tracker import OITracker


class _NetworkException(Exception):
    pass


def test_quote_index_does_not_retry_a_rate_limited_symbol_by_token():
    class RateLimited(Exception):
        code = 429

    class _Kite:
        def __init__(self):
            self.calls = []

        def quote(self, instrument):
            self.calls.append(instrument)
            raise RateLimited("Too many requests")

    service = KiteService.__new__(KiteService)
    service.kite = _Kite()
    service.instrument_token_map = {"NIFTY 50": 256265}

    with pytest.raises(RateLimited):
        service._quote_index({"quote_symbol": "NSE:NIFTY 50"})

    assert service.kite.calls == ["NSE:NIFTY 50"]


def test_quote_index_keeps_token_fallback_for_non_rate_limit_errors():
    class _Kite:
        def __init__(self):
            self.calls = []

        def quote(self, instrument):
            self.calls.append(instrument)
            if instrument == "NSE:NIFTY 50":
                raise _NetworkException("temporary network failure")
            return {"256265": {"last_price": 25000, "ohlc": {"close": 24900}}}

    service = KiteService.__new__(KiteService)
    service.kite = _Kite()
    service.instrument_token_map = {"NIFTY 50": 256265}

    key, ltp, ohlc = service._quote_index({"quote_symbol": "NSE:NIFTY 50"})

    assert (key, ltp, ohlc) == (
        "NSE:NIFTY 50",
        25000.0,
        {"close": 24900},
    )
    assert service.kite.calls == ["NSE:NIFTY 50", 256265]


@pytest.mark.asyncio
async def test_quote_proxy_uses_async_requester_and_delegates_non_quote_calls():
    calls = []

    class _Kite:
        api_key = "publisher-key"

        def profile(self):
            return {"user_id": "TEST"}

    async def requester(api_key, client, *args, **kwargs):
        calls.append((api_key, client, args, kwargs))
        return {"NSE:NIFTY 50": {"last_price": 25000}}

    client = _Kite()
    proxy = KiteQuoteProxy(
        client,
        client.api_key,
        requester,
        asyncio.get_running_loop(),
    )
    result = await asyncio.to_thread(proxy.quote, ["NSE:NIFTY 50"])

    assert result == {"NSE:NIFTY 50": {"last_price": 25000}}
    assert calls == [
        ("publisher-key", client, (["NSE:NIFTY 50"],), {})
    ]
    assert proxy.profile() == {"user_id": "TEST"}


@pytest.mark.asyncio
async def test_tracker_attaches_shared_quote_scheduler_to_publisher_client():
    tracker = OITracker(db=None)
    client = SimpleNamespace(api_key="publisher-key")
    service = SimpleNamespace(kite=client)
    tracker.kite_service = service

    async def requester(_api_key, _client, *_args, **_kwargs):
        return {}

    tracker.set_kite_quote_requester(requester)

    assert isinstance(service.kite, KiteQuoteProxy)
    assert service.kite.original_client is client


def test_rate_limit_detection_matches_kite_exception_shapes():
    class StatusCodeRateLimit(Exception):
        status_code = "429"

    class NetworkException(Exception):
        pass

    assert is_kite_rate_limited(StatusCodeRateLimit("limited"))
    assert is_kite_rate_limited(NetworkException("Too Many Requests"))
    assert not is_kite_rate_limited(_NetworkException("connection reset"))
