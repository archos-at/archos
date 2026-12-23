from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

_may_wait: ContextVar[bool] = ContextVar("call_may_wait", default=False)


@contextmanager
def letting_calls_wait(allowed: bool) -> Iterator[None]:  # noqa: FBT001 - the one thing it sets
    token = _may_wait.set(allowed)
    try:
        yield
    finally:
        _may_wait.reset(token)


def call_may_wait() -> bool:
    return _may_wait.get()
