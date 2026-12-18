from __future__ import annotations

import itertools
import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call
from knowledge_layer.chunk_positions import title_chars

from .fetch import _fetch_all
from .models import PassageTarget
from .outline import _clause_of

TABLE_WORD = "Tabelle"

_PART_RE = re.compile(r"\s*\(Teil (\d+) von (\d+)\)\s*$")

_SEPARATOR_RE = re.compile(r"^\|(?:\s*:?-+:?\s*\|)+$")

_CELL_SPLIT_RE = re.compile(r"(?<!\\)\|")

_FOOTNOTE_RE = re.compile(r"^(?:\(\d+\)|\d+\)|\*+)\s")

_NAMED_RE = re.compile(rf"\b{TABLE_WORD}n?\s+(\d+[a-z]?(?:\s*(?:,|bzw\.|und|oder|sowie)\s*\d+[a-z]?\b)*)")

_NUMBER_RE = re.compile(r"\d+[a-z]?")

_MAX_TABLES_CHECKED = 40


@dataclass
class _Table:
    caption: str = ""
    header: list[str] = field(default_factory=list)
    rows: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    parts: list[tuple[int, int]] = field(default_factory=list)

    @property
    def whole(self) -> bool:
        counts = {count for _part, count in self.parts}
        return len(counts) == 1 and [part for part, _count in self.parts] == list(range(1, max(counts) + 1))

    @property
    def content(self) -> str:
        body = "\n".join([*self.header, *self.rows])
        notes = "\n".join(self.notes)
        return "\n\n".join(piece for piece in (self.caption, body, notes) if piece)


def _is_table(chunk: Any) -> bool:
    return str(getattr(chunk, "content_type", "") or "") == "table" and _clause_of(chunk).startswith(TABLE_WORD)


def _footnote(line: str) -> str | None:
    cells = [cell.strip() for cell in _CELL_SPLIT_RE.split(line.strip().strip("|"))]
    if _FOOTNOTE_RE.match(f"{cells[0]} ") and not any(cells[1:]):
        return cells[0]
    return None


def _split_title(chunk: Any) -> tuple[str, str]:
    content = str(chunk.content or "")
    cut = title_chars(chunk)
    return content[:cut], content[cut:]


def _part_of(chunk: Any) -> tuple[int, int]:
    _title, text = _split_title(chunk)
    head = itertools.takewhile(lambda line: not line.startswith("|"), text.split("\n"))
    found = next((match for line in head if (match := _PART_RE.search(line))), None)
    return (int(found.group(1)), int(found.group(2))) if found else (1, 1)


def _read_part(table: _Table, content: str) -> None:
    lines = content.split("\n")
    start = next((index for index, line in enumerate(lines) if line.startswith("|")), len(lines))
    end = next((index for index in range(start, len(lines)) if not lines[index].startswith("|")), len(lines))
    rows = lines[start:end]
    table.caption = table.caption or _PART_RE.sub("", "\n".join(lines[:start]).strip())
    head = 2 if len(rows) > 1 and _SEPARATOR_RE.match(rows[1].replace(" ", "")) else 1
    table.header = table.header or rows[:head]
    for line in rows[head:]:
        note = _footnote(line)
        (table.notes if note else table.rows).append(note or line)
    table.notes += [line for line in lines[end:] if line.strip()]


def _joined(group: Sequence[Any]) -> Any:
    table = _Table()
    ordered = sorted(group, key=_part_of)
    for chunk in ordered:
        table.parts.append(_part_of(chunk))
        _read_part(table, _split_title(chunk)[1])
    if not table.whole or not table.header:
        return None
    first = ordered[0]
    ends = [str((chunk.metadata or {}).get("page_end") or "") for chunk in group]
    metadata = dict(first.metadata or {})
    if numbers := [int(end) for end in ends if end.isdigit()]:
        metadata["page_end"] = str(max(numbers))
    title, _text = _split_title(first)
    return first.model_copy(update={"content": title + table.content, "metadata": metadata})


def joined_tables(chunks: Sequence[Any]) -> list[Any]:
    groups: dict[tuple[str, str], list[Any]] = {}
    for chunk in chunks:
        if _is_table(chunk):
            groups.setdefault((chunk.file_name, _clause_of(chunk)), []).append(chunk)
    shown: list[Any] = []
    for chunk in chunks:
        group = groups.get((chunk.file_name, _clause_of(chunk))) if _is_table(chunk) else None
        if group is None:
            shown.append(chunk)
        elif group[0] is chunk:
            joined = _joined(group)
            shown += [joined] if joined is not None else group
    return shown


def tables_named(chunks: Sequence[Any]) -> list[str]:
    read = {_clause_of(chunk) for chunk in chunks if _is_table(chunk)}
    texts = [str(chunk.content or "") for chunk in chunks if not _is_table(chunk)]
    numbers = [
        number for text in texts for found in _NAMED_RE.finditer(text) for number in _NUMBER_RE.findall(found[1])
    ]
    names = (f"{TABLE_WORD} {number}" for number in numbers)
    return [name for name in dict.fromkeys(names) if name not in read][:_MAX_TABLES_CHECKED]


def _caption_filters(names: Sequence[str]):
    def filters(target: PassageTarget) -> dict[str, Any]:
        return {"$and": [target.selector, {"clause_id": {"$in": list(names)}}]}

    return filters


async def openable_tables(targets: list[PassageTarget], names: Sequence[str], query: str) -> list[str]:
    if not names:
        return []
    fetched = await _fetch_all(targets, _caption_filters(names), query, _MAX_TABLES_CHECKED)
    held = {_clause_of(chunk) for chunk in fetched.chunks if _is_table(chunk)}
    return [name for name in names if name in held]


def tables_line(document: str, names: Sequence[str]) -> str:
    if not names:
        return ""
    numbers = [name.removeprefix(f"{TABLE_WORD} ") for name in names]
    listed = numbers[0] if len(numbers) == 1 else f"{', '.join(numbers[:-1])} and {numbers[-1]}"
    word = TABLE_WORD if len(names) == 1 else f"{TABLE_WORD}n"
    call = door_call(PASSAGE_READ, document=document, clause=names[0])
    return f"The text names {word} {listed} of this document; each opens by its caption: {call}"
