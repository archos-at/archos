from __future__ import annotations

import threading
import time

from opentelemetry import metrics
from starlette.types import ASGIApp
from starlette.types import Receive
from starlette.types import Scope
from starlette.types import Send

IN_FLIGHT = "grid.http.requests_in_flight"
REQUEST_SECONDS = "grid.http.request_seconds"

KIND_REQUEST = "request"

_SKIPPED_EXACT = frozenset({"/health", "/openapi.json"})
_SKIPPED_PREFIXES = ("/docs", "/redoc")

_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60)


class _Instruments:
    def __init__(self, meter: metrics.Meter) -> None:
        self.in_flight = meter.create_up_down_counter(IN_FLIGHT, description="HTTP requests in flight, by role")
        self.request_seconds = meter.create_histogram(
            REQUEST_SECONDS,
            unit="s",
            description="Seconds an HTTP request took to finish",
            explicit_bucket_boundaries_advisory=_BUCKETS,
        )


_instruments: _Instruments | None = None
_instruments_lock = threading.Lock()


def instruments() -> _Instruments:
    global _instruments
    with _instruments_lock:
        if _instruments is None:
            _instruments = _Instruments(metrics.get_meter("agent_host.inflight"))
        return _instruments


def _is_counted(scope: Scope) -> bool:
    path = scope.get("path", "")
    return scope.get("type") == "http" and path not in _SKIPPED_EXACT and not path.startswith(_SKIPPED_PREFIXES)


class InFlightMiddleware:
    def __init__(self, app: ASGIApp, *, role: str) -> None:
        self.app = app
        self._role = role

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if not _is_counted(scope):
            await self.app(scope, receive, send)
            return

        meters = instruments()
        attributes = {"role": self._role, "kind": KIND_REQUEST}
        started = time.monotonic()
        meters.in_flight.add(1, attributes)
        try:
            await self.app(scope, receive, send)
        finally:
            meters.in_flight.add(-1, attributes)
            meters.request_seconds.record(time.monotonic() - started, attributes)
