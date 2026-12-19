from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.change_marks import stored_against
from agent.common.change_marks import stored_marks
from agent.common.clause_labels import shown_clause
from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call

from .change_summary import MAX_QUOTED_RUNS
from .change_summary import what_changed
from .fetch import _fetch_all
from .models import PassageTarget
from .outline import _addresses
from .ranges import _passage_filters
from .targets import _document_id
from .targets import _documents_in

logger = logging.getLogger("knowledge_layer.read_passage.tool")

_CHANGE_LIST_PREFIX = re.compile(r"^änderungen zu\s+", re.IGNORECASE)
_NOT_WORD = re.compile(r"\W+")
_MAX_CLAUSE_CHUNKS = 40


async def changed_here(targets: Sequence[PassageTarget], clause: str | None) -> str:
    from agent.common.source_kinds import Shelf

    if not clause:
        return ""
    for target in (target for target in targets if target.shelf == str(Shelf.BASE)):
        listed = change_list_of(target, await _documents_in(target.collection))
        if listed is not None:
            return await _changed_line(listed, clause)
    return ""


def change_list_of(target: PassageTarget, rows: Sequence[Any]) -> PassageTarget | None:
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    edition = _key(_title(target.file_name, target.title))
    if not edition or is_change_doc_class(_doc_class(target.file_name, None)):
        return None
    for row in rows:
        file_name = str(getattr(row, "file_name", "") or "")
        title = _title(file_name, getattr(row, "display_title", None))
        listing = _CHANGE_LIST_PREFIX.match(title)
        if listing and is_change_doc_class(_doc_class(file_name, row)) and _key(title[listing.end() :]) == edition:
            return PassageTarget(
                target.collection,
                file_name,
                target.shelf,
                document_id=_document_id(row),
                title=title,
            )
    return None


@dataclass(frozen=True)
class _Marked:
    against: str
    said: str
    call: str


async def _changed_line(listed: PassageTarget, clause: str) -> str:
    marked = await _marked(listed, clause, MAX_QUOTED_RUNS)
    if marked is None:
        return ""
    return f"Changed against {marked.against}: {marked.said}. The change list marks each change: {marked.call}"


async def changed_among(chunks: Sequence[Any], shown: int) -> str:
    from agent.common.source_kinds import Shelf

    wanted: dict[tuple[str, str, str], None] = {}
    for chunk in chunks[:shown]:
        metadata = getattr(chunk, "metadata", None) or {}
        clause, collection = str(metadata.get("clause_id") or ""), str(metadata.get("collection") or "")
        if clause and collection and metadata.get("shelf") == str(Shelf.BASE):
            wanted.setdefault((collection, str(getattr(chunk, "file_name", "") or ""), clause))
    collections = list(dict.fromkeys(collection for collection, _file, _clause in wanted))
    listings = dict(zip(collections, await asyncio.gather(*map(_documents_in, collections)), strict=True))
    lines = await asyncio.gather(*(_changed_hit(listings[at[0]], *at) for at in wanted))
    return "\n".join(line for line in lines if line)


async def _changed_hit(rows: Sequence[Any], collection: str, file_name: str, clause: str) -> str:
    from agent.common.quoted_lines import named

    row = next((row for row in rows if getattr(row, "file_name", None) == file_name), None)
    title = _title(file_name, getattr(row, "display_title", None))
    listed = change_list_of(PassageTarget(collection, file_name, None, title=title), rows)
    marked = await _marked(listed, clause, 1) if listed is not None else None
    if marked is None:
        return ""
    head = f"{shown_clause(clause)} of {named(title)} changed against {marked.against}"
    return f"{head}: {marked.said}. Marked: {marked.call}"


async def _marked(listed: PassageTarget, clause: str, quoted: int) -> _Marked | None:
    fetched = await _fetch_all(
        [listed], lambda target: _passage_filters(target, clause, None), f"changes in {clause}", _MAX_CLAUSE_CHUNKS
    )
    if fetched.failures:
        logger.warning("The change list %s was not read for %s", listed.file_name, clause, exc_info=fetched.failures[0])
    chunks = [chunk for chunk in fetched.chunks if _addresses(chunk, clause, None)]
    said = what_changed(chunks, quoted)
    if not said:
        return None
    against = next(stored_against(chunk.metadata) for chunk in chunks if stored_marks(chunk.metadata) is not None)
    document = listed.document_id or listed.title or listed.file_name
    return _Marked(against, said, door_call(PASSAGE_READ, document=document, clause=clause, changes=True))


def _title(file_name: str, stored: Any) -> str:
    from agent.common.norm_registry import guess_display_title

    return str(stored or "").strip() or guess_display_title(file_name) or ""


def _doc_class(file_name: str, row: Any) -> str:
    from agent.common.norm_registry import guess_doc_class

    return str(getattr(row, "doc_class", "") or "") or guess_doc_class(file_name)


def _key(title: str) -> str:
    return _NOT_WORD.sub(" ", title.casefold()).strip()
