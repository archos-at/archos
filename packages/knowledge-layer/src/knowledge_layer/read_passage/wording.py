from __future__ import annotations

import re
from collections import Counter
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
from .rewording import around
from .rewording import reworded
from .sentences import boundaries
from .table_changes import ADDED_COLUMN
from .table_changes import ADDED_ROW
from .table_changes import CELL
from .table_changes import GONE_COLUMN
from .table_changes import GONE_ROW
from .table_changes import LABEL
from .table_changes import REWRITTEN
from .table_changes import Change
from .table_changes import compared_rows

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
_SPLIT_COVERAGE = 0.8
_KEPT_OF_OLD = 0.5
_DROPPED_WORDS = 3
_SAME_PLACE = 0.5
_PIECES = 3
_CELL_CHARS = 90
_HEAD_CHARS = 60
_TAIL_CHARS = 80
_CLIPPED_CHARS = 160
_ORDINAL = re.compile(r"^\d+ of \d+$")
_NAME_CHARS = 60
_LONG_WORD = 5
_EDGE_WORDS = frozenset({"und", "oder", "sowie", "bzw"})
_TAKE_STOPWORDS = frozenset("und oder zu die der das den dem des in mit von für ist sind".split())
_CONDITION_WORDS = frozenset(
    {"wenn", "sofern", "falls", "soweit", "ausgenommen", "außer", "nur", "bei", "mindestens", "höchstens", "mehr"}
)
_NOT_CONTENT = frozenset(
    "nicht kein keine keinen keiner keines keinem muss müssen darf dürfen kann können soll sollen".split()
)
_NUMBER = re.compile(r"\d")
_YEAR = re.compile(r"^\d{4}$")
_YEAR_CUES = frozenset({"jahr", "jahre", "jahren", "seit", "im"})
_YEAR_AFTER = frozenset("und oder aber sowie gilt gelten galt galten ist sind war waren wird werden".split())

Span = tuple[int, int]
_Sentence = tuple[Span, str, Sequence[str]]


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
    for clause, (text, marks, unread) in after.items():
        was = before.get(clause)
        if was is None or (missed_only and unread):
            continue
        below = "\n".join(other for name, (other, _marks, _unread) in after.items() if name.startswith(f"{clause}."))
        listed = differences(was[0], text, below)
        listed = missed(listed, marks, text) if missed_only else listed
        if listed:
            found[clause] = [item.said for item in listed]
    return found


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
    found = [*_changed_values(prose_old, prose_new), *_moved_items(prose_old, prose_new)]
    told = [told for item in found for told in item.told]
    kept = f"{below}\n{new}" if both else below
    found += [*_gone(prose_old, prose_new, told, kept), *_dropped(prose_old, prose_new, told, kept)]
    return [*found, *(_tabled(*rows) if both else [])]


def _tabled(old: Any, new: Any) -> list[Difference]:
    changes = compared_rows(old, new)
    grouped: dict[tuple[str, str, str, tuple[tuple[str, str], ...]], list[Change]] = {}
    for change in (change for change in changes if change.kind == CELL):
        grouped.setdefault((change.row, change.which, change.place, change.pieces), []).append(change)
    shaped = [_shape(change) for change in changes if change.kind not in (CELL, LABEL)]
    shaped += [_relabelled(change) for change in changes if change.kind == LABEL]
    cells: dict[str, Difference] = {}
    for found in (_cell(group) for group in grouped.values()):
        twin = cells.get(found.said)
        cells[found.said] = Difference(found.said, (*twin.spans, *found.spans)) if twin else found
    return list({found.said: found for found in [*shaped, *cells.values()]}.values())


def _shape(change: Change) -> Difference:
    row, column = _row_named(change), quoted(change.column, _NAME_CHARS)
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
    said = f"table row {_row_named(first)}, {where}: {listed}"
    return Difference(said, tuple(span for change in group for span in change.spans))


def _row_named(change: Change) -> str:
    name = quoted(change.row, _NAME_CHARS)
    shown = change.which if _ORDINAL.match(change.which) else quoted(change.which, _NAME_CHARS)
    which = f" ({shown})" if change.which else ""
    place = f" (in the place of {quoted(change.place, _NAME_CHARS)})" if change.place else ""
    return f"{name}{which}{place}"


def _piece(was: str, now: str) -> str:
    was, now = _narrowed(one_line(was), one_line(now)) if was and now else (was, now)
    clipped = _clipped(was), _clipped(now)
    was, now = clipped if clipped[0] != clipped[1] else (was, now)
    if was and now:
        return f"{quoted(was, _CLIPPED_CHARS)} → {quoted(now, _CLIPPED_CHARS)}"
    return f"adds {quoted(now, _CLIPPED_CHARS)}" if now else f"no longer {quoted(was, _CLIPPED_CHARS)}"


def _narrowed(was: str, now: str) -> tuple[str, str]:
    if max(len(was), len(now)) <= _HEAD_CHARS + _TAIL_CHARS:
        return was, now
    return around(was, now, _CONTEXT_WORDS)


def _clipped(text: str) -> str:
    line = one_line(text)
    if len(line) <= _HEAD_CHARS + _TAIL_CHARS:
        return line
    head, tail = line[:_HEAD_CHARS].rsplit(" ", 1)[0], line[-_TAIL_CHARS:].split(" ", 1)[-1]
    return f"{head} … {tail}"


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
    return [_changed(old, new, was, now, left) for was, now in pairs if was.value != now.value]


def _paired(
    old: str, before: Sequence[_Value], new: str, after: Sequence[_Value], equal: bool, used: set[tuple[str, int]]
) -> list[tuple[_Value, _Value]]:
    candidates = [
        (*_likeness(old, was, new, now), -abs(was.start - now.start), at, other)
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
    shown = f"{_shown(was.unit, was.value)} → {_shown(now.unit, now.value)}"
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


def _sentences(text: str, fewest: int = _SENTENCE_WORDS) -> list[tuple[Span, str]]:
    found, at = [], 0
    for cut in [*boundaries(text), None]:
        end = cut.start() if cut else len(text)
        segment = text[at:end]
        sentence = segment.strip()
        if len(_words(sentence)) >= fewest:
            first = at + segment.find(sentence)
            found.append(((first, first + len(sentence)), sentence))
        at = cut.end() if cut else end
    return found


def _gone(old: str, new: str, told: Sequence[Span], below: str) -> list[Difference]:
    now = [_words(sentence) for _span, sentence in [*_sentences(new), *_sentences(below)]]
    everywhere = [*_words(new), *_words(below)]
    found = []
    for (start, end), sentence in _sentences(old):
        words = _words(sentence)
        if any(start < told_end and told_start < end for told_start, told_end in told):
            continue
        kept = _share(words, everywhere) >= _REARRANGED or any(_share(words, other) >= _KEPT_SENTENCE for other in now)
        if not kept:
            found.append(Difference(f"no longer says {quoted(sentence, _LEAD_CHARS)}", ()))
    return found


def _dropped(old: str, new: str, told: Sequence[Span], below: str) -> list[Difference]:
    now = [(span, sentence, _words(sentence)) for span, sentence in _sentences(new, 1)]
    everywhere, beneath = set(_words(new)), [_words(sentence) for _span, sentence in _sentences(below, 1)]
    runs = _word_runs(now)
    found = []
    for (start, end), sentence in _sentences(old):
        words = _words(sentence)
        if tuple(words) in runs:
            continue
        candidates = [*now, *_split_candidates(words, now, new)]
        best = max(candidates, key=lambda other: _share(words, other[2]), default=None)
        if best is None or _share(words, best[2]) < _KEPT_SENTENCE:
            continue
        conditions = [cut for cut in _cuts(words, best[2]) if _is_condition(words, cut, everywhere)]
        valid = [cut for cut in conditions if not _carried(words, cut, beneath)]
        kept_text = (old, f"{new}\n{below}")
        told_here = any(start < told_end and told_start < end for told_start, told_end in told)
        merged = best not in now
        found += _dropped_sentence(sentence, best, conditions, valid, kept_text, told_here, merged)
    return found


def _dropped_sentence(
    sentence: str,
    best: _Sentence,
    conditions: Sequence[tuple[int, int, int, int]],
    valid: Sequence[tuple[int, int, int, int]],
    kept_text: tuple[str, str],
    told_here: bool,
    merged: bool,
) -> list[Difference]:
    if told_here:
        return _told_sentence(sentence, best, valid, kept_text)
    if not conditions:
        pair = reworded(sentence, best[1], kept_text, _CONTEXT_WORDS)
        if pair:
            return [_quote_pair(pair, best)]
        return _merged_quote(sentence, best) if merged and _words(sentence) != list(best[2]) else []
    spans = list(_WORD.finditer(sentence))
    removed = [(spans[low].start(), spans[high - 1].end()) for low, high, _first, _last in conditions]
    reduced = _without_ranges(sentence, removed)
    pair = reworded(reduced, best[1], kept_text, _CONTEXT_WORDS, bounds=False)
    drops = [_drop(sentence, best[1], cut) for cut in valid]
    if pair is None:
        pair = reworded(reduced, best[1], kept_text, _CONTEXT_WORDS)
    if pair:
        pair = reworded(sentence, best[1], kept_text, _CONTEXT_WORDS) or pair
    return [*drops, _quote_pair(pair, best)] if pair else drops


def _split_candidates(words: Sequence[str], now: Sequence[_Sentence], text: str) -> list[_Sentence]:
    merged = []
    kept = Counter(words)
    for at in range(len(now)):
        _extend_split(merged, words, kept, now, at, text)
    return merged


def _extend_split(
    merged: list[_Sentence], words: Sequence[str], kept: Counter[str], now: Sequence[_Sentence], at: int, text: str
) -> None:
    remaining = kept.copy()
    if not _take(remaining, now[at][2]):
        return
    for stop in range(at + 1, min(len(now), at + 4)):
        if not _take(remaining, now[stop][2], stop == len(now) - 1):
            break
        low, high = now[at][0][0], now[stop][0][1]
        sentence = text[low:high]
        part = _words(sentence)
        if _token_share(words, part) >= _KEPT_SENTENCE and _token_share(part, words) >= _SPLIT_COVERAGE:
            merged.append(((low, high), sentence, part))


def _take(remaining: Counter[str], part: Sequence[str], final: bool = False) -> bool:
    meaningful = [word for word in part if word not in _TAKE_STOPWORDS]
    shared = sum(min(max(remaining[word], 0), count) for word, count in Counter(meaningful).items())
    if not meaningful or 2 * shared < len(meaningful) or (not final and 2 * shared == len(meaningful)):
        return False
    remaining.subtract(Counter(part))
    return True


def _token_share(part: Sequence[str], whole: Sequence[str]) -> float:
    kept = Counter(whole)
    return sum(min(kept[word], count) for word, count in Counter(part).items()) / max(len(part), 1)


def _merged_quote(sentence: str, best: _Sentence) -> list[Difference]:
    was, now = around(sentence, best[1], _CONTEXT_WORDS)
    return [Difference(f"{quoted(was, _LEAD_CHARS)} → {quoted(now, _LEAD_CHARS)}", _changed_new(sentence, best))]


def _changed_new(sentence: str, best: _Sentence) -> tuple[Span, ...]:
    words = list(_WORD.finditer(best[1]))
    steps = SequenceMatcher(None, _words(sentence), list(best[2]), autojunk=False).get_opcodes()
    offset = best[0][0]
    return tuple(
        (offset + words[first].start(), offset + words[last - 1].end())
        for kind, _start, _end, first, last in steps
        if kind in ("replace", "insert") and 0 <= first < last <= len(words)
    )


def _told_sentence(
    sentence: str,
    best: _Sentence,
    valid: Sequence[tuple[int, int, int, int]],
    kept_text: tuple[str, str],
) -> list[Difference]:
    if not valid:
        return []
    found = [_drop(sentence, best[1], cut) for cut in valid]
    pair = reworded(sentence, best[1], kept_text, _CONTEXT_WORDS)
    return [*found, _quote_pair(pair, best)] if pair else found


def _quote_pair(pair: tuple[str, str, tuple[Span, ...]], best: _Sentence) -> Difference:
    said, now_said, changed = pair
    offset = best[0][0]
    spans = tuple((offset + low, offset + high) for low, high in changed)
    return Difference(f"{quoted(said, _LEAD_CHARS)} → {quoted(now_said, _LEAD_CHARS)}", spans)


def _word_runs(now: Sequence[_Sentence]) -> set[tuple[str, ...]]:
    runs: set[tuple[str, ...]] = set()
    for at in range(len(now)):
        joined: list[str] = []
        for entry in now[at:]:
            joined.extend(entry[2])
            runs.add(tuple(joined))
    return runs


def _without_ranges(text: str, ranges: Sequence[Span]) -> str:
    parts, last = [], 0
    for start, end in sorted(ranges):
        parts.append(text[last:start])
        last = max(last, end)
    parts.append(text[last:])
    return "".join(parts)


def _carried(words: Sequence[str], cut: tuple[int, int, int, int], beneath: Sequence[Sequence[str]]) -> bool:
    run = words[cut[0] : cut[1]]
    rest = [word for word in [*words[: cut[0]], *words[cut[1] :]] if len(word) >= _LONG_WORD]
    subject = [word for word in words[: cut[0]] if len(word) >= _LONG_WORD]
    alone = [other for other in beneath if _has_run(other, run)]
    same = [other for other in alone if _share(subject, other) == 1 and _share(rest, other) >= _KEPT_OF_OLD]
    return bool(same) or any(_share(other, run) >= _KEPT_SENTENCE for other in alone)


def _has_run(words: Sequence[str], run: Sequence[str]) -> bool:
    size = len(run)
    return bool(size) and any(list(words[at : at + size]) == list(run) for at in range(len(words) - size + 1))


def _cuts(words: Sequence[str], kept: Sequence[str]) -> list[tuple[int, int, int, int]]:
    cuts = []
    for kind, start, end, first, last in SequenceMatcher(None, words, kept, autojunk=False).get_opcodes():
        if kind not in ("delete", "replace"):
            continue
        while kind == "delete" and end < len(words) and words[start] == words[end]:
            start, end, first, last = start + 1, end + 1, first + 1, last + 1
        cuts.append((start, end, first, last))
    return cuts


def _is_year(words: Sequence[str], at: int) -> bool:
    word = words[at]
    if not _YEAR.match(word):
        return False
    before = words[at - 1].casefold() if at else ""
    if before.startswith("jahr") or before in _YEAR_CUES:
        return True
    after = words[at + 1].casefold() if at + 1 < len(words) else ""
    if after and after not in _YEAR_AFTER and after not in _CONDITION_WORDS and after not in _NOT_CONTENT:
        return False
    return 1900 <= int(word) <= 2099


def _is_condition(words: Sequence[str], cut: tuple[int, int, int, int], everywhere: set[str]) -> bool:
    start, end = cut[0], cut[1]
    run = words[start:end]
    years = {at - start for at in range(start, end) if _is_year(words, at)}
    numbered = [bool(_NUMBER.search(word)) and at not in years for at, word in enumerate(run)]
    long = [
        word
        for at, (word, number) in enumerate(zip(run, numbered, strict=True))
        if (len(word) >= _LONG_WORD or number) and word not in _NOT_CONTENT and at not in years
    ]
    absent = [(word, number) for word, number in zip(run, numbered, strict=True) if word not in everywhere]
    named = any(number or word in _CONDITION_WORDS for word, number in absent)
    gone = [word for word in long if word not in everywhere]
    return len(run) >= _DROPPED_WORDS and named and bool(gone) and 2 * len(gone) >= len(long)


def _drop(sentence: str, now: str, cut: tuple[int, int, int, int]) -> Difference:
    spans, start, end, first, last = list(_WORD.finditer(sentence)), *cut
    while start < end - 1 and spans[start][0].casefold() in _EDGE_WORDS:
        start += 1
    while end > start + 1 and spans[end - 1][0].casefold() in _EDGE_WORDS:
        end -= 1
    dropped = sentence[spans[start].start() : spans[end - 1].end()]
    words = list(_WORD.finditer(now))
    lead = now[words[max(0, first - _CONTEXT_WORDS)].start() : words[first - 1].end()] if first else ""
    context = quoted(f"… {lead}", _LEAD_CHARS)
    if first < last:
        was_at = _spaced(sentence, spans[start].start(), spans[end - 1].end())
        at = _spaced(now, words[first].start(), words[last - 1].end())
        lead = " ".join(now[: at[0]].split()[-_CONTEXT_WORDS:])
        was, put = quoted(sentence[slice(*was_at)], _LEAD_CHARS), quoted(now[slice(*at)], _LEAD_CHARS)
        return Difference(f"{was} → {put} after {quoted(f'… {lead}', _LEAD_CHARS)}", ())
    return Difference(f"drops {quoted(dropped, _LEAD_CHARS)} after {context}", ())


def _spaced(text: str, start: int, end: int) -> Span:
    while start > 0 and not text[start - 1].isspace():
        start -= 1
    while end < len(text) and not text[end].isspace():
        end += 1
    return start, end
