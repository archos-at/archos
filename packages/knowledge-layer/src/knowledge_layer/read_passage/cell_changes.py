from __future__ import annotations

import re
from collections.abc import Sequence
from difflib import SequenceMatcher

from .cells import Cell
from .cells import Span
from .cells import key
from .cells import parts
from .cells import tokens

Pieces = tuple[tuple[str, str], ...]
Token = tuple[str, Span]
Span4 = tuple[int, int, int, int]

_BRIDGED = 2
_SHORT = 3
_CONTEXT = 3
_WHOLE_CHARS = 90
_BRACKETS = re.compile(r"[\s()\[\]]")


def cell_change(old: Cell, new: Cell) -> tuple[Pieces, tuple[Span, ...]]:
    if not key(old.text) or not key(new.text) or spaceless(old.text) == spaceless(new.text):
        return (), ()
    before, after = parts(old.text), parts(new.text)
    parted = len(before) > 1 and len(after) > 1
    if not parted:
        before, after = tokens(old.text), tokens(new.text)
    steps = SequenceMatcher(None, [word for word, _ in before], [word for word, _ in after], autojunk=False)
    runs = _runs(steps.get_opcodes(), 0 if parted else _BRIDGED)
    pieces, spans, refused = [], [], False
    for start, end, first, last in runs:
        was, now = _texts_of(old.text, before[start:end], parted), _texts_of(new.text, after[first:last], parted)
        marked = (
            _marked(after, first, last) if start == end else _marked(before, start, end) if first == last else False
        )
        named = [] if marked else _zipped(was, now)
        kept = [(one, other) for one, other in named if differ(one, other, old.text, new.text)]
        swapped = [(one, other) for one, other in named if one and other and differ(one, other)] if parted else []
        refused = refused or len(kept) < len(named)
        pieces += kept + [pair for pair in swapped if pair not in kept]
        spans += [(new.start + span[0], new.start + span[1]) for _word, span in after[first:last]] if named else []
    if parted or not (pieces or refused):
        return tuple(pieces), tuple(spans)
    same = sum(block.size for block in steps.get_matching_blocks())
    longest = max(len(before), len(after))
    if not (longest <= _SHORT or 2 * same < longest or refused):
        return tuple(pieces), tuple(spans)
    if max(len(old.text), len(new.text)) <= _WHOLE_CHARS:
        return ((old.text.strip(), new.text.strip()),), tuple(spans)
    return _in_context(old.text, new.text, before, after, runs), tuple(spans)


def spaceless(text: str) -> str:
    return _BRACKETS.sub("", key(text))


def differ(was: str, now: str, old: str = "", new: str = "") -> bool:
    gone = set(key(was).split()) - set(key(new or now).split())
    added = set(key(now).split()) - set(key(old or was).split())
    return bool(gone or added)


def _marked(words: Sequence[Token], start: int, end: int) -> bool:
    lone = [word for word, _span in words[start:end]]
    if len(lone) != 1 or len(lone[0]) != 1 or not lone[0].isdigit():
        return False
    if start == 0:
        return end < len(words) and words[end][0][:1].isdigit()
    return any(char.isdigit() for char in words[start - 1][0])


def _in_context(old: str, new: str, before: Sequence[Token], after: Sequence[Token], runs: Sequence[Span4]) -> Pieces:
    pieces = []
    for start, end, first, last in _widened(runs, len(before), len(after)):
        pieces.append((_quoted_run(old, before, start, end), _quoted_run(new, after, first, last)))
    return tuple(pieces)


def _widened(runs: Sequence[Span4], olds: int, news: int) -> list[Span4]:
    widened: list[list[int]] = []
    for start, end, first, last in runs:
        run = [
            max(0, start - _CONTEXT),
            min(olds, end + _CONTEXT),
            max(0, first - _CONTEXT),
            min(news, last + _CONTEXT),
        ]
        if widened and run[0] <= widened[-1][1] and run[2] <= widened[-1][3]:
            widened[-1][1], widened[-1][3] = run[1], run[3]
        else:
            widened.append(run)
    return [(start, end, first, last) for start, end, first, last in widened]


def _quoted_run(text: str, words: Sequence[Token], start: int, end: int) -> str:
    if start >= end:
        return ""
    shown = text[words[start][1][0] : words[end - 1][1][1]]
    return f"{'… ' if start else ''}{shown}{' …' if end < len(words) else ''}"


def _zipped(was: list[str], now: list[str]) -> list[tuple[str, str]]:
    return list(zip(was, now, strict=True)) if len(was) == len(now) else [(" • ".join(was), " • ".join(now))]


def _runs(opcodes: Sequence[tuple[str, int, int, int, int]], bridged: int) -> list[Span4]:
    runs: list[list[int]] = []
    for kind, start, end, first, last in opcodes:
        if kind == "equal":
            continue
        if runs and start - runs[-1][1] <= bridged and first - runs[-1][3] <= bridged:
            runs[-1][1], runs[-1][3] = end, last
        else:
            runs.append([start, end, first, last])
    return [(start, end, first, last) for start, end, first, last in runs]


def _texts_of(text: str, run: Sequence[Token], parted: bool) -> list[str]:
    if parted or not run:
        return [text[slice(*span)] for _word, span in run]
    return [text[run[0][1][0] : run[-1][1][1]]]
