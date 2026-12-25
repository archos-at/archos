from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.clause_labels import shown_clause
from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call
from agent.common.quoted_lines import one_line

from .fetch import _fetch_all
from .models import PassageTarget
from .outline import _MAX_OUTLINE_CHUNKS
from .outline import _clause_of
from .outline import _clause_sort_key
from .ranges import _MAX_READ_CHARS
from .ranges import _PASSAGE_FRAME_CHARS
from .ranges import _SHARED_HEADER_CHARS
from .ranges import _page_span
from .ranges import _within_budget

logger = logging.getLogger("knowledge_layer.read_passage.tool")

_NUMBERED = re.compile(r"^\d+(?:\.\d+)*$")

_MAX_UNREAD_LISTED = 20

_PAGES_HINTED = 4


@dataclass(frozen=True)
class Subtree:
    chunks: list[Any]
    trailer: str


def _descends(chunk: Any, clause: str) -> bool:
    return _clause_of(chunk).startswith(f"{clause}.")


def _pages(chunks: Sequence[Any]) -> list[int]:
    return [page for chunk in chunks if (span := _page_span(chunk)) is not None for page in span]


def _subtree_filters(first: int):
    def filters(target: PassageTarget) -> dict[str, Any]:
        return {"$and": [target.selector, {"reading_order": {"$gte": first}}]}

    return filters


def _in_budget(heads: Sequence[Any], below: Sequence[Any]) -> list[Any]:
    size = _SHARED_HEADER_CHARS + sum(len(chunk.content) + _PASSAGE_FRAME_CHARS for chunk in heads)
    kept: list[Any] = []
    for chunk in below:
        size += len(chunk.content) + _PASSAGE_FRAME_CHARS
        if size > _MAX_READ_CHARS:
            break
        kept.append(chunk)
    return kept


async def with_subclauses(
    targets: list[PassageTarget],
    document: str,
    clause: str | None,
    found: list[Any],
    query: str,
    *,
    page: int | None = None,
) -> Subtree:
    heads, cut = _within_budget(sorted(found, key=_clause_sort_key), _MAX_READ_CHARS)
    pages = _pages(heads)
    if cut:
        return Subtree(heads, _cut_trailer(document, clause, page, len(found) - len(heads), pages))
    if clause is None or not _NUMBERED.match(clause) or not pages:
        return Subtree(heads, "")
    fetched = await _fetch_all(targets, _subtree_filters(min(pages)), query, _MAX_OUTLINE_CHUNKS)
    if fetched.failures:
        logger.warning("read_passage: the sub-Punkte of %r did not load", query, exc_info=fetched.failures[0])
    held = {chunk.chunk_id for chunk in heads}
    below = sorted(
        (chunk for chunk in fetched.chunks if _descends(chunk, clause) and chunk.chunk_id not in held),
        key=_clause_sort_key,
    )
    kept = _in_budget(heads, below)
    shown = {chunk.chunk_id for chunk in kept}
    unread = list(dict.fromkeys(_clause_of(chunk) for chunk in below if chunk.chunk_id not in shown))
    last = max(fetched.chunks, key=_clause_sort_key, default=None)
    capped = len(fetched.chunks) >= _MAX_OUTLINE_CHUNKS and last is not None and _descends(last, clause)
    chunks = sorted([*heads, *kept], key=_clause_sort_key)
    return Subtree(chunks, _subtree_trailer(document, clause, unread, capped or bool(fetched.failures), _pages(chunks)))


def _cut_trailer(document: str, clause: str | None, page: int | None, left: int, pages: list[int]) -> str:
    place = f"Page {page}" if clause is None else f"Clause {one_line(shown_clause(clause))}"
    line = f"{place} goes on past the answer budget; {left} more passage{'' if left == 1 else 's'} not shown."
    if clause is None:
        return f"{line}\nRead on: {door_call(PASSAGE_READ, document=document, pages=str(page))}"
    return f"{line}\n{_read_on(document, pages)}" if pages else line


def _read_on(document: str, pages: list[int]) -> str:
    after = max(pages)
    return f"Read on: {door_call(PASSAGE_READ, document=document, pages=f'{after}-{after + _PAGES_HINTED}')}"


def _subtree_trailer(document: str, clause: str, unread: list[str], incomplete: bool, pages: list[int]) -> str:
    lines = []
    if unread:
        listed = ", ".join(unread[:_MAX_UNREAD_LISTED])
        more = f" and {len(unread) - _MAX_UNREAD_LISTED} more" if len(unread) > _MAX_UNREAD_LISTED else ""
        lines.append(
            f"Clause {clause} goes on past the answer budget; not shown: {listed}{more}.\n"
            f"Next: {door_call(PASSAGE_READ, document=document, clause=unread[0])}"
        )
    if incomplete:
        lines.append(f"Clause {clause} may have more below it than shown.\n{_read_on(document, pages)}")
    return "\n".join(lines)
