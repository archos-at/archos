from __future__ import annotations

from contextvars import ContextVar
from contextvars import Token

_pages: ContextVar[dict[str, str] | None] = ContextVar("turn_pages", default=None)


def begin_turn_pages() -> Token:
    return _pages.set({})


def end_turn_pages(token: Token) -> None:
    _pages.reset(token)


def turn_pages() -> dict[str, str]:
    held = _pages.get()
    return {} if held is None else held
