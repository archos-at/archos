from __future__ import annotations

import re
from typing import Any

from .question_words import names_a_word_of
from .question_words import words

TABLE_WHOLE_MAX_CHARS = 6_000
ROWS_SHOWN = "rows_shown"

_ROW_NUMBER_RE = re.compile(r"^\|\s*(\d+(?:\.\d+)*)\b")
_NOTE_RE = re.compile(r"^\((\d+)\)")
_NOTE_MARK_RE = re.compile(r"\((\d+)\)")


def fitted_table(table: Any, query: str | None) -> Any | None:
    asked = words(query)
    content = str(table.content or "")
    caption = str((table.metadata or {}).get("clause_path") or "")
    if (not asked or names_a_word_of(asked, caption)) and len(content) <= TABLE_WHOLE_MAX_CHARS:
        return table
    lines = content.split("\n")
    rows = [at for at, line in enumerate(lines) if line.startswith("|")]
    body = rows[2:]
    kept = _asked_rows(lines, body, asked)
    if not kept:
        return None
    marks = {mark for at in [*rows[:2], *kept] for mark in _NOTE_MARK_RE.findall(lines[at])}
    shown = [line for at, line in enumerate(lines) if _shown(at, line, set(body), kept, marks)]
    metadata = {**(table.metadata or {}), ROWS_SHOWN: f"{len(kept)} of {len(body)}"}
    return table.model_copy(update={"content": "\n".join(shown), "metadata": metadata})


def _asked_rows(lines: list[str], body: list[int], asked: frozenset[str]) -> set[int]:
    numbers = {at: match.group(1) for at in body if (match := _ROW_NUMBER_RE.match(lines[at]))}
    named = {numbers.get(at, str(at)) for at in body if names_a_word_of(asked, lines[at])}
    return {at for at in body if _in_named(numbers.get(at, str(at)), named)}


def _in_named(number: str, named: set[str]) -> bool:
    return any(number == each or number.startswith(f"{each}.") or each.startswith(f"{number}.") for each in named)


def _shown(at: int, line: str, body: set[int], kept: set[int], marks: set[str]) -> bool:
    if at in body:
        return at in kept
    note = _NOTE_RE.match(line)
    return note is None or note.group(1) in marks
