from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

from agent.common.change_marks import CONTENT
from agent.common.change_marks import ChangeMark
from agent.common.change_marks import stored_marks
from agent.common.change_marks import unread_for_marks
from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line
from knowledge_layer.chunk_positions import split_prefix

from .cells import read_rows
from .cells import without_tables
from .outline import _clause_of
from .ranges import _range_order
from .ranges import _without_overlap
from .sentence_breaks import content_start
from .sentence_breaks import leading_label
from .sentence_breaks import leading_label_end
from .sentence_breaks import number_kept
from .sentence_breaks import period_continues
from .table_changes import ADDED_COLUMN
from .table_changes import ADDED_ROW
from .table_changes import CELL
from .table_changes import GONE_COLUMN
from .table_changes import GONE_ROW
from .table_changes import LABEL
from .table_changes import REWRITTEN
from .table_changes import Change
from .table_changes import compared_rows

_UNITS = ("m²", "m³", "kWh", "kW", "cm", "mm", "km", "kg", "m", "t", "%", "‰", "°C", "Lux", "dB", "Minuten", "Stunden")
_UNIT = "|".join(re.escape(unit) for unit in _UNITS)
_SYMBOL_UNITS = frozenset({"%", "‰"})
_QUANTITY = re.compile(rf"(?<![\w.,])(\d+(?:[.,]\d+)*)\s*({_UNIT})(?![\w²³])")
_CLASSES = re.compile(r"\b(?:Gebäudeklassen?|GK)\s+(\d+(?:\s*(?:,|bis|und|oder|sowie)\s*\d+)*)")
_CLASS_UNIT = "GK"
_ITEM = re.compile(r"^[ \t]*(?:(?P<letter>[a-z]\))|(?P<dash>[-−–•]))[ \t]+", re.MULTILINE)
_WORD = re.compile(r"\w+|[<>≤≥%‰]")
_SIGN = re.compile(r"[<>≤≥]")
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
_SAME_PLACE = 0.5
_PIECES = 3
_CELL_CHARS = 90
_NAME_CHARS = 60
_LONG_WORD = 5
_EDGE_WORDS = frozenset({"und", "oder", "sowie", "bzw"})
_CONDITION_WORDS = frozenset(
    {"wenn", "sofern", "falls", "soweit", "ausgenommen", "außer", "nur", "bei", "mindestens", "höchstens", "mehr"}
)
_NUMBER = re.compile(r"\d")

Span = tuple[int, int]


@dataclass(frozen=True)
class Difference:
    said: str
    spans: tuple[Span, ...]
    told: tuple[Span, ...] = ()
    sentence: str = ""


@dataclass(frozen=True)
class _Value:
    unit: str
    value: str
    start: int
    end: int
    number: Span


@dataclass(frozen=True)
class _Item:
    label: str
    text: str
    start: int
    end: int
    under: _Item | None


def _by_clause(chunks: Sequence[Any]) -> dict[str, tuple[str, list[ChangeMark], bool]]:
    joined: dict[str, tuple[str, list[ChangeMark], bool]] = {}
    for chunk in _without_overlap(_range_order(chunks)):
        clause, content = _clause_of(chunk), getattr(chunk, "content", None) or ""
        if not clause:
            continue
        start = split_prefix(chunk)[0]
        text, marks, unread = joined.get(clause, ("", [], False))
        shift = (len(text) + 1 if text else 0) - start
        stored = [mark for mark in stored_marks(chunk.metadata) or () if mark.end > start]
        moved = [ChangeMark(max(mark.start, start) + shift, mark.end + shift, mark.kind) for mark in stored]
        joined_text = f"{text}\n{content[start:]}" if text else content[start:]
        joined[clause] = (joined_text, [*marks, *moved], unread or unread_for_marks(chunk))
    return joined


def differences(old: str, new: str, below: str = "") -> list[Difference]:
    if not _same_clause(_words(old), _words(new)):
        return []
    rows = read_rows(old), read_rows(new)
    both = bool(rows[0]) and bool(rows[1])
    prose_old, prose_new = (without_tables(old), without_tables(new)) if both else (old, new)
    found = [
        *_changed_values(prose_old, prose_new),
        *_changed_signs(prose_old, prose_new),
        *_moved_items(prose_old, prose_new),
    ]
    told = [told for item in found for told in item.told]
    kept = f"{below}\n{new}" if both else below
    dropped, dropped_old = _dropped(prose_old, prose_new, told, kept)
    gone = [item for item in _gone(prose_old, prose_new, told, kept) if item.sentence not in dropped_old]
    found += [*gone, *dropped]
    return [*found, *(_tabled(*rows) if both else [])]


def _tabled(old: Any, new: Any) -> list[Difference]:
    changes = compared_rows(old, new)
    grouped: dict[tuple[str, tuple[tuple[str, str], ...]], list[Change]] = {}
    for change in (change for change in changes if change.kind == CELL):
        grouped.setdefault((change.row, change.pieces), []).append(change)
    shaped = [_shape(change) for change in changes if change.kind not in (CELL, LABEL)]
    shaped += [_relabelled(change) for change in changes if change.kind == LABEL]
    cells: dict[str, Difference] = {}
    for found in (_cell(group) for group in grouped.values()):
        twin = cells.get(found.said)
        cells[found.said] = Difference(found.said, (*twin.spans, *found.spans)) if twin else found
    return list({found.said: found for found in [*shaped, *cells.values()]}.values())


def _shape(change: Change) -> Difference:
    row, column = quoted(change.row, _NAME_CHARS), quoted(change.column, _NAME_CHARS)
    said = {
        ADDED_ROW: f"adds row {row}",
        GONE_ROW: f"no longer has row {row}",
        ADDED_COLUMN: f"adds column {column}",
        GONE_COLUMN: f"no longer has column {column}",
        REWRITTEN: "rewritten; its rows no longer line up one to one with the old table",
    }[change.kind]
    return Difference(f"table: {said}", change.spans)


def _relabelled(change: Change) -> Difference:
    if change.pieces:
        listed = "; ".join(_piece(was, now) for was, now in change.pieces[:_PIECES])
        return Difference(f"table row {quoted(change.row, _NAME_CHARS)}: {listed}", change.spans)
    said = f"table row {quoted(change.row, _CELL_CHARS)} now reads {quoted(change.column, _CELL_CHARS)}"
    return Difference(said, change.spans)


def _cell(group: Sequence[Change]) -> Difference:
    first = group[0]
    where = " and ".join(dict.fromkeys(quoted(change.column, _NAME_CHARS) for change in group))
    pieces = list(dict.fromkeys(_piece(was, now) for was, now in first.pieces))
    shown, more = pieces[:_PIECES], len(pieces) - _PIECES
    listed = "; ".join([*shown, *([f"{more} more"] if more > 0 else [])])
    said = f"table row {quoted(first.row, _NAME_CHARS)}, {where}: {listed}"
    return Difference(said, tuple(span for change in group for span in change.spans))


def _piece(was: str, now: str) -> str:
    if was and now:
        return f"{quoted(was, _CELL_CHARS)} → {quoted(now, _CELL_CHARS)}"
    return f"adds {quoted(now, _CELL_CHARS)}" if now else f"no longer {quoted(was, _CELL_CHARS)}"


def missed(found: Sequence[Difference], marks: Sequence[ChangeMark], text: str) -> list[Difference]:
    content = [mark for mark in marks if mark.kind == CONTENT]
    return [item for item in found if not item.spans or not all(_shown_by(text, span, content) for span in item.spans)]


def _shown_by(text: str, span: Span, content: Sequence[ChangeMark]) -> bool:
    shown = [at for at in range(*span) if not text[at].isspace()]
    return all(any(mark.start <= at < mark.end for mark in content) for at in shown)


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
    return sorted([*values, *classes], key=lambda value: value.start)


def _changed_values(old: str, new: str) -> list[Difference]:
    before, after = _values(old), _values(new)
    used: set[tuple[str, int]] = set()
    pairs = [*_paired(old, before, new, after, True, used), *_paired(old, before, new, after, False, used)]
    left = [now for other, now in enumerate(after) if ("new", other) not in used]
    found = [_changed(old, new, was, now, left) for was, now in pairs if was.value != now.value or was.unit != now.unit]
    found += [
        _value_dropped(old, was)
        for at, was in enumerate(before)
        if ("old", at) not in used and was.unit in _SYMBOL_UNITS and number_kept(was.value, new)
    ]
    found += [
        _value_added(new, now)
        for other, now in enumerate(after)
        if ("new", other) not in used and now.unit in _SYMBOL_UNITS and number_kept(now.value, old)
    ]
    return found


def _value_dropped(old: str, was: _Value) -> Difference:
    lead = " ".join(old[: was.start].split()[-_CONTEXT_WORDS:])
    shown = quoted(_shown(was.unit, was.value), _LEAD_CHARS)
    context = quoted(f"… {lead} {old[was.start : was.end]}", _LEAD_CHARS)
    return Difference(f"drops {shown} ({context})", ())


def _value_added(new: str, now: _Value) -> Difference:
    lead = " ".join(new[: now.start].split()[-_CONTEXT_WORDS:])
    shown = quoted(_shown(now.unit, now.value), _LEAD_CHARS)
    context = quoted(f"… {lead} {new[now.start : now.end]}", _LEAD_CHARS)
    return Difference(f"adds {shown} ({context})", ((now.start, now.end),))


def _paired(
    old: str, before: Sequence[_Value], new: str, after: Sequence[_Value], equal: bool, used: set[tuple[str, int]]
) -> list[tuple[_Value, _Value]]:
    candidates = [
        (*_likeness(old, was, new, now), -abs(was.start - now.start), at, other)
        for at, was in enumerate(before)
        for other, now in enumerate(after)
        if _matches(was, now, equal)
    ]
    pairs = []
    for _both, best, _near, at, other in sorted(candidates, reverse=True):
        if (equal or best >= _SAME_PLACE) and not {("old", at), ("new", other)} & used:
            used |= {("old", at), ("new", other)}
            pairs.append((before[at], after[other]))
    return pairs


def _matches(was: _Value, now: _Value, equal: bool) -> bool:
    if was.unit == now.unit:
        return (was.value == now.value) == equal
    return not equal and was.unit in _SYMBOL_UNITS and now.unit in _SYMBOL_UNITS


_NOISE_LINE = re.compile(r"[~^\\{}\[\]✓|]|:::|;;;")


def _meaningful_sign(text: str, found: re.Match[str]) -> bool:
    after = text[found.end() : found.end() + 16]
    if not re.match(r"\s*\d", after):
        return False
    start = text.rfind("\n", 0, found.start()) + 1
    end = text.find("\n", found.start())
    line = text[start : len(text) if end < 0 else end]
    if _NOISE_LINE.search(line):
        return False
    words = re.findall(r"[A-Za-zÄÖÜäöüß]{2,}", line)
    lower = [word for word in words if any(char.islower() for char in word)]
    if len(lower) >= 2:
        return True
    if len(lower) != 1 or any(char.isupper() for char in lower[0][1:]):
        return False
    number = re.match(r"\s*(\d+(?:[.,]\d+)?)", after)
    if number is None:
        return False
    value = number.group(1)
    return "," in value or "." in value or int(value) < 10


def _changed_signs(old: str, new: str) -> list[Difference]:
    before = [found for found in _SIGN.finditer(old) if _meaningful_sign(old, found)]
    after = [found for found in _SIGN.finditer(new) if _meaningful_sign(new, found)]
    if not before and not after:
        return []
    matcher = SequenceMatcher(None, [found[0] for found in before], [found[0] for found in after], autojunk=False)
    found: list[Difference] = []
    for kind, first, last, start, end in matcher.get_opcodes():
        if kind == "equal":
            continue
        found += _sign_block(old, new, before[first:last], after[start:end], kind)
    return found


def _sign_block(
    old: str, new: str, before: Sequence[re.Match[str]], after: Sequence[re.Match[str]], kind: str
) -> list[Difference]:
    if kind == "insert":
        return [_sign_added(new, now) for now in after]
    if kind == "delete":
        return [_sign_dropped(old, was) for was in before]
    paired = min(len(before), len(after))
    found = [_sign(old, new, before[at], after[at]) for at in range(paired) if before[at][0] != after[at][0]]
    found += [_sign_dropped(old, was) for was in before[paired:]]
    found += [_sign_added(new, now) for now in after[paired:]]
    return found


def _sign(old: str, new: str, was: re.Match[str], now: re.Match[str]) -> Difference:
    lead = " ".join(new[: now.start()].split()[-_CONTEXT_WORDS:])
    shown = f"{quoted(was[0], _LEAD_CHARS)} → {quoted(now[0], _LEAD_CHARS)}"
    said = f"{shown} ({quoted(f'… {lead} {now[0]}', _LEAD_CHARS)})"
    return Difference(said, ((now.start(), now.end()),))


def _sign_added(new: str, now: re.Match[str]) -> Difference:
    lead = " ".join(new[: now.start()].split()[-_CONTEXT_WORDS:])
    shown = quoted(now[0], _LEAD_CHARS)
    said = f"adds {shown} ({quoted(f'… {lead} {now[0]}', _LEAD_CHARS)})"
    return Difference(said, ((now.start(), now.end()),))


def _sign_dropped(old: str, was: re.Match[str]) -> Difference:
    lead = " ".join(old[: was.start()].split()[-_CONTEXT_WORDS:])
    shown = quoted(was[0], _LEAD_CHARS)
    said = f"drops {shown} ({quoted(f'… {lead}', _LEAD_CHARS)})"
    return Difference(said, ())


def _likeness(old: str, was: _Value, new: str, now: _Value) -> tuple[float, float]:
    lead = _dice(_around(old[: was.start], -1), _around(new[: now.start], -1))
    trail = _dice(_around(old[was.end :], 1), _around(new[now.end :], 1))
    return lead + trail, max(lead, trail)


def _around(text: str, side: int) -> set[str]:
    words = [word for word in _words(text) if not _NUMBER.search(word) and len(word) > 1]
    return set(words[-_CONTEXT_WORDS:] if side < 0 else words[:_CONTEXT_WORDS])


def _dice(one: set[str], other: set[str]) -> float:
    return 2 * len(one & other) / (len(one) + len(other)) if one or other else 0.0


def _changed(old: str, new: str, was: _Value, now: _Value, left: Sequence[_Value]) -> Difference:
    lead = " ".join(new[: now.start].split()[-_CONTEXT_WORDS:])
    shown = _changed_shown(was, now)
    said = f"{shown} ({quoted(f'… {lead} {new[now.start : now.end]}', _LEAD_CHARS)})"
    alike = [other for other in left if other.value == now.value and _likeness(old, was, new, other)[1] >= _SAME_PLACE]
    spans = [span for value in (now, *alike) for span in _differing(new, value, was.value)]
    return Difference(said, tuple(spans), ((was.start, was.end),))


def _differing(text: str, value: _Value, was: str) -> list[Span]:
    kept = set(was.split())
    start = value.number[0]
    parts = [(start + part.start(), start + part.end()) for part in re.finditer(r"\S+", text[slice(*value.number)])]
    differing = [(low, high) for low, high in parts if text[low:high] not in kept]
    return differing or [value.number]


def _changed_shown(was: _Value, now: _Value) -> str:
    before, after = _shown(was.unit, was.value), _shown(now.unit, now.value)
    if was.unit != now.unit:
        before, after = quoted(before, _LEAD_CHARS), quoted(after, _LEAD_CHARS)
    return f"{before} → {after}"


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
        alike = [other for other in after if _same(words, _words(other.text))]
        match = next((other for other in alike if _same_parent(item.under, other.under)), next(iter(alike), None))
        if match is None or match.under is None or _same_parent(item.under, match.under):
            continue
        found.append(Difference(_moved(item, match, words), ((match.start, match.end),), ((item.start, item.end),)))
    return found


def _same_parent(was: _Item | None, now: _Item) -> bool:
    return was is not None and _same(_words(was.text), _words(now.text))


def _same_clause(old: Sequence[str], new: Sequence[str]) -> bool:
    before, after = set(old), set(new)
    return 2 * len(before & after) >= _SAME_CLAUSE * (len(before) + len(after))


def _same(old: Sequence[str], new: Sequence[str]) -> bool:
    return bool(new) and _share(new, old) >= _SAME_ITEM and _share(old, new) >= _KEPT_OF_OLD


def _moved(item: _Item, match: _Item, words: Sequence[str]) -> str:
    under = match.under
    lead = f" ({quoted(under.text, _LEAD_CHARS)})" if under is not None else ""
    said = f"{item.label} {quoted(item.text, _ITEM_CHARS)} now stands under {under.label if under else '-'}{lead}"
    removed = _removed(words, _words(match.text))
    if sum(end - start for start, end in removed) < _DROPPED_WORDS:
        return said
    spans = list(_WORD.finditer(item.text))
    dropped = " … ".join(item.text[spans[start].start() : spans[end - 1].end()] for start, end in removed)
    return f"{said}, without its own {quoted(dropped, _ITEM_CHARS)}"


def _removed(words: Sequence[str], kept: Sequence[str]) -> list[Span]:
    steps = SequenceMatcher(None, words, kept, autojunk=False).get_opcodes()
    return [(start, end) for kind, start, end, _from, _to in steps if kind in ("delete", "replace")]


def _sentences(text: str) -> list[tuple[Span, str]]:
    found, at = [], 0
    for cut in [*_SENTENCE.finditer(text), None]:
        if cut is not None and _soft_break(text, cut):
            continue
        end = cut.start() if cut else len(text)
        if len(_words(text[at:end])) >= _SENTENCE_WORDS:
            found.append(((at, end), text[at:end].strip()))
        at = cut.end() if cut else end
    return found


def _soft_break(text: str, cut: re.Match[str]) -> bool:
    return (
        cut.start() > 0
        and text[cut.start()].isspace()
        and text[cut.start() - 1] == "."
        and period_continues(text, cut.start() - 1)
    )


def _table_row(text: str, start: int, end: int) -> bool:
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", end)
    return "|" in text[line_start : len(text) if line_end < 0 else line_end]


def _compared(text: str, start: int, end: int, sentence: str) -> str:
    if start:
        cut = content_start(sentence) if "\n\n" in sentence[:160] or " › " in sentence[:160] else 0
        return sentence[cut:] if cut else sentence
    return text[content_start(text) : end].strip()


def _gone(old: str, new: str, told: Sequence[Span], below: str) -> list[Difference]:
    now = [(_words(s), _words(_compared(t, a, b, s))) for t in (new, below) for (a, b), s in _sentences(t)]
    everywhere = [*_words(new), *_words(below)]
    found, merged = [], []
    heading = content_start(old) > 0
    for (start, end), sentence in _sentences(old):
        if _table_row(old, start, end):
            continue
        shown = _compared(old, start, end, sentence)
        full, words = _words(sentence), _words(shown)
        if any(start < told_end and told_start < end for told_start, told_end in told):
            continue
        kept = (_share(full, everywhere) >= _REARRANGED and _share(words, everywhere) >= _REARRANGED) or any(
            _share(full, other) >= _KEPT_SENTENCE and _share(words, body) >= _KEPT_SENTENCE for other, body in now
        )
        if not kept:
            item = Difference(f"no longer says {quoted(shown, _LEAD_CHARS)}", (), sentence=sentence)
            (merged if heading and start == 0 else found).append(item)
    return [*found, *merged]


def _drop_body(other: tuple, old_label: str) -> tuple[str, list[str]]:
    return (other[3], other[4]) if other[5] and other[5] != old_label else (other[0], other[2])


def _dropped(old: str, new: str, told: Sequence[Span], below: str) -> tuple[list[Difference], set[str]]:
    now = []
    for (start, end), sentence in _sentences(new):
        body = _compared(new, start, end, sentence)
        label = leading_label(body)
        stripped = body[leading_label_end(body) :].lstrip() if label else body
        now.append((body, _words(sentence), _words(body), stripped, _words(stripped), label))
    everywhere, beneath = set(_words(new)), " ".join(_words(below))
    found, dropped_from = [], set()
    for (start, end), sentence in _sentences(old):
        if _table_row(old, start, end):
            continue
        compared = _compared(old, start, end, sentence)
        full, words = _words(sentence), _words(compared)
        old_label = leading_label(compared)
        best = max(now, key=lambda o: _share(full, o[1]) + _share(words, _drop_body(o, old_label)[1]), default=None)
        overlaps = any(start < told_end and told_start < end for told_start, told_end in told)
        if overlaps or best is None:
            continue
        other = best
        match_body, match_words = _drop_body(other, old_label)
        if _share(full, other[1]) < _KEPT_OF_OLD or _share(words, match_words) < _KEPT_OF_OLD:
            continue
        trailing = _share(full, other[1]) < _KEPT_SENTENCE and _share(words, match_words) < _KEPT_SENTENCE
        added = _sentence_drops(compared, words, match_body, match_words, everywhere, beneath, trailing)
        if added:
            dropped_from.add(sentence)
            found += added
    return found, dropped_from


def _sentence_drops(
    compared: str, words: Sequence[str], body: str, kept: Sequence[str], everywhere: set[str], beneath: str, tail: bool
) -> list[Difference]:
    found = []
    for cut in _cuts(words, kept):
        if not _is_condition(words[cut[0] : cut[1]], everywhere):
            continue
        if " ".join(words[cut[0] : cut[1]]) in beneath or (tail and cut[1] == len(words)):
            continue
        item = _drop(compared, body, cut)
        if item is not None:
            found.append(item)
    return found


def _cuts(words: Sequence[str], kept: Sequence[str]) -> list[tuple[int, int, int, int]]:
    cuts = []
    for kind, start, end, first, last in SequenceMatcher(None, words, kept, autojunk=False).get_opcodes():
        if kind not in ("delete", "replace"):
            continue
        while kind == "delete" and end < len(words) and words[start] == words[end]:
            start, end, first, last = start + 1, end + 1, first + 1, last + 1
        cuts.append((start, end, first, last))
    return cuts


def _is_condition(run: Sequence[str], everywhere: set[str]) -> bool:
    long = [word for word in run if len(word) >= _LONG_WORD or _NUMBER.search(word)]
    absent = [word for word in run if word not in everywhere]
    named = any(_NUMBER.search(word) or word in _CONDITION_WORDS for word in absent)
    gone = [word for word in long if word not in everywhere]
    return len(run) >= _DROPPED_WORDS and named and bool(gone) and 2 * len(gone) >= len(long)


def _drop(sentence: str, now: str, cut: tuple[int, int, int, int]) -> Difference | None:
    spans, start, end, first, last = list(_WORD.finditer(sentence)), *cut
    while start < end - 1 and spans[start][0].casefold() in _EDGE_WORDS:
        start += 1
    while end > start + 1 and spans[end - 1][0].casefold() in _EDGE_WORDS:
        end -= 1
    if start >= len(spans) or end <= start:
        return None
    dropped = sentence[spans[start].start() : spans[end - 1].end()]
    lead = sentence[spans[max(0, start - _CONTEXT_WORDS)].start() : spans[start - 1].end()] if start else ""
    if not dropped or not lead:
        return None
    context = quoted(f"… {lead}", _LEAD_CHARS)
    if first >= last:
        return Difference(f"drops {quoted(dropped, _LEAD_CHARS)} after {context}", ())
    words = list(_WORD.finditer(now))
    if first >= len(words) or last > len(words):
        return None
    put = now[words[first].start() : words[last - 1].end()]
    if not put:
        return None
    return Difference(f"{quoted(dropped, _LEAD_CHARS)} → {quoted(put, _LEAD_CHARS)} after {context}", ())
