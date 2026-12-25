from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from difflib import get_close_matches
from typing import Any

from agent.common.clause_labels import heading_of
from agent.common.clause_labels import shown_clause

from .fetch import _fetch_all
from .models import Fetched
from .models import PassageTarget
from .outline import _MAX_OUTLINE_CHUNKS
from .outline import _addresses
from .ranges import _passage_filters
from .suggestions import _no_passage_message

_MAX_SAME_HEADINGS = 40
_MAX_CLAUSES = 1_000
_MAX_SIMILAR = 3
_SIMILAR_CUTOFF = 0.75


@dataclass(frozen=True)
class Place:
    clause: str | None
    chunks: list[Any]
    failures: list[BaseException]


async def read_place(targets: Sequence[PassageTarget], clause: str | None, page: int | None, query: str) -> Place:
    place = await _addressed(targets, clause, page, query)
    if clause and not place.chunks and not place.failures and (stored := await stored_clause(targets, clause)):
        return await _addressed(targets, stored, page, query)
    return place


async def _addressed(targets: Sequence[PassageTarget], clause: str | None, page: int | None, query: str) -> Place:
    fetched = await _fetch_all(
        list(targets), lambda target: _passage_filters(target, clause, page), query, _MAX_OUTLINE_CHUNKS
    )
    return Place(clause, [chunk for chunk in fetched.chunks if _addresses(chunk, clause, page)], fetched.failures)


async def stored_clause(targets: Sequence[PassageTarget], clause: str) -> str | None:
    heading = heading_of(clause)
    if not heading:
        return None
    fetched = await _fetch_all(
        list(targets),
        lambda target: {"$and": [target.selector, {"clause_title": {"$eq": heading}}]},
        clause,
        _MAX_SAME_HEADINGS,
    )
    return _printed_as(fetched, clause)


async def similar_clauses(targets: Sequence[PassageTarget], clause: str) -> list[str]:
    asked = heading_of(clause).casefold()
    if not any(char.isalpha() for char in asked):
        return []
    fetched = await _fetch_all(list(targets), lambda target: target.selector, clause, _MAX_CLAUSES)
    labels: dict[str, str] = {}
    for stored in filter(None, map(_clause_id, fetched.chunks)):
        labels.setdefault(heading_of(stored).casefold(), shown_clause(stored))
    return [labels[near] for near in get_close_matches(asked, labels, _MAX_SIMILAR, _SIMILAR_CUTOFF)]


async def missed_place(targets: Sequence[PassageTarget], document: str, clause: str | None, page: int | None) -> str:
    similar = await similar_clauses(targets, clause) if clause else []
    return _no_passage_message(document, clause, page, similar=similar)


def _printed_as(fetched: Fetched, clause: str) -> str | None:
    stored = (_clause_id(chunk) for chunk in fetched.chunks)
    return next((each for each in stored if each and each != clause and shown_clause(each) == clause), None)


def _clause_id(chunk: Any) -> str:
    return str((getattr(chunk, "metadata", None) or {}).get("clause_id") or "")
