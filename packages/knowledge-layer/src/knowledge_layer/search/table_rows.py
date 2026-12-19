from __future__ import annotations

import re
from typing import Any

from agent.common.change_marks import stored_marks

from .question_words import names_a_word_of
from .question_words import words

TABLE_WHOLE_MAX_CHARS = 6_000
ROWS_SHOWN = "rows_shown"

_ROW_NUMBER_RE = re.compile(r"^\|\s*(\d+(?:\.\d+)*)\b")
_NOTE_RE = re.compile(r"^\((\d+)\)")
_NOTE_MARK_RE = re.compile(r"\((\d+)\)")


def fitted_table(table: Any, query: str | None) -> Any:
    content = str(table.content or "")
    if query is None or len(content) <= TABLE_WHOLE_MAX_CHARS or _named_table(table, query):
        return table
    lines = content.split("\n")
    rows = [at for at, line in enumerate(lines) if line.startswith("|")]
    body = rows[2:]
    kept = _asked_rows(lines, body, words(query))
    notes = {mark for at in [*rows[:2], *kept] for mark in _NOTE_MARK_RE.findall(lines[at])} if kept else None
    shown = [at for at, line in enumerate(lines) if _shown(at, line, set(body), kept, notes)]
    metadata = {**(table.metadata or {}), ROWS_SHOWN: f"{len(kept)} of {len(body)}"}
    marks = stored_marks(metadata)
    if marks is not None:
        metadata["change_marks"] = _kept_marks(marks, lines, shown)
    return table.model_copy(update={"content": "\n".join(lines[at] for at in shown), "metadata": metadata})


def _named_table(table: Any, query: str) -> bool:
    clause = str((table.metadata or {}).get("clause_id") or "").strip()
    named = r"\s+".join(map(re.escape, clause.split()))
    return bool(clause) and re.search(rf"(?<!\w){named}(?!\w)", query, re.IGNORECASE) is not None


def _asked_rows(lines: list[str], body: list[int], asked: frozenset[str]) -> set[int]:
    keys = {at: match.group(1) if (match := _ROW_NUMBER_RE.match(lines[at])) else f"#{at}" for at in body}
    named = {keys[at] for at in body if names_a_word_of(asked, lines[at])}
    return {at for at in body if _in_named(keys[at], named)}


def _in_named(number: str, named: set[str]) -> bool:
    return any(number == each or number.startswith(f"{each}.") or each.startswith(f"{number}.") for each in named)


def _shown(at: int, line: str, body: set[int], kept: set[int], notes: set[str] | None) -> bool:
    if at in body:
        return at in kept
    note = _NOTE_RE.match(line)
    return note is None or notes is None or note.group(1) in notes


def _kept_marks(marks, lines: list[str], shown: list[int]) -> list[dict[str, Any]]:
    starts = [0]
    for line in lines:
        starts.append(starts[-1] + len(line) + 1)
    kept, at = [], 0
    for line in shown:
        low, high = starts[line], starts[line] + len(lines[line])
        kept.extend(
            {"start": max(mark.start, low) - low + at, "end": min(mark.end, high) - low + at, "kind": mark.kind}
            for mark in marks
            if max(mark.start, low) < min(mark.end, high)
        )
        at += high - low + 1
    return kept
