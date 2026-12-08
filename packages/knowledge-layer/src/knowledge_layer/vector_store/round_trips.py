from __future__ import annotations

import time
from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

_open: ContextVar[tuple[list[tuple[str, float]], ...]] = ContextVar("qdrant_round_trips", default=())


@contextmanager
def counted_round_trips() -> Iterator[list[tuple[str, float]]]:
    calls: list[tuple[str, float]] = []
    token = _open.set((*_open.get(), calls))
    try:
        yield calls
    finally:
        _open.reset(token)


def round_trip_summary(calls: list[tuple[str, float]]) -> dict[str, Any]:
    if not calls:
        return {}
    return {
        "qdrant_calls": len(calls),
        "qdrant_ms": round(sum(ms for _, ms in calls), 1),
        "qdrant_by_call": dict(Counter(name for name, _ in calls)),
        "qdrant_slowest_ms": round(max(ms for _, ms in calls), 1),
    }


class TimedClient:
    def __init__(self, client: Any) -> None:
        self._client = client

    def __getattr__(self, name: str) -> Any:
        attribute = getattr(self._client, name)
        if name.startswith("_") or not callable(attribute):
            return attribute

        def timed(*args: Any, **kwargs: Any) -> Any:
            started = time.perf_counter()
            try:
                return attribute(*args, **kwargs)
            finally:
                elapsed = 1000 * (time.perf_counter() - started)
                for calls in _open.get():
                    calls.append((name, elapsed))

        return timed
