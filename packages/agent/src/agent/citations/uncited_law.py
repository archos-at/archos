from __future__ import annotations

import re
from collections.abc import Sequence

from agent.citations.entries import SourceEntry
from agent.citations.passage_ids import cites_passage_ids
from agent.citations.references import FOOTNOTE_INLINE_CITATION_RE
from agent.citations.report_layout import inline_citation_numbers
from agent.citations.report_layout import plain_spaces
from agent.citations.source_identity import source_lane
from agent.common.source_kinds import kind_for_lane

_TRAILING_YEAR_RE = re.compile(r"\s+\d{4}$")
_SHORT_NAME_SEPARATOR = " – "


def law_named_but_uncited(answer: str, read: Sequence[SourceEntry]) -> dict[str, list[str]]:
    if inline_citation_numbers(answer) or FOOTNOTE_INLINE_CITATION_RE.search(answer) or cites_passage_ids(answer):
        return {}
    text = plain_spaces(answer).casefold()
    named: dict[str, list[str]] = {}
    for entry in read:
        work = _work_of(entry)
        key = entry.citation_key
        if not work or not key or f"[{key}]".casefold() in text or work.casefold() not in text:
            continue
        keys = named.setdefault(work, [])
        if key not in keys:
            keys.append(key)
    return named


def _work_of(entry: SourceEntry) -> str | None:
    if kind_for_lane(source_lane(entry)[0]) != "building_law":
        return None
    title = plain_spaces(entry.title or "").split(_SHORT_NAME_SEPARATOR)[0].strip()
    work = _TRAILING_YEAR_RE.sub("", title)
    return work if len(work) >= 4 else None
