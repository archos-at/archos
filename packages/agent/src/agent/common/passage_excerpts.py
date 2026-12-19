from __future__ import annotations

from collections.abc import Iterator
from collections.abc import Sequence
from contextlib import contextmanager
from contextvars import ContextVar

MAX_EXCERPTS = 50

TEXT_BUDGET_CHARS = 34_000

_asked: ContextVar[int | None] = ContextVar("passage_excerpts", default=None)


@contextmanager
def printing_excerpts(count: int | None) -> Iterator[None]:
    token = _asked.set(None if count is None else min(max(count, 0), MAX_EXCERPTS))
    try:
        yield
    finally:
        _asked.reset(token)


@contextmanager
def places_only_unless_asked(when: bool) -> Iterator[None]:
    with printing_excerpts(0 if when and _asked.get() is None else _asked.get()):
        yield


def excerpts_of(hits: int) -> int:
    asked = _asked.get()
    return hits if asked is None else min(asked, hits)


def fitted(quotes: Sequence[str], budget: int = TEXT_BUDGET_CHARS) -> list[str]:
    room = _room_each([len(quote) for quote in quotes], budget)
    return [_cut(quote, room) for quote in quotes]


def _room_each(sizes: Sequence[int], budget: int) -> int:
    left, waiting = budget, sorted(sizes)
    while waiting and waiting[0] * len(waiting) <= left:
        left -= waiting.pop(0)
    return left // len(waiting) if waiting else max(sizes, default=0)


def _cut(quote: str, room: int) -> str:
    if len(quote) <= room:
        return quote
    whole_lines = quote[: room + 1].rsplit("\n", 1)[0]
    kept = whole_lines if 2 * len(whole_lines) > room and len(whole_lines) <= room else quote[:room].rstrip()
    return f"{kept}\n(cut to fit: {len(kept)} of {len(quote)} characters shown)"
