from __future__ import annotations

from contextvars import ContextVar

from agent.common.source_kinds import canonical_shelf_value

SHELVES = frozenset({"office_shelf", "project", "session", "base"})

_focused_file_name: ContextVar[str | None] = ContextVar("focused_file_name", default=None)
_focused_shelf: ContextVar[str | None] = ContextVar("focused_shelf", default=None)
_focused_document_id: ContextVar[str | None] = ContextVar("focused_document_id", default=None)


def _normalize_shelf(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    trimmed = canonical_shelf_value(value)
    return trimmed if trimmed in SHELVES else None


def set_turn_intent(
    *,
    file_name: object = None,
    shelf: object = None,
    document_id: object = None,
) -> None:
    trimmed = file_name.strip() if isinstance(file_name, str) else ""
    _focused_file_name.set(trimmed or None)
    _focused_document_id.set(document_id.strip() or None if isinstance(document_id, str) else None)
    _focused_shelf.set(_normalize_shelf(shelf))


def get_focused_file_name() -> str | None:
    return _focused_file_name.get()


def get_focused_shelf() -> str | None:
    return _focused_shelf.get()


def get_focused_document_id() -> str | None:
    return _focused_document_id.get()
