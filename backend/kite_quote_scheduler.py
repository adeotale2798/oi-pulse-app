"""Synchronous bridge for publisher quote calls into the shared Kite request queue."""

from __future__ import annotations

import asyncio
import threading
from concurrent.futures import TimeoutError as FutureTimeoutError
from typing import Any, Awaitable, Callable

KITE_PUBLISHER_QUOTE_TIMEOUT_SECONDS = 12.0

QuoteRequester = Callable[..., Awaitable[Any]]


def is_kite_rate_limited(exc: BaseException) -> bool:
    status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if str(status_code) == "429":
        return True
    return (
        type(exc).__name__.casefold() == "networkexception"
        and "too many requests" in str(exc).casefold()
    )


class KiteQuoteProxy:
    """Route only REST quote calls through the app's per-API-key async queue."""

    def __init__(
        self,
        client: Any,
        api_key: str,
        requester: QuoteRequester,
        loop: asyncio.AbstractEventLoop,
    ) -> None:
        object.__setattr__(self, "_client", client)
        object.__setattr__(self, "_api_key", api_key)
        object.__setattr__(self, "_requester", requester)
        object.__setattr__(self, "_loop", loop)
        object.__setattr__(self, "_loop_thread_id", threading.get_ident())

    @property
    def original_client(self) -> Any:
        return self._client

    def __getattr__(self, name: str) -> Any:
        return getattr(self._client, name)

    def __setattr__(self, name: str, value: Any) -> None:
        if name.startswith("_"):
            object.__setattr__(self, name, value)
        else:
            setattr(self._client, name, value)

    def quote(self, *args: Any, **kwargs: Any) -> Any:
        if threading.get_ident() == self._loop_thread_id:
            raise RuntimeError(
                "Kite quote calls must run outside the scheduler event-loop thread"
            )
        if not self._loop.is_running():
            raise RuntimeError("Shared Kite quote scheduler is not running")

        future = asyncio.run_coroutine_threadsafe(
            self._requester(self._api_key, self._client, *args, **kwargs),
            self._loop,
        )
        try:
            return future.result(timeout=KITE_PUBLISHER_QUOTE_TIMEOUT_SECONDS)
        except FutureTimeoutError as exc:
            future.cancel()
            raise TimeoutError(
                "Kite quote exceeded the shared request-queue wait limit"
            ) from exc
