from __future__ import annotations

import re
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher

from .cells import Cell
from .cells import Layout
from .cells import Row
from .cells import Span
from .cells import key
from .cells import parts
from .cells import tokens

ADDED_ROW = "added row"
GONE_ROW = "gone row"
ADDED_COLUMN = "added column"
GONE_COLUMN = "gone column"
LABEL = "label"
CELL = "cell"
REWRITTEN = "rewritten"

_SAME_NAME = 0.6
_OTHER_NUMBER = 0.2
_BRIDGED = 2
_SHORT = 3
_LOOSE = 0.3
_LONG_LABEL = 80
_ROW_NUMBER = re.compile(r"^\d+(?:\.\d+)*[a-z]?$")
_MARKER = re.compile(r"^\d$")
_BRACKETS = re.compile(r"[\s()\[\]]")

Pairs = list[tuple[int | None, int | None]]


@dataclass(frozen=True)
class Change:
    kind: str
    row: str
    column: str
    pieces: tuple[tuple[str, str], ...] = ()
    spans: tuple[Span, ...] = ()


@dataclass
class _Sides:
    old_words: set[str]
    new_words: set[str]
    columns: dict[tuple[int, int], Pairs]


def compared_rows(old: Sequence[Row], new: Sequence[Row]) -> list[Change]:
    if not old or not new:
        return []
    sides = _Sides(_words_of(old), _words_of(new), {})
    pairs = _paired(old, new)
    if 2 * sum(1 for at, other in pairs if at is not None and other is not None) < max(len(old), len(new)):
        return [Change(REWRITTEN, "", "")]
    found: list[Change] = []
    for at, other in pairs:
        was, now = (old[at] if at is not None else None), (new[other] if other is not None else None)
        found += _row_changes(was, now, sides)
    return found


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
    numbers = [words[0] if words and _ROW_NUMBER.match(words[0]) else None for words in (before, after)]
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
        return [] if known else [Change(GONE_ROW, was.label, "")]
    if was is None:
        known = now.joined or _known(now.label, sides.old_words)
        return [] if known else [Change(ADDED_ROW, now.label, "", spans=_spans([*now.own, *now.cells]))]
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
    if _spaceless(plain[0]) == _spaceless(plain[1]) or not all(plain) or not _differ(before, after, *whole):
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
            found.append(Change(CELL, now.label, now.layout.columns[other].text, pieces, spans))
    return found


def cell_change(old: Cell, new: Cell) -> tuple[tuple[tuple[str, str], ...], tuple[Span, ...]]:
    if not key(old.text) or not key(new.text) or _spaceless(old.text) == _spaceless(new.text):
        return (), ()
    before, after = parts(old.text), parts(new.text)
    parted = len(before) > 1 and len(after) > 1
    if not parted:
        before, after = tokens(old.text), tokens(new.text)
    steps = SequenceMatcher(None, [word for word, _ in before], [word for word, _ in after], autojunk=False)
    pieces, spans = [], []
    for start, end, first, last in _runs(steps.get_opcodes(), 0 if parted else _BRIDGED):
        was, now = _texts_of(old.text, before[start:end], parted), _texts_of(new.text, after[first:last], parted)
        kept = [(one, other) for one, other in _zipped(was, now) if _claimed(one, other, old.text, new.text)]
        pieces += kept
        spans += [(new.start + span[0], new.start + span[1]) for _word, span in after[first:last]] if kept else []
    same = sum(block.size for block in steps.get_matching_blocks())
    whole = not parted and (max(len(before), len(after)) <= _SHORT or 2 * same < max(len(before), len(after)))
    return (((old.text.strip(), new.text.strip()),) if whole and pieces else tuple(pieces)), tuple(spans)


def _zipped(was: list[str], now: list[str]) -> list[tuple[str, str]]:
    return list(zip(was, now, strict=True)) if len(was) == len(now) else [(" • ".join(was), " • ".join(now))]


def _claimed(was: str, now: str, old: str, new: str) -> bool:
    lone = key(now if not key(was) else was if not key(now) else "").split()
    return not (lone and all(_MARKER.match(word) for word in lone)) and _differ(was, now, old, new)


def _spaceless(text: str) -> str:
    return _BRACKETS.sub("", key(text))


def _unnumbered(text: str) -> str:
    words = key(text).split()
    return " ".join(words[1:] if words and _ROW_NUMBER.match(words[0]) else words)


def _differ(was: str, now: str, old: str = "", new: str = "") -> bool:
    gone = set(key(was).split()) - set(key(new or now).split())
    added = set(key(now).split()) - set(key(old or was).split())
    return bool(gone or added)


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
        return [text[slice(*span)] for _word, span in run]
    return [text[run[0][1][0] : run[-1][1][1]]]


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
