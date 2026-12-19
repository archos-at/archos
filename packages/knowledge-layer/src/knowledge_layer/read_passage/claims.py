from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line

_UNITS = ("m²", "m³", "kWh", "kW", "cm", "mm", "km", "kg", "m", "t", "%", "°C", "Lux", "dB", "Minuten", "Stunden")
_UNIT = "|".join(re.escape(unit) for unit in _UNITS)
_QUANTITY = re.compile(rf"(?<![\w.,])(\d+(?:[.,]\d+)*)\s*({_UNIT})(?![\w²³])")
_CLASSES = re.compile(r"\b(?:Gebäudeklassen?|GK)\s+(\d+(?:\s*(?:,|bis|und|oder|sowie)\s*\d+)*)")
_CLASS_UNIT = "GK"
_WORD = re.compile(r"\w+")
_NUMBER = re.compile(r"\d")
_CONTEXT_WORDS = 6
_LEAD_CHARS = 320
_SAME_PLACE = 0.5

Span = tuple[int, int]


@dataclass(frozen=True)
class Difference:
    said: str
    spans: tuple[Span, ...]
    told: tuple[Span, ...] = ()


@dataclass(frozen=True)
class _Value:
    unit: str
    value: str
    start: int
    end: int
    number: Span
    lead: frozenset[str] = frozenset()
    trail: frozenset[str] = frozenset()


def quoted(text: str, limit: int) -> str:
    line = one_line(text)
    line = line.rstrip(" ,;:.") or line.strip()
    if len(line) > limit:
        line = f"{line[:limit].rsplit(' ', 1)[0].rstrip(',;: ')} …"
    return named(line, None)


def _values(text: str) -> list[_Value]:
    quantities = _QUANTITY.finditer(text)
    values = [_Value(found[2], found[1], found.start(), found.end(), found.span(1)) for found in quantities]
    named_classes = _CLASSES.finditer(text)
    classes = [
        _Value(_CLASS_UNIT, " ".join(found[1].split()), found.start(), found.end(), found.span(1))
        for found in named_classes
    ]
    ordered = sorted([*values, *classes], key=lambda value: value.start)
    words = _context_words(text)
    return [
        _Value(
            value.unit,
            value.value,
            value.start,
            value.end,
            value.number,
            frozenset(_around(words, value.start, -1)),
            frozenset(_around(words, value.end, 1)),
        )
        for value in ordered
    ]


def _context_words(text: str) -> list[tuple[int, str]]:
    found = ((match.start(), match.group(0).casefold()) for match in _WORD.finditer(text))
    return [(at, word) for at, word in found if not _NUMBER.search(word) and len(word) > 1]


def _around(words: Sequence[tuple[int, str]], at: int, side: int) -> set[str]:
    chosen = [entry for entry in words if entry[0] < at][-_CONTEXT_WORDS:]
    if side >= 0:
        chosen = [entry for entry in words if entry[0] >= at][:_CONTEXT_WORDS]
    return {word for _start, word in chosen}


def _changed_values(old: str, new: str) -> list[Difference]:
    before, after = _values(old), _values(new)
    used: set[tuple[str, int]] = set()
    pairs = [*_paired(before, after, True, used), *_paired(before, after, False, used)]
    left = [now for other, now in enumerate(after) if ("new", other) not in used]
    return [_changed(old, new, was, now, left) for was, now in pairs if was.value != now.value]


def _paired(
    before: Sequence[_Value], after: Sequence[_Value], equal: bool, used: set[tuple[str, int]]
) -> list[tuple[_Value, _Value]]:
    candidates = [
        (*_likeness(was, now), -abs(was.start - now.start), at, other)
        for at, was in enumerate(before)
        for other, now in enumerate(after)
        if was.unit == now.unit and (was.value == now.value) == equal
    ]
    pairs = []
    for _both, best, _near, at, other in sorted(candidates, reverse=True):
        if (equal or best >= _SAME_PLACE) and not {("old", at), ("new", other)} & used:
            used |= {("old", at), ("new", other)}
            pairs.append((before[at], after[other]))
    return pairs


def _likeness(was: _Value, now: _Value) -> tuple[float, float]:
    lead = _dice(was.lead, now.lead)
    trail = _dice(was.trail, now.trail)
    return lead + trail, max(lead, trail)


def _dice(one: set[str], other: set[str]) -> float:
    return 2 * len(one & other) / (len(one) + len(other)) if one or other else 0.0


def _changed(old: str, new: str, was: _Value, now: _Value, left: Sequence[_Value]) -> Difference:
    lead = " ".join(new[: now.start].split()[-_CONTEXT_WORDS:])
    shown = f"{_shown(was.unit, was.value)} → {_shown(now.unit, now.value)}"
    said = f"{shown} ({quoted(f'… {lead} {new[now.start : now.end]}', _LEAD_CHARS)})"
    alike = [other for other in left if other.value == now.value and _likeness(was, other)[1] >= _SAME_PLACE]
    spans = [span for value in (now, *alike) for span in _differing(new, value, was.value)]
    return Difference(said, tuple(spans), ((was.start, was.end),))


def _differing(text: str, value: _Value, was: str) -> list[Span]:
    kept = set(was.split())
    start = value.number[0]
    parts = [(start + part.start(), start + part.end()) for part in re.finditer(r"\S+", text[slice(*value.number)])]
    differing = [(low, high) for low, high in parts if text[low:high] not in kept]
    return differing or [value.number]


def _shown(unit: str, value: str) -> str:
    return f"GK {value}" if unit == _CLASS_UNIT else f"{value} {unit}"
