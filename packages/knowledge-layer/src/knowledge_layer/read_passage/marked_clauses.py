from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.change_marks import CONTENT
from agent.common.change_marks import EARLIER_EDITION
from agent.common.change_marks import ChangeMark
from agent.common.change_marks import stored_against
from agent.common.change_marks import stored_marks
from agent.common.change_marks import unread_for_marks

from .fetch import _fetch_all
from .models import PassageTarget
from .outline import _clause_number
from .outline import _clause_of
from .outline import _whole_document_filters

logger = logging.getLogger("knowledge_layer.read_passage.tool")

MAX_CHANGE_CHUNKS = 600


@dataclass(frozen=True)
class MarkedClauses:
    document: str
    title: str
    against: str
    new: tuple[str, ...]
    within_new: tuple[tuple[str, int], ...]
    changed: tuple[str, ...]
    editorial: tuple[str, ...]
    unread: int
    read: int = 0

    @property
    def complete(self) -> bool:
        return self.read < MAX_CHANGE_CHUNKS

    def compares(self, other_title: str) -> bool:
        return self.against != EARLIER_EDITION and self.against.casefold() in other_title.casefold()


def _runs(chunk: Any) -> list[ChangeMark]:
    text = getattr(chunk, "content", None) or ""
    return [mark for mark in stored_marks(chunk.metadata) or () if text[mark.start : mark.end].strip()]


def _opens_new(chunk: Any, clause: str, runs: Sequence[ChangeMark]) -> bool:
    number = re.search(rf"(?m)^[ \t]*{re.escape(clause)}(?=\s)", getattr(chunk, "content", None) or "")
    if number is None:
        return False
    at = number.end() - 1
    return any(mark.kind == CONTENT and mark.start <= at < mark.end for mark in runs)


def _under(clause: str, parents: Sequence[str]) -> bool:
    return any(clause.startswith(f"{parent}.") for parent in parents)


def _in_clause_order(clauses) -> list[str]:
    return sorted(clauses, key=lambda clause: (not _clause_number(clause), _clause_number(clause), clause))


def marked_clauses(chunks: Sequence[Any], document: str, title: str) -> MarkedClauses | None:
    marked = [chunk for chunk in chunks if stored_marks(chunk.metadata) is not None]
    if not marked:
        return None
    kinds: dict[str, set[str]] = {}
    new: set[str] = set()
    for chunk in marked:
        clause, runs = _clause_of(chunk), _runs(chunk)
        if not (clause and runs):
            continue
        kinds.setdefault(clause, set()).update(mark.kind for mark in runs)
        if _opens_new(chunk, clause, runs):
            new.add(clause)
    ordered = _in_clause_order(kinds)
    heads = [clause for clause in ordered if clause in new and not _under(clause, list(new))]
    rest = [clause for clause in ordered if not (clause in heads or _under(clause, heads))]
    return MarkedClauses(
        document=document,
        title=title,
        against=stored_against(marked[0].metadata),
        new=tuple(heads),
        within_new=tuple((head, sum(_under(clause, [head]) for clause in kinds)) for head in heads),
        changed=tuple(clause for clause in rest if CONTENT in kinds[clause]),
        editorial=tuple(clause for clause in rest if CONTENT not in kinds[clause]),
        unread=sum(map(unread_for_marks, chunks)),
        read=len(chunks),
    )


async def _read(target: PassageTarget) -> MarkedClauses | None:
    fetched = await _fetch_all([target], _whole_document_filters, f"changes in {target.file_name}", MAX_CHANGE_CHUNKS)
    if fetched.failures:
        logger.warning("Change list %s could not be read", target.file_name, exc_info=fetched.failures[0])
    return marked_clauses(fetched.chunks, target.document_id or target.title or target.file_name, target.title or "")


async def change_lists_read(targets: dict[str, PassageTarget]) -> dict[str, MarkedClauses]:
    read = await asyncio.gather(*(_read(target) for target in targets.values()), return_exceptions=True)
    for failure in (found for found in read if isinstance(found, BaseException)):
        logger.warning("Change list skipped", exc_info=failure)
    return {
        number: found
        for number, found in zip(targets, read, strict=True)
        if isinstance(found, MarkedClauses) and (found.new or found.changed or found.editorial)
    }
