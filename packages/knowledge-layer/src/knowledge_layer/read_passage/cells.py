from __future__ import annotations

import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher

Span = tuple[int, int]
_WORD = re.compile(r"[^\W\d_]+|\d+")
_PART = re.compile(r"[^•;]+")
_NOTE = re.compile(r"^\(\d+\)\s")
_LETTER = re.compile(r"[^\W\d_]")
_RULE = re.compile(r"^\|(?:\s*:?-+:?\s*\|)+\s*$")
_ROW = re.compile(r"^\|.*\|[ \t]*$", re.MULTILINE)
_SAME_NAME = 0.6
_BRIDGED = 2

ADDED_ROW = "added row"
GONE_ROW = "gone row"
ADDED_COLUMN = "added column"
GONE_COLUMN = "gone column"
CELL = "cell"


@dataclass(frozen=True)
class Cell:
    text: str
    start: int
    end: int


@dataclass(frozen=True)
class Row:
    label: str
    cells: tuple[Cell, ...]


@dataclass(frozen=True)
class Table:
    columns: tuple[Cell, ...]
    rows: tuple[Row, ...]


@dataclass(frozen=True)
class Change:
    kind: str
    row: str
    column: str
    pieces: tuple[tuple[str, str], ...] = ()
    spans: tuple[Span, ...] = ()


def table_spans(text: str) -> list[Span]:
    return [found.span() for found in _ROW.finditer(text)]


def without_tables(text: str) -> str:
    kept = list(text)
    for start, end in table_spans(text):
        kept[start:end] = " " * (end - start)
    return "".join(kept)


def read_table(text: str) -> Table | None:
    lines = [_cells(text, start, end) for start, end in table_spans(text) if not _RULE.match(text[start:end])]
    lines = [line for line in lines if line]
    if len(lines) < 2:
        return None
    header = lines[0]
    body = [line for line in lines[1:] if _texts(line) != _texts(header)]
    if not body:
        return None
    width = _header_width(header) or Counter(_label_width(line) for line in body).most_common(1)[0][0]
    rows: list[Row] = []
    for line in body:
        label = " ".join(cell.text for cell in line[:width] if cell.text) or (rows[-1].label if rows else "")
        rows.append(Row(label, tuple(line[width:])))
    columns = tuple(
        cell if cell.text else Cell(f"column {at + 1}", cell.start, cell.start)
        for at, cell in enumerate(header[width:])
    )
    return Table(columns, tuple(row for row in rows if not _NOTE.match(row.label)))


def _header_width(header: Sequence[Cell]) -> int:
    if not header or not header[0].text:
        return 0
    empty = next((at for at, cell in enumerate(header[1:]) if cell.text), len(header) - 1)
    return min(1 + empty, len(header) - 1)


def compared(old: Table, new: Table) -> list[Change]:
    columns = _paired([column.text for column in old.columns], [column.text for column in new.columns])
    found = [Change(GONE_COLUMN, "", old.columns[at].text) for at, other in columns if other is None and at is not None]
    found += [
        Change(ADDED_COLUMN, "", new.columns[other].text, spans=_spans(new.columns[other : other + 1]))
        for at, other in columns
        if at is None and other is not None
    ]
    names = {other: new.columns[other].text for _at, other in columns if other is not None}
    for at, other in _paired([row.label for row in old.rows], [row.label for row in new.rows]):
        was = old.rows[at] if at is not None else None
        now = new.rows[other] if other is not None else None
        found += _row_changes(was, now, columns, names)
    return found


def _row_changes(
    was: Row | None, now: Row | None, columns: Sequence[tuple[int | None, int | None]], names: dict[int, str]
) -> list[Change]:
    if now is None:
        return [Change(GONE_ROW, was.label if was else "", "")]
    if was is None:
        return [Change(ADDED_ROW, now.label, "", spans=_spans(now.cells))]
    found = []
    for at, other in columns:
        if at is None or other is None or at >= len(was.cells) or other >= len(now.cells):
            continue
        change = _cell_change(was.cells[at], now.cells[other])
        if change is not None:
            found.append(Change(CELL, now.label, names[other], *change))
    return found


def _cell_change(old: Cell, new: Cell) -> tuple[tuple[tuple[str, str], ...], tuple[Span, ...]] | None:
    if _key(old.text) == _key(new.text):
        return None
    before, after = _parts(old.text), _parts(new.text)
    parted = len(before) > 1 and len(after) > 1
    if not parted:
        before, after = _tokens(old.text), _tokens(new.text)
    steps = SequenceMatcher(None, [key for key, _ in before], [key for key, _ in after], autojunk=False)
    pieces, spans = [], []
    for start, end, first, last in _runs(steps.get_opcodes(), 0 if parted else _BRIDGED):
        was, now = _texts_of(old.text, before[start:end], parted), _texts_of(new.text, after[first:last], parted)
        pieces += list(zip(was, now)) if len(was) == len(now) else [(" • ".join(was), " • ".join(now))]
        spans += [(new.start + span[0], new.start + span[1]) for _key_of, span in after[first:last]]
    return tuple(pieces), tuple(spans)


def _runs(opcodes: Sequence[tuple[str, int, int, int, int]], bridged: int) -> list[tuple[int, int, int, int]]:
    runs: list[list[int]] = []
    for kind, start, end, first, last in opcodes:
        if kind == "equal":
            continue
        if runs and start - runs[-1][1] <= bridged and first - runs[-1][3] <= bridged:
            runs[-1][1], runs[-1][3] = end, last
        else:
            runs.append([start, end, first, last])
    return [(start, end, first, last) for start, end, first, last in runs]


def _texts_of(text: str, run: Sequence[tuple[str, Span]], parted: bool) -> list[str]:
    if parted or not run:
        return [text[slice(*span)] for _key_of, span in run]
    return [text[run[0][1][0] : run[-1][1][1]]]


def _parts(text: str) -> list[tuple[str, Span]]:
    found = []
    for part in _PART.finditer(text):
        raw = part[0]
        lead = len(raw) - len(raw.lstrip())
        start, end = part.start() + lead, part.start() + len(raw.rstrip())
        if end > start:
            found.append((_key(text[start:end]), (start, end)))
    return found


def _tokens(text: str) -> list[tuple[str, Span]]:
    found = []
    for word in _WORD.finditer(text):
        start, end = word.span()
        if word[0].isdigit() and text[start - 1 : start] == "(" and text[end : end + 1] == ")":
            continue
        found.append((word[0].casefold(), (start, end)))
    return found


def _paired(old: Sequence[str], new: Sequence[str]) -> list[tuple[int | None, int | None]]:
    keys = [_key(name) for name in new]
    taken: set[int] = set()
    pairs: list[tuple[int | None, int | None]] = []
    for at, name in enumerate(old):
        other = next((other for other, key in enumerate(keys) if key == _key(name) and other not in taken), None)
        other = other if other is not None else _alike(name, new, taken)
        if other is not None:
            taken.add(other)
        pairs.append((at, other))
    return pairs + [(None, other) for other in range(len(new)) if other not in taken]


def _alike(name: str, new: Sequence[str], taken: set[int]) -> int | None:
    words = set(_key(name).split())
    scored = [(_dice(words, set(_key(other).split())), at) for at, other in enumerate(new) if at not in taken]
    best = max(scored, default=(0.0, None))
    return best[1] if best[0] >= _SAME_NAME else None


def _dice(one: set[str], other: set[str]) -> float:
    return 2 * len(one & other) / (len(one) + len(other)) if one or other else 1.0


def _key(name: str) -> str:
    return " ".join(word for word, _span in _tokens(name))


def _cells(text: str, start: int, end: int) -> list[Cell]:
    line = text[start:end]
    bars = [at for at, char in enumerate(line) if char == "|"]
    return [_cell(text, start + low + 1, start + high) for low, high in zip(bars, bars[1:])]


def _cell(text: str, start: int, end: int) -> Cell:
    raw = text[start:end]
    lead = len(raw) - len(raw.lstrip())
    kept = raw.strip()
    return Cell(kept, start + lead, start + lead + len(kept))


def _texts(line: Sequence[Cell]) -> list[str]:
    return [cell.text for cell in line]


def _label_width(line: Sequence[Cell]) -> int:
    lettered = next((at for at, cell in enumerate(line) if _LETTER.search(cell.text)), 0)
    return max(1, min(lettered + 1, len(line) - 1))


def _spans(cells: Sequence[Cell]) -> tuple[Span, ...]:
    return tuple((cell.start, cell.end) for cell in cells if cell.end > cell.start)
