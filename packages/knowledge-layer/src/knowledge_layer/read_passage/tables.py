from __future__ import annotations

import itertools
import re
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from functools import partial
from typing import Any

from agent.common.change_marks import stored_marks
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

_NAMED_RE = re.compile(
    rf"\b{TABLE_WORD}n?\s+(\d+[a-z]?(?:\s*(?:,|bzw\.|und|oder|sowie)\s*\d+[a-z]?\b)*)"
    r"(?:\s+(?:der|des)\s+(?P<of>[A-ZÄÖÜ][\w\-]*(?:\s+(?:[A-Z]{1,2}|\d+(?:\.\d+)*[a-z]?))*))?"
)

_NUMBER_RE = re.compile(r"\d+[a-z]?")

_MAX_TABLES_CHECKED = 40

_MAX_ELSEWHERE = 4


_Marks = list[tuple[int, int, str]]
_Piece = tuple[str, _Marks]


@dataclass
class _Table:
    caption: _Piece | None = None
    header: list[_Piece] = field(default_factory=list)
    rows: list[_Piece] = field(default_factory=list)
    notes: list[_Piece] = field(default_factory=list)
    parts: list[tuple[int, int]] = field(default_factory=list)
    unread: bool = False

    @property
    def whole(self) -> bool:
        counts = {count for _part, count in self.parts}
        return len(counts) == 1 and [part for part, _count in self.parts] == list(range(1, max(counts) + 1))

    @property
    def marked(self) -> _Piece:
        caption = [self.caption] if self.caption and self.caption[0] else []
        blocks = [caption, [*self.header, *self.rows], self.notes]
        return _laid([_laid(block, "\n") for block in blocks if block], "\n\n")


def _laid(pieces: Sequence[_Piece], separator: str) -> _Piece:
    text, marks = "", []
    for at, (piece, inside) in enumerate(pieces):
        text += separator if at else ""
        marks += [(start + len(text), end + len(text), kind) for start, end, kind in inside]
        text += piece
    return text, marks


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


def table_part(chunk: Any) -> tuple[int, int] | None:
    return _part_of(chunk) if _is_table(chunk) else None


def _part_marks(chunk: Any) -> _Marks | None:
    marks = stored_marks(chunk.metadata)
    cut = title_chars(chunk)
    return None if marks is None else [(mark.start - cut, mark.end - cut, mark.kind) for mark in marks]


def _cut(content: str, marks: _Marks, at: int, length: int) -> _Piece:
    piece = content[at : at + length]
    inside = [(max(start, at) - at, min(end, at + length) - at, kind) for start, end, kind in marks]
    return piece, [(start, end, kind) for start, end, kind in inside if piece[start:end].strip()]


def _in_cells(piece: _Piece) -> _Piece:
    text, marks = piece
    walls = [at for at, char in enumerate(text) if char == "|" and text[at - 1 : at] != "\\"]
    edges = [-1, *walls, len(text)]
    cells = list(zip(edges, edges[1:], strict=False))
    kept = [(max(start, left + 1), min(end, right), kind) for start, end, kind in marks for left, right in cells]
    return text, [_trimmed(text, start, end, kind) for start, end, kind in kept if text[start:end].strip()]


def _trimmed(text: str, start: int, end: int, kind: str) -> tuple[int, int, str]:
    run = text[start:end]
    return start + len(run) - len(run.lstrip()), end - len(run) + len(run.rstrip()), kind


def _read_part(table: _Table, content: str, marks: _Marks | None) -> None:
    lines = content.split("\n")
    starts = list(itertools.accumulate((len(line) + 1 for line in lines), initial=0))
    piece = partial(_cut, content, marks or [])
    start = next((index for index, line in enumerate(lines) if line.startswith("|")), len(lines))
    end = next((index for index in range(start, len(lines)) if not lines[index].startswith("|")), len(lines))
    above = "\n".join(lines[:start])
    lead = len(above) - len(above.lstrip())
    if not (table.caption and table.caption[0]):
        table.caption = piece(lead, len(_PART_RE.sub("", above.strip())))
    rows = [_in_cells(piece(starts[at], len(lines[at]))) for at in range(start, end)]
    head = 2 if len(rows) > 1 and _SEPARATOR_RE.match(rows[1][0].replace(" ", "")) else 1
    table.header = table.header or rows[:head]
    for at, row in zip(range(start + head, end), rows[head:], strict=True):
        note = _footnote(row[0])
        noted = note and piece(starts[at] + lines[at].index(note), len(note))
        (table.notes if noted else table.rows).append(noted or row)
    table.notes += [piece(starts[at], len(lines[at])) for at in range(end, len(lines)) if lines[at].strip()]
    table.unread = table.unread or marks is None


def _joined(group: Sequence[Any]) -> Any:
    table = _Table()
    ordered = sorted(group, key=_part_of)
    for chunk in ordered:
        table.parts.append(_part_of(chunk))
        _read_part(table, _split_title(chunk)[1], _part_marks(chunk))
    if not table.whole or not table.header:
        return None
    first = ordered[0]
    ends = [str((chunk.metadata or {}).get("page_end") or "") for chunk in group]
    metadata = dict(first.metadata or {})
    if numbers := [int(end) for end in ends if end.isdigit()]:
        metadata["page_end"] = str(max(numbers))
    title, _text = _split_title(first)
    text, marks = table.marked
    metadata.pop("change_marks", None)
    if not table.unread:
        metadata["change_marks"] = [
            {"start": start + len(title), "end": end + len(title), "kind": kind} for start, end, kind in marks
        ]
    return first.model_copy(update={"content": title + text, "metadata": metadata})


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


@dataclass(frozen=True)
class ElsewhereTable:
    work: str
    name: str


def _mentions(chunks: Sequence[Any], work: str) -> list[tuple[str, str]]:
    texts = [str(chunk.content or "") for chunk in chunks if not _is_table(chunk)]
    found = [match for text in texts for match in _NAMED_RE.finditer(text)]
    mentions = []
    for match in found:
        of = match["of"] or ""
        elsewhere = any(char.isdigit() for char in of) and of.casefold() != work.casefold()
        mentions += [(f"{TABLE_WORD} {number}", of if elsewhere else "") for number in _NUMBER_RE.findall(match[1])]
    return list(dict.fromkeys(mentions))


def tables_named(chunks: Sequence[Any], work: str = "") -> list[str]:
    read = {_clause_of(chunk) for chunk in chunks if _is_table(chunk)}
    names = (name for name, of in _mentions(chunks, work) if not of)
    return [name for name in dict.fromkeys(names) if name not in read][:_MAX_TABLES_CHECKED]


def tables_elsewhere(chunks: Sequence[Any], work: str) -> list[ElsewhereTable]:
    return [ElsewhereTable(of, name) for name, of in _mentions(chunks, work) if of][:_MAX_ELSEWHERE]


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


async def elsewhere_lines(
    found: Sequence[ElsewhereTable],
    edition: str,
    query: str,
    resolve: Callable[[str], Awaitable[tuple[list[PassageTarget], str]]],
) -> list[str]:
    lines = []
    for table in found:
        document = f"{table.work}, {edition}" if edition else table.work
        targets, _refusal = await resolve(document)
        held = await openable_tables(targets, [table.name], query) if targets else []
        where = f"{table.name} named with {table.work} is that document's, not this one's"
        call = door_call(PASSAGE_READ, document=document, clause=table.name)
        lines.append(f"{where}: {call}" if held else f"{where}, and {document} is not held here.")
    return lines
