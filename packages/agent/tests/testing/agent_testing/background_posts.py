"""The agent's fire-and-forget posts, run in the test that makes them instead of in whichever test comes next."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import Executor
from concurrent.futures import Future
from typing import Any

import pytest


class Inline(Executor):
    def submit(self, fn: Callable[..., Any], /, *args: Any, **kwargs: Any) -> Future[Any]:
        future: Future[Any] = Future()
        try:
            future.set_result(fn(*args, **kwargs))
        except Exception as error:  # noqa: BLE001 - the future carries it, as a pool's does
            future.set_exception(error)
        return future


POOLS = (
    ("agent.common.citation_events", "_post_executor"),
    ("agent.common.cost_tracking", "_flush_executor"),
    ("agent.common.profiler", "_flush_executor"),
    ("agent.observability.langfuse_scores", "_executor"),
)


@pytest.fixture(autouse=True)
def background_posts_inline(monkeypatch: pytest.MonkeyPatch) -> None:
    for module, pool in POOLS:
        monkeypatch.setattr(f"{module}.{pool}", Inline())
