from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common.change_marks import CONTENT
from agent.common.change_marks import ChangeMark
from agent.common.change_marks import stored_marks
from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line
from knowledge_layer.chunk_positions import split_prefix

from .outline import _clause_of
from .ranges import _range_order
from .ranges import _without_overlap

_UNITS = ("m²", "m³", "kWh", "kW", "cm", "mm", "km", "kg", "m", "t", "%", "°C", "Lux", "dB", "Minuten", "Stunden")
_UNIT = "|".join(re.escape(unit) for unit in _UNITS)
_QUANTITY = re.compile(rf"(?<![\w.,])(\d+(?:[.,]\d+)*)\s*({_UNIT})(?![\w²³])")
_CLASSES = re.compile(r"\b(?:Gebäudeklassen?|GK)\s+(\d+(?:\s*(?:,|bis|und|oder|sowie)\s*\d+)*)")
_CLASS_UNIT = "GK"
_ITEM = re.compile(r"^[ \t]*(?:(?P<letter>[a-z]\))|(?P<dash>[-−–•]))[ \t]+", re.MULTILINE)
_WORD = re.compile(r"\w+")
_CONTEXT_WORDS = 6
_ITEM_CHARS = 90
_LEAD_CHARS = 320
_SAME_ITEM = 0.8
_SAME_CLAUSE = 0.5
_KEPT_SENTENCE = 0.7
_REARRANGED = 0.9
_SENTENCE_WORDS = 5
_SENTENCE = re.compile(r"(?<=[.;])\s+|[|•]|\n(?=[ \t]*(?:[a-z]\)|[-−–]))")
_KEPT_OF_OLD = 0.5
_DROPPED_WORDS = 3


@dataclass(frozen=True)
class Difference:
    said: str
    spans: tuple[tuple[int, int], ...]
    told: tuple[str, ...] = ()


@dataclass(frozen=True)
class _Value:
    unit: str
    value: str
    start: int
    end: int


@dataclass(frozen=True)
class _Item:
    label: str
    text: str
    start: int
    end: int
    under: _Item | None


def compared(old: Sequence[Any], new: Sequence[Any], missed_only: bool = False) -> dict[str, list[str]]:
    before, after = _by_clause(old), _by_clause(new)
    found: dict[str, list[str]] = {}
    for clause, (text, marks) in after.items():
        was = before.get(clause)
        listed = differences(was[0], text) if was is not None else []
        listed = missed(listed, marks) if missed_only else listed
        if listed:
            found[clause] = [item.said for item in listed]
    return found


def _by_clause(chunks: Sequence[Any]) -> dict[str, tuple[str, list[ChangeMark]]]:
    joined: dict[str, tuple[str, list[ChangeMark]]] = {}
    for chunk in _without_overlap(_range_order(chunks)):
        clause, content = _clause_of(chunk), getattr(chunk, "content", None) or ""
        if not clause:
            continue
        start = split_prefix(chunk)[0]
        text, marks = joined.get(clause, ("", []))
        shift = (len(text) + 1 if text else 0) - start
        stored = [mark for mark in stored_marks(chunk.metadata) or () if mark.end > start]
        moved = [ChangeMark(max(mark.start, start) + shift, mark.end + shift, mark.kind) for mark in stored]
        joined[clause] = (f"{text}\n{content[start:]}" if text else content[start:], [*marks, *moved])
    return joined


def differences(old: str, new: str) -> list[Difference]:
    if not _same_clause(_words(old), _words(new)):
        return []
    found = [*_changed_values(old, new), *_moved_items(old, new)]
    return [*found, *_gone(old, new, [one_line(told) for item in found for told in item.told])]


def missed(found: Sequence[Difference], marks: Sequence[ChangeMark]) -> list[Difference]:
    content = [mark for mark in marks if mark.kind == CONTENT]
    covered = lambda start, end: any(mark.start < end and start < mark.end for mark in content)  # noqa: E731
    return [item for item in found if not item.spans or not all(covered(start, end) for start, end in item.spans)]


def quoted(text: str, limit: int) -> str:
    line = one_line(text).rstrip(" ,;:.")
    if len(line) > limit:
        line = f"{line[:limit].rsplit(' ', 1)[0].rstrip(',;: ')} …"
    return named(line, None)


def _values(text: str) -> list[_Value]:
    values = [_Value(found[2], found[1], found.start(), found.end()) for found in _QUANTITY.finditer(text)]
    named_classes = _CLASSES.finditer(text)
    classes = [_Value(_CLASS_UNIT, " ".join(found[1].split()), found.start(), found.end()) for found in named_classes]
    return sorted([*values, *classes], key=lambda value: value.start)


def _changed_values(old: str, new: str) -> list[Difference]:
    before, after = _values(old), _values(new)
    held = {(value.unit, value.value) for value in before}
    now = {(value.unit, value.value) for value in after}
    gone = list(dict.fromkeys((value.unit, value.value) for value in before if (value.unit, value.value) not in now))
    shown: dict[tuple[str, str], str] = {}
    for value in before:
        shown.setdefault((value.unit, value.value), old[value.start : value.end])
    added: dict[tuple[str, str], list[_Value]] = {}
    for value in after:
        if (value.unit, value.value) not in held:
            added.setdefault((value.unit, value.value), []).append(value)
    found = []
    for unit in dict.fromkeys(unit for unit, _ in gone):
        was = [value for each, value in gone if each == unit]
        became = [values for (each, _), values in added.items() if each == unit]
        found += [
            _changed(new, unit, old_value, value, shown[unit, old_value]) for old_value, value in zip(was, became)
        ]
    return found


def _changed(text: str, unit: str, was: str, values: Sequence[_Value], told: str) -> Difference:
    first = values[0]
    lead = " ".join(text[: first.start].split()[-_CONTEXT_WORDS:])
    shown = f"{_shown(unit, was)} → {_shown(unit, first.value)}"
    said = f"{shown} ({quoted(f'… {lead} {text[first.start : first.end]}', _LEAD_CHARS)})"
    return Difference(said, tuple((value.start, value.end) for value in values), (told,))


def _shown(unit: str, value: str) -> str:
    return f"GK {value}" if unit == _CLASS_UNIT else f"{value} {unit}"


def _items(text: str) -> list[_Item]:
    found = list(_ITEM.finditer(text))
    items: list[_Item] = []
    lettered: _Item | None = None
    for at, item in enumerate(found):
        end = found[at + 1].start() if at + 1 < len(found) else len(text)
        end = min(end, _paragraph_end(text, item.end()))
        label = item["letter"] or "-"
        read = _Item(label, text[item.end() : end].strip(), item.start(), end, None if item["letter"] else lettered)
        lettered = read if item["letter"] else lettered
        items.append(read)
    return items


def _paragraph_end(text: str, start: int) -> int:
    blank = text.find("\n\n", start)
    return len(text) if blank < 0 else blank


def _words(text: str) -> list[str]:
    return [word.casefold() for word in _WORD.findall(text)]


def _share(part: Sequence[str], whole: Sequence[str]) -> float:
    kept = set(whole)
    return sum(word in kept for word in part) / max(len(part), 1)


def _moved_items(old: str, new: str) -> list[Difference]:
    after = _items(new)
    found = []
    for item in _items(old):
        words = _words(item.text)
        match = next((other for other in after if _same(words, _words(other.text))), None)
        if match is None or (item.under is None) == (match.under is None) or match.under is None:
            continue
        found.append(Difference(_moved(item, match, words), ((match.start, match.end),), (item.text,)))
    return found


def _same_clause(old: Sequence[str], new: Sequence[str]) -> bool:
    before, after = set(old), set(new)
    return 2 * len(before & after) >= _SAME_CLAUSE * (len(before) + len(after))


def _same(old: Sequence[str], new: Sequence[str]) -> bool:
    return bool(new) and _share(new, old) >= _SAME_ITEM and _share(old, new) >= _KEPT_OF_OLD


def _moved(item: _Item, match: _Item, words: Sequence[str]) -> str:
    under = match.under
    lead = f" ({quoted(under.text, _LEAD_CHARS)})" if under is not None else ""
    said = f"{item.label} {quoted(item.text, _ITEM_CHARS)} now stands under {under.label if under else '-'}{lead}"
    kept = _words(match.text)
    common = next((at for at, (one, other) in enumerate(zip(words, kept)) if one != other), min(len(words), len(kept)))
    dropped = _tail(item.text, len(words) - common)
    return f"{said}, without its own {quoted(dropped, _ITEM_CHARS)}" if len(words) - common >= _DROPPED_WORDS else said


def _tail(text: str, count: int) -> str:
    spans = list(_WORD.finditer(text))
    return text[spans[-count].start() :].strip() if 0 < count <= len(spans) else ""


def _sentences(text: str) -> list[str]:
    return [piece.strip() for piece in _SENTENCE.split(text) if len(_words(piece)) >= _SENTENCE_WORDS]


def _gone(old: str, new: str, told: Sequence[str]) -> list[Difference]:
    now = [_words(sentence) for sentence in _sentences(new)]
    everywhere = _words(new)
    found = []
    for sentence in _sentences(old):
        words, line = _words(sentence), one_line(sentence)
        if any(part in line or line in part for part in told):
            continue
        kept = _share(words, everywhere) >= _REARRANGED or any(_share(words, other) >= _KEPT_SENTENCE for other in now)
        if not kept:
            found.append(Difference(f"no longer says {quoted(sentence, _LEAD_CHARS)}", ()))
    return found
