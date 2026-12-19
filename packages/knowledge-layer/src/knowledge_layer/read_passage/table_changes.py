from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from difflib import SequenceMatcher

from .cell_changes import cell_change
from .cell_changes import differ
from .cell_changes import spaceless
from .cells import Cell
from .cells import Layout
from .cells import Row
from .cells import Span
from .cells import key

ADDED_ROW = "added row"
GONE_ROW = "gone row"
ADDED_COLUMN = "added column"
GONE_COLUMN = "gone column"
LABEL = "label"
CELL = "cell"
REWRITTEN = "rewritten"

_SAME_NAME = 0.6
_OTHER_NUMBER = 0.2
_LOOSE = 0.3
_LONG_LABEL = 80
_NAMING = re.compile(r"[^\W\d_]{3,}")
_NAMING_WORDS = 2
_NAME_CHARS = 60
_ROW_NUMBER = re.compile(r"^\d{1,2}(?:\.\d{1,2})*[a-z]?$")

Pairs = list[tuple[int | None, int | None]]


@dataclass(frozen=True)
class Change:
    kind: str
    row: str
    column: str
    pieces: tuple[tuple[str, str], ...] = ()
    spans: tuple[Span, ...] = ()
    place: str = ""
    which: str = ""


@dataclass
class _Sides:
    old_words: set[str]
    new_words: set[str]
    columns: dict[tuple[int, int], Pairs]
    names: dict[int, tuple[str, str]]


def compared_rows(old: Sequence[Row], new: Sequence[Row]) -> list[Change]:
    if not old or not new:
        return []
    sides = _Sides(_words_of(old), _words_of(new), {}, _names(old) | _names(new))
    pairs = _paired(old, new)
    if 2 * sum(1 for at, other in pairs if at is not None and other is not None) < max(len(old), len(new)):
        return _rewritten(old, new, pairs, sides)
    pairs = _collected(old, new, pairs)
    found: list[Change] = []
    for at, other in pairs:
        was, now = (old[at] if at is not None else None), (new[other] if other is not None else None)
        found += _row_changes(was, now, sides)
    return found


def _collected(old: Sequence[Row], new: Sequence[Row], pairs: Pairs) -> Pairs:
    left = [at for at, other in pairs if other is None and at is not None]
    right = [other for at, other in pairs if at is None and other is not None]
    replacements = dict(_evident(old, new, left, right))
    if not replacements:
        return pairs
    used = set(replacements.values())
    return [
        (at, replacements[at]) if other is None and at in replacements else (at, other)
        for at, other in pairs
        if not (at is None and other in used)
    ]


def _rewritten(old: Sequence[Row], new: Sequence[Row], pairs: Pairs, sides: _Sides) -> list[Change]:
    matched = [(old[at], new[other], "") for at, other in pairs if at is not None and other is not None]
    left = [at for at, other in pairs if other is None and at is not None]
    right = [other for at, other in pairs if at is None and other is not None]
    matched += [(old[at], new[other], old[at].label) for at, other in _evident(old, new, left, right)]
    found = [Change(REWRITTEN, "", "")]
    for was, now, place in matched:
        _columns(was.layout, now.layout, sides)
        found += [replace(change, place=place) for change in _cells_of(was, now, sides)]
    return found


def _naming(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= _NAME_CHARS else line[:_NAME_CHARS].rsplit(" ", 1)[0]


def _evident(old: Sequence[Row], new: Sequence[Row], left: Sequence[int], right: Sequence[int]) -> Pairs:
    tables = _tables(old), _tables(new)
    scored: list[tuple[float, int, int]] = []
    rows: dict[int, list[float | int]] = {}
    columns: dict[int, list[float | int]] = {}
    for at in left:
        for other in right:
            score = _evidence(old[at], new[other]) if tables[0][at] == tables[1][other] else 0.0
            scored.append((score, at, other))
            _best(rows, at, score)
            _best(columns, other, score)
    return [
        (at, other)
        for score, at, other in scored
        if score > 0 and rows[at] == [score, 1] and columns[other] == [score, 1]
    ]


def _best(found: dict[int, list[float | int]], at: int, score: float) -> None:
    best = found.get(at)
    if best is None or score > best[0]:
        found[at] = [score, 1]
    elif score == best[0]:
        best[1] += 1


def _evidence(was: Row, now: Row) -> float:
    if _heads(was.layout) != _heads(now.layout):
        return 0.0
    numbers = [_row_number(row.label) for row in (was, now)]
    if numbers[0] and numbers[1]:
        return 1.0 if numbers[0] == numbers[1] else 0.0
    values = list(zip((key(cell.text) for cell in was.cells), (key(cell.text) for cell in now.cells), strict=False))
    same = sum(1 for one, other in values if one and one == other)
    return same / len(values) if values and 2 * same >= len(values) else 0.0


def _tables(rows: Sequence[Row]) -> list[int]:
    order: dict[int, int] = {}
    return [order.setdefault(id(row.layout), len(order)) for row in rows]


def _heads(layout: Layout) -> list[str]:
    return [key(cell.text) for cell in layout.columns]


def _row_number(label: str) -> str:
    words = key(label).split()
    return words[0] if words and _ROW_NUMBER.match(words[0]) else ""


def _names(rows: Sequence[Row]) -> dict[int, tuple[str, str]]:
    firsts: dict[str, list[str]] = {}
    for row in rows:
        firsts.setdefault(row.label, []).append(next((cell.text for cell in row.cells if cell.text), ""))
    seen: Counter[str] = Counter()
    names = {}
    for row in rows:
        seen[row.label] += 1
        texts = firsts[row.label]
        first = texts[seen[row.label] - 1]
        shown = [_naming(text) for text in texts]
        if len(texts) < 2:
            names[id(row)] = (row.label, "")
        elif len(_NAMING.findall(first)) >= _NAMING_WORDS and shown.count(_naming(first)) == 1:
            names[id(row)] = (row.label, first)
        else:
            names[id(row)] = (row.label, f"{seen[row.label]} of {len(texts)}")
    return names


def aligned(
    old: Sequence[str], new: Sequence[str], score: Callable[[str, str], float], positional: bool = False
) -> Pairs:
    steps = SequenceMatcher(None, [key(name) for name in old], [key(name) for name in new], autojunk=False)
    pairs: Pairs = []
    for kind, start, end, first, last in steps.get_opcodes():
        if kind == "equal":
            pairs += list(zip(range(start, end), range(first, last), strict=True))
        else:
            pairs += _closest(range(start, end), range(first, last), old, new, score, positional)
    return pairs


def _closest(
    olds: range,
    news: range,
    old: Sequence[str],
    new: Sequence[str],
    score: Callable[[str, str], float],
    positional: bool,
) -> Pairs:
    scored = sorted(((score(old[at], new[other]), at, other) for at in olds for other in news), reverse=True)
    taken: dict[int, int] = {}
    for value, at, other in scored:
        if value >= _SAME_NAME and at not in taken and other not in taken.values():
            taken[at] = other
    left, right = [at for at in olds if at not in taken], [other for other in news if other not in taken.values()]
    if positional and len(left) == len(right):
        taken |= dict(zip(left, right, strict=True))
    pairs: Pairs = [(at, taken.get(at)) for at in olds]
    return pairs + [(None, other) for other in news if other not in taken.values()]


def _paired(old: Sequence[Row], new: Sequence[Row]) -> Pairs:
    groups = _groups(old), _groups(new)
    names = [old[group[0]].label for group in groups[0]], [new[group[0]].label for group in groups[1]]
    heads = _rejoined(aligned(*names, _row_score), *names)
    pairs: Pairs = []
    for at, other in heads:
        was, now = (groups[0][at] if at is not None else []), (groups[1][other] if other is not None else [])
        if not was or not now:
            pairs += [(row, None) for row in was] + [(None, row) for row in now]
            continue
        inner = aligned([_own(old[row]) for row in was[1:]], [_own(new[row]) for row in now[1:]], _row_score, True)
        pairs += [(was[0], now[0])]
        pairs += [(None if one is None else was[1 + one], None if two is None else now[1 + two]) for one, two in inner]
    return pairs


def _rejoined(pairs: Pairs, old: Sequence[str], new: Sequence[str]) -> Pairs:
    gone = [at for at, other in pairs if other is None and at is not None]
    added = [other for at, other in pairs if at is None and other is not None]
    scored = sorted(
        (
            (_dice(_unnumbered_words(old[at]), _unnumbered_words(new[other])), at, other)
            for at in gone
            for other in added
        ),
        reverse=True,
    )
    taken: dict[int, int] = {}
    for value, at, other in scored:
        if value >= _LOOSE and at not in taken and other not in taken.values():
            taken[at] = other
    kept = [(at, other) for at, other in pairs if at not in taken and other not in taken.values()]
    return kept + list(taken.items())


def _unnumbered_words(text: str) -> set[str]:
    return set(_unnumbered(text).split())


def _groups(rows: Sequence[Row]) -> list[list[int]]:
    groups: list[list[int]] = []
    for at, row in enumerate(rows):
        inherits = bool(groups) and not row.own[0].text and row.layout is rows[groups[-1][0]].layout
        groups += [] if inherits else [[]]
        groups[-1].append(at)
    return groups


def _row_score(old: str, new: str) -> float:
    before, after = key(old).split(), key(new).split()
    numbers = [_row_number(old), _row_number(new)]
    likeness = _dice(set(before[1:] if numbers[0] else before), set(after[1:] if numbers[1] else after))
    if numbers[0] and numbers[1]:
        return max(likeness, _SAME_NAME) if numbers[0] == numbers[1] else likeness - _OTHER_NUMBER
    return likeness


def _name_score(old: str, new: str) -> float:
    return _dice(set(key(old).split()), set(key(new).split()))


def _dice(one: set[str], other: set[str]) -> float:
    return 2 * len(one & other) / (len(one) + len(other)) if one or other else 1.0


def _row_changes(was: Row | None, now: Row | None, sides: _Sides) -> list[Change]:
    if now is None:
        known = was is None or was.joined or _known(was.label, sides.new_words)
        return [] if known else [Change(GONE_ROW, was.label, "", which=sides.names[id(was)][1])]
    if was is None:
        known = now.joined or _known(now.label, sides.old_words)
        spans = _spans([*now.own, *now.cells])
        return [] if known else [Change(ADDED_ROW, now.label, "", spans=spans, which=sides.names[id(now)][1])]
    if was.joined or now.joined:
        return []
    return [*_columns(was.layout, now.layout, sides), *_label(was, now), *_cells_of(was, now, sides)]


def _known(label: str, words: set[str]) -> bool:
    return set(key(label).split()) <= words


def _columns(old: Layout, new: Layout, sides: _Sides) -> list[Change]:
    if (id(old), id(new)) in sides.columns:
        return []
    pairs = aligned([cell.text for cell in old.columns], [cell.text for cell in new.columns], _name_score, True)
    sides.columns[(id(old), id(new))] = pairs
    gone = [old.columns[at].text for at, other in pairs if other is None and at is not None]
    added = [new.columns[other] for at, other in pairs if at is None and other is not None]
    found = [Change(GONE_COLUMN, "", name) for name in gone if not _known(name, sides.new_words)]
    return found + [
        Change(ADDED_COLUMN, "", cell.text, spans=_spans([cell]))
        for cell in added
        if not _known(cell.text, sides.old_words)
    ]


def _label(was: Row, now: Row) -> list[Change]:
    before, after = _own(was), _own(now)
    whole = _whole(was), _whole(now)
    plain = _unnumbered(before), _unnumbered(after)
    if spaceless(plain[0]) == spaceless(plain[1]) or not all(plain) or not differ(before, after, *whole):
        return []
    pieces, _spans_of = cell_change(Cell(before, 0, len(before)), Cell(after, 0, len(after)))
    partial = pieces if len(before) > _LONG_LABEL and pieces != ((before.strip(), after.strip()),) else ()
    return [Change(LABEL, before, after, partial, _spans(now.own))]


def _cells_of(was: Row, now: Row, sides: _Sides) -> list[Change]:
    found = []
    for at, other in sides.columns[(id(was.layout), id(now.layout))]:
        if at is None or other is None or at >= len(was.cells) or other >= len(now.cells):
            continue
        pieces, spans = cell_change(was.cells[at], now.cells[other])
        if pieces:
            column = now.layout.columns[other].text
            found.append(Change(CELL, now.label, column, pieces, spans, which=sides.names[id(now)][1]))
    return found


def _unnumbered(text: str) -> str:
    words = key(text).split()
    return " ".join(words[1:] if _row_number(text) else words)


def _whole(row: Row) -> str:
    return " ".join(cell.text for cell in (*row.own, *row.cells))


def _own(row: Row) -> str:
    return " ".join(cell.text for cell in row.own if cell.text)


def _words_of(rows: Sequence[Row]) -> set[str]:
    texts = [text for row in rows for text in (row.label, *(cell.text for cell in row.cells))]
    names = {cell.text for row in rows for cell in row.layout.columns} | {row.layout.header for row in rows}
    return {word for text in [*texts, *names] for word in key(text).split()}


def _spans(cells: Sequence[Cell]) -> tuple[Span, ...]:
    return tuple((cell.start, cell.end) for cell in cells if cell.end > cell.start)
