from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.change_marks import EARLIER_EDITION
from agent.common.change_marks import stored_against
from agent.common.change_marks import stored_marks
from agent.common.quoted_lines import named

from .fetch import _fetch_all
from .models import PassageTarget
from .outline import _clause_of
from .outline import _whole_document_filters
from .ranges import _range_order
from .ranges import _without_overlap

_MAX_CHANGE_CHUNKS = 600

_GAP = "\n[…]\n"


@dataclass(frozen=True)
class Changed:
    chunks: list[Any]
    against: str | None
    unread: list[Any]
    failures: list[BaseException]


async def changed(targets: list[PassageTarget], clause: str | None, query: str) -> Changed:
    fetched = await _fetch_all(targets, _whole_document_filters, query, _MAX_CHANGE_CHUNKS)
    scope = [chunk for chunk in fetched.chunks if _within(chunk, clause)]
    read = [chunk for chunk in scope if stored_marks(chunk.metadata) is not None]
    marked = [chunk for chunk in fetched.chunks if stored_marks(chunk.metadata) is not None]
    against = stored_against(marked[0].metadata) if marked else None
    runs = [only for chunk in _without_overlap(_range_order(read)) if (only := _runs_only(chunk)) is not None]
    unread = [chunk for chunk in scope if stored_marks(chunk.metadata) is None] if marked else []
    return Changed(chunks=runs, against=against, unread=unread, failures=fetched.failures)


def _within(chunk: Any, clause: str | None) -> bool:
    if not clause:
        return True
    names = {_clause_of(chunk), *map(str, (chunk.metadata or {}).get("clause_ids") or [])}
    return any(name == clause or name.startswith(f"{clause}.") for name in names)


def _runs_only(chunk: Any) -> Any | None:
    text = chunk.content or ""
    content, marks = "", []
    for mark in sorted(stored_marks(chunk.metadata) or (), key=lambda mark: mark.start):
        run = text[mark.start : mark.end].strip()
        if not run:
            continue
        content += _GAP if content else ""
        marks.append({"start": len(content), "end": len(content) + len(run), "kind": mark.kind})
        content += run
    if not marks:
        return None
    return chunk.model_copy(update={"content": content, "metadata": {**chunk.metadata, "change_marks": marks}})


def unmarked_message(document: str, clause: str | None, against: str | None) -> str:
    if against is None:
        return (
            f"{named(document)} carries no change marks: only a change list whose PDF states which colour marks "
            "a change in content and which an editorial one has them, and one read before marks were kept has "
            "them once it is read again."
        )
    where = f"Punkt {clause} of {named(document)}" if clause else named(document)
    return f"No change is marked in {where}: its text is unchanged against {against or EARLIER_EDITION}."


def changes_trailer(unread: Sequence[Any]) -> str:
    if not unread:
        return ""
    pages = sorted({chunk.page_number for chunk in unread if chunk.page_number})
    listed = ", ".join(f"p.{page}" for page in pages)
    return (
        f"Not read for marks: {len(unread)} table passage(s) ({listed}); the colours in a table are not kept, "
        "so read those tables and compare them with the edition before."
    )
