from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Iterator
from contextvars import ContextVar
from typing import Any

from knowledge_layer.vector_store import counted_round_trips
from knowledge_layer.vector_store import round_trip_summary

logger = logging.getLogger(__name__)

_open: ContextVar[tuple[tuple[dict[str, Any], float], ...]] = ContextVar("search_steps", default=())


def note(**facts: Any) -> None:
    steps = _open.get()
    if steps:
        steps[-1][0].update(facts)


def since_open_ms() -> float | None:
    steps = _open.get()
    return round(1000 * (time.time() - steps[-1][1]), 1) if steps else None


@contextlib.contextmanager
def search_step(name: str, **facts: Any) -> Iterator[dict[str, Any]]:
    started = time.time()
    outcome: dict[str, Any] = {}
    status = "ok"
    token = _open.set((*_open.get(), (outcome, started)))
    try:
        with counted_round_trips() as calls:
            yield outcome
    except asyncio.CancelledError, GeneratorExit:
        status = "cancelled"
        raise
    except BaseException as exc:
        status = "error"
        outcome["error"] = type(exc).__name__
        raise
    finally:
        _open.reset(token)
        ended = time.time()
        body = {"outcome": status, **outcome, **round_trip_summary(calls), "ms": round(1000 * (ended - started), 1)}
        _emit(name, facts, body, started, ended, failed=outcome.get("error") if status == "error" else None)


def _emit(name: str, facts: dict[str, Any], body: dict[str, Any], started: float, ended: float, failed: Any) -> None:
    try:
        from agent.observability.direct_trace import record_step
        from agent.observability.retrieval_trace import emit_step_span

        if not record_step(name, facts, body, started_at=started, ended_at=ended, failed=failed):
            emit_step_span(name, facts, body, started_at=started, ended_at=ended)
    except Exception:  # noqa: BLE001 - a step's span is worth less than the search
        logger.debug("Search step %s not traced", name, exc_info=True)
