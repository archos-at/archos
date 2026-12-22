from __future__ import annotations

from collections.abc import Sequence
from contextvars import ContextVar
from typing import Any

from agent.common.source_kinds import Shelf
from agent.common.source_kinds import parse_shelf
from agent.knowledge.unread_shelves import set_turn_unread

_listing_shelf: ContextVar[Shelf | None] = ContextVar("listing_shelf", default=None)

_inventory_drops: ContextVar[dict[Shelf | None, int]] = ContextVar("inventory_drops", default={})

_turn_documents: ContextVar[tuple[Any, ...]] = ContextVar("turn_documents", default=())

_norm_families: ContextVar[tuple[Any, ...]] = ContextVar("norm_families", default=())


def set_inventory_drops(drops: dict[Shelf | None, int] | None) -> None:
    _inventory_drops.set({shelf: n for shelf, n in (drops or {}).items() if n > 0})


def get_inventory_drops() -> dict[Shelf | None, int]:
    return _inventory_drops.get()


def set_turn_documents(docs: Sequence[Any] | None, *, unread: Sequence[Any] = ()) -> None:
    _turn_documents.set(tuple(docs or ()))
    set_turn_unread(unread)


def get_turn_documents() -> tuple[Any, ...]:
    return _turn_documents.get()


def set_norm_families(families: Sequence[Any] | None) -> None:
    _norm_families.set(tuple(families or ()))


def get_norm_families() -> tuple[Any, ...]:
    return _norm_families.get()


def set_listing_shelf(shelf: Shelf | str | None) -> None:
    _listing_shelf.set(parse_shelf(shelf))


def get_listing_shelf() -> Shelf | None:
    return _listing_shelf.get()
