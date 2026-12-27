from __future__ import annotations

from collections.abc import Iterable
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from agent.common.source_kinds import SHELF_QUALIFIERS
from agent.common.source_kinds import Shelf
from agent.common.source_kinds import canonical_shelf_value
from agent.common.source_kinds import parse_shelf

_noted: ContextVar[dict[str, Any] | None] = ContextVar("unread_shelves_noted", default=None)

_turn_unread: ContextVar[tuple[Any, ...]] = ContextVar("turn_unread", default=())


@contextmanager
def noting_unread() -> Iterator[dict[str, Any]]:
    noted: dict[str, Any] = {}
    token = _noted.set(noted)
    try:
        yield noted
    finally:
        _noted.reset(token)


def note_unread(entry: Any) -> None:
    noted = _noted.get()
    if noted is not None:
        noted[entry.collection] = entry


def set_turn_unread(entries: Iterable[Any]) -> None:
    _turn_unread.set(tuple(entries))


def get_turn_unread() -> tuple[Any, ...]:
    return _turn_unread.get()


def turn_unread_lines(shelf: Shelf) -> list[str]:
    unread = [entry for entry in get_turn_unread() if parse_shelf(_shelf_value(entry)) is shelf]
    return [unread_note(unread)] if unread else []


def anything_unread() -> bool:
    return bool(_noted.get())


def _shelf_value(entry: Any) -> str | None:
    shelf = getattr(entry, "shelf", None)
    return canonical_shelf_value(str(getattr(shelf, "value", shelf))) if shelf else None


def on_these_shelves(entries: Iterable[Any], shelves: Iterable[str]) -> list[Any]:
    wanted = set(shelves)
    return [entry for entry in entries if _shelf_value(entry) is None or _shelf_value(entry) in wanted]


def unread_note(entries: Iterable[Any]) -> str:
    unread = list(entries)
    if not unread:
        return ""
    shelves = [parse_shelf(_shelf_value(entry)) for entry in unread]
    names = dict.fromkeys(SHELF_QUALIFIERS[shelf] if shelf else "a shelf" for shelf in shelves)
    return (
        f"INCOMPLETE: {', '.join(names)} could not be read just now, so what lies there is missing here. "
        "That is not a no: try once more, and if it fails again tell the reader which shelf could not be read."
    )


def with_unread_note(text: str, entries: Iterable[Any]) -> str:
    note = unread_note(entries)
    return f"{note}\n\n{text}" if note else text
