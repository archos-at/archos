from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from agent.common.clause_labels import heading_of
from agent.common.clause_labels import shown_clause

from .fetch import _fetch_all
from .models import Fetched
from .models import PassageTarget

_MAX_SAME_HEADINGS = 40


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


def _printed_as(fetched: Fetched, clause: str) -> str | None:
    stored = (_clause_id(chunk) for chunk in fetched.chunks)
    return next((each for each in stored if each and each != clause and shown_clause(each) == clause), None)


def _clause_id(chunk: Any) -> str:
    return str((getattr(chunk, "metadata", None) or {}).get("clause_id") or "")
