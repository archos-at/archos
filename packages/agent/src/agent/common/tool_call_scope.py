from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass


@dataclass
class _ToolCall:
    call_id: str
    keys_taken: int = 0


_call: ContextVar[_ToolCall | None] = ContextVar("tool_call", default=None)


@contextmanager
def tool_call_scope(call_id: str | None) -> Iterator[None]:
    token = _call.set(_ToolCall(call_id) if call_id else None)
    try:
        yield
    finally:
        _call.reset(token)


def next_call_key() -> str | None:
    call = _call.get()
    if call is None:
        return None
    call.keys_taken += 1
    return f"{call.call_id}:{call.keys_taken}"
