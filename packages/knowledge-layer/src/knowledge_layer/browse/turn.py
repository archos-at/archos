from __future__ import annotations

import asyncio
import logging
from collections.abc import Iterable
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from typing import Any

from agent.common.source_kinds import canonical_shelf_value
from nat.plugin_api import Context

from .rows import KNOWN_SHELVES
from .rows import USER_SHELVES
from .rows import FileRow
from .rows import file_rows

logger = logging.getLogger("knowledge_layer.browse.tool")


def _session_collection() -> str | None:
    try:
        ctx = Context.get()
        return ctx.conversation_id if ctx else None
    except Exception:  # noqa: BLE001 — no context is a valid standalone run
        return None


def _scope_entries(search_config: Any) -> list[Any]:
    from knowledge_layer.search import resolve_base_collection
    from knowledge_layer.search import scoped_collections_for_site

    return list(
        scoped_collections_for_site(search_config, _session_collection(), resolve_base_collection(search_config))
    )


def _entry_shelf(entry: Any) -> str | None:
    shelf = getattr(entry, "shelf", None)
    return canonical_shelf_value(str(getattr(shelf, "value", shelf))) if shelf else None


async def _readable_rows(search_config: Any) -> list[FileRow]:
    from agent.knowledge.restricted_use import without_restricted
    from agent.knowledge.turn_inventory import get_turn_documents
    from agent.knowledge.unread_shelves import get_turn_unread

    bound = get_turn_documents()
    if bound:
        return await asyncio.to_thread(file_rows, bound) + await listed_rows(without_restricted(get_turn_unread()))
    return await listed_rows(without_restricted(_scope_entries(search_config)))


def own_shelf_entries(search_config: Any) -> list[Any]:
    from agent.knowledge.restricted_collections import is_personal_shelf_collection
    from agent.knowledge.restricted_use import current_restricted_use
    from agent.knowledge.restricted_use import reads_without_a_chat

    use = current_restricted_use()
    return [
        entry
        for entry in _scope_entries(search_config)
        if is_personal_shelf_collection(entry.collection)
        and (use.allows(entry.collection) if use is not None else reads_without_a_chat(entry.collection))
    ]


async def personal_shelf_rows(search_config: Any) -> list[FileRow] | None:
    from agent.knowledge.restricted_use import note_collections_read

    entries = own_shelf_entries(search_config)
    if not entries:
        return None
    note_collections_read(entry.collection for entry in entries)
    return [replace(row, shelf="personal") for row in await listed_rows(entries)]


async def listed_rows(entries: Sequence[Any]) -> list[FileRow]:
    from agent.knowledge import get_available_documents_async
    from agent.knowledge.unread_shelves import note_unread

    listings = await asyncio.gather(
        *(get_available_documents_async(entry.collection) for entry in entries), return_exceptions=True
    )
    rows: list[dict[str, Any]] = []
    for entry, docs in zip(entries, listings, strict=True):
        if isinstance(docs, BaseException):
            logger.warning("list_files: no rows for %s: %s", entry.collection, docs)
            note_unread(entry)
            continue
        for doc in docs:
            data = doc.model_dump() if hasattr(doc, "model_dump") else dict(doc)
            rows.append({**data, "collection": entry.collection, "shelf": _entry_shelf(entry)})
    return await asyncio.to_thread(file_rows, rows)


@dataclass(frozen=True)
class TurnRows:
    rows: list[FileRow]
    own_shelves: tuple[str, ...]


def with_own_shelves(rows: Sequence[FileRow]) -> TurnRows:
    listed = (*USER_SHELVES, "personal") if any(row.shelf == "personal" for row in rows) else USER_SHELVES
    return TurnRows(list(rows), listed)


def unread_here(
    unread: Iterable[Any], shelf: str | None, *, default_shelves: Sequence[str] = KNOWN_SHELVES
) -> list[Any]:
    from agent.knowledge.unread_shelves import on_these_shelves

    asked = canonical_shelf_value(shelf.strip().lower()) if shelf else None
    return on_these_shelves(unread, (asked,) if asked else default_shelves)


PERSONAL_SHELF_CLOSED = (
    "Meine Ablage is not read in this conversation: it is the user's own shelf, drawn on only in their own "
    "chats outside a project. That says nothing about what lies there."
)
