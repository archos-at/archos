from __future__ import annotations

import contextvars
import functools
import inspect
import time
from collections.abc import Callable
from contextlib import ExitStack
from contextlib import contextmanager
from dataclasses import dataclass
from dataclasses import field
from typing import Any


@dataclass
class Trace:
    intervals: dict[str, list[tuple[float, float]]] = field(default_factory=dict)
    final: list[Any] | None = None
    pool: list[Any] | None = None
    coverage_gap: bool = False

    def add(self, stage: str, started: float, ended: float) -> None:
        self.intervals.setdefault(stage, []).append((started, ended))

    def milliseconds(self) -> dict[str, float]:
        return {stage: round(1000 * _covered(spans), 1) for stage, spans in self.intervals.items()}


def _covered(spans: list[tuple[float, float]]) -> float:
    total, reach = 0.0, float("-inf")
    for started, ended in sorted(spans):
        if ended <= reach:
            continue
        total += ended - max(started, reach)
        reach = ended
    return total


CURRENT: contextvars.ContextVar[Trace | None] = contextvars.ContextVar("search_eval_trace", default=None)


def _timed(stage: str, original: Callable[..., Any]) -> Callable[..., Any]:
    if inspect.iscoroutinefunction(original):

        @functools.wraps(original)
        async def timed_async(*args: Any, **kwargs: Any) -> Any:
            trace, started = CURRENT.get(), time.perf_counter()
            try:
                return await original(*args, **kwargs)
            finally:
                if trace is not None:
                    trace.add(stage, started, time.perf_counter())

        return timed_async

    @functools.wraps(original)
    def timed(*args: Any, **kwargs: Any) -> Any:
        trace, started = CURRENT.get(), time.perf_counter()
        try:
            return original(*args, **kwargs)
        finally:
            if trace is not None:
                trace.add(stage, started, time.perf_counter())

    return timed


@contextmanager
def _patched(owner: Any, name: str, replacement: Any):
    original = getattr(owner, name)
    setattr(owner, name, replacement)
    try:
        yield original
    finally:
        setattr(owner, name, original)


def _capture_pool(original: Callable[..., Any]) -> Callable[..., Any]:
    @functools.wraps(original)
    async def reranked(search: Any, chunks: Any) -> Any:
        trace = CURRENT.get()
        if trace is not None:
            trace.pool = list(chunks)
        return await original(search, chunks)

    return reranked


def _capture_final(original: Callable[..., Any]) -> Callable[..., Any]:
    @functools.wraps(original)
    def emit(search: Any, merged: Any, overview: Any, coverage: Any) -> None:
        trace = CURRENT.get()
        if trace is not None:
            trace.final = list(merged.chunks)
            trace.coverage_gap = coverage is not None
        return original(search, merged, overview, coverage)

    return emit


@contextmanager
def instrumented():
    from knowledge_layer import vector_store
    from knowledge_layer.search import results
    from knowledge_layer.search import span
    from knowledge_layer.search.ranked_search import RankedSearch
    from knowledge_layer.search.retriever import LlamaIndexRetriever

    timed_methods = [
        (LlamaIndexRetriever, "_embed_query_cached", "embed"),
        (LlamaIndexRetriever, "_lexical_inputs", "lexical_terms"),
        (vector_store, "search_chunks", "qdrant"),
        (RankedSearch, "_first_retrieval", "first_retrieval"),
        (RankedSearch, "_judged", "judge"),
        (RankedSearch, "_requery", "requery"),
        (results, "coverage_gap", "coverage_check"),
        (RankedSearch, "_rendered", "render"),
    ]
    with ExitStack() as stack:
        for owner, name, stage in timed_methods:
            stack.enter_context(_patched(owner, name, _timed(stage, getattr(owner, name))))
        rerank = _timed("rerank", RankedSearch._reranked)
        stack.enter_context(_patched(RankedSearch, "_reranked", _capture_pool(rerank)))
        stack.enter_context(_patched(span, "emit", _capture_final(span.emit)))
        yield
