from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher
from functools import lru_cache
from typing import Any

from knowledge_layer.chunk_positions import BREADCRUMB_SEP

from .cells import read_rows
from .wording import _LEAD_CHARS
from .wording import _PIECES
from .wording import Difference
from .wording import _by_clause
from .wording import _same_clause
from .wording import _sentences
from .wording import _words as _prose_words
from .wording import differences
from .wording import missed
from .wording import quoted

_TOKEN = re.compile(r"\d+(?:[.,]\d+)*\s*[%‰]|[<>≤≥]|\d+(?:[.,]\d+)*|\w+")
_REFERENCE_WORDS = frozenset(
    {"punkt", "punkten", "punktes", "punkte", "abschnitt", "abschnitten", "abschnittes", "kapitel", "ziffer", "ziffern"}
)
_REFERENCE_LINKS = frozenset({"bis", "und", "oder", "sowie", "bzw", "beziehungsweise"})
_CLAUSE_LABEL = re.compile(r"^(?:\d+(?:\.\d+)*[a-z]?|Tabelle\b|Anhang\b)", re.IGNORECASE)
_REWRITE = 0.2
_STOPWORDS = frozenset(
    {
        "aber",
        "alle",
        "als",
        "auch",
        "auf",
        "aus",
        "bei",
        "bis",
        "bzw",
        "das",
        "dass",
        "dem",
        "den",
        "der",
        "des",
        "die",
        "diese",
        "diesem",
        "diesen",
        "dieser",
        "dieses",
        "durch",
        "ein",
        "eine",
        "einem",
        "einen",
        "einer",
        "eines",
        "für",
        "gegen",
        "gilt",
        "haben",
        "hat",
        "hier",
        "im",
        "in",
        "ist",
        "kann",
        "kein",
        "keine",
        "können",
        "mehr",
        "mit",
        "muss",
        "müssen",
        "nach",
        "nicht",
        "nur",
        "oder",
        "ohne",
        "sein",
        "sich",
        "sind",
        "sowie",
        "über",
        "und",
        "unter",
        "vom",
        "von",
        "vor",
        "wenn",
        "werden",
        "wird",
        "wurde",
        "wurden",
        "zu",
        "zum",
        "zur",
        "zwischen",
    }
)
_LEADING_NUMBER = re.compile(r"\s*\d+(?:\.\d+)*[a-z]?(?![\w,])")
_LABEL = re.compile(r"\s*(?:[a-z]\)|[-−–•])\s")
_LABEL_LINE = re.compile(r"[ \t]*(?:\S+[ \t]+){0,5}\d+(?:\.\d+)+:?[ \t]*\n")
_NUMBER = re.compile(r"\d")
_SAME = 0.85
_CONTAINED = 0.95
_NAMED = 3
_STAYED = 0.5
_WORDS = 5
_KEPT = 0.4
_HEADING_LINES = 3
_CONTEXT = 6
_APART = " | "

Token = tuple[str, int, int]


@dataclass(frozen=True)
class Edit:
    was: str
    now: str
    lead: str
    span: tuple[int, int] | None
    at: int = 0


@dataclass(frozen=True)
class Reworded:
    was: str
    now: str
    sentence: str


@dataclass(frozen=True)
class Pairing:
    sources: dict[str, str]
    away: dict[str, str]
    changed: frozenset[str]
    old: dict[str, str]
    new: dict[str, str]
    said: dict[str, frozenset[str]]
    everything_old: str
    units: dict[str, tuple[str, ...]]

    def holds(self, clause: str, sentence: str, label: str = "") -> bool:
        key = _joined(_sentence_words(sentence, label))
        return any(key in unit for unit in self.units.get(clause, ()))

    def placed(self, sentence: str, clause: str, label: str = "") -> str | None:
        key = _joined(_sentence_words(sentence, label))
        if key.count(" ") <= _WORDS:
            return None
        for other in self.units:
            if self._elsewhere(key, other, clause):
                return other
        return None

    def _elsewhere(self, key: str, other: str, clause: str) -> bool:
        if other == clause or not any(key in unit for unit in self.units.get(other, ())):
            return False
        return key not in self.old.get(self.sources.get(other, other), "")

    def reworded(self, sentence: str, sentences: Sequence[str], label: str = "") -> Reworded | None:
        words = tokens(sentence, _sentence_start(sentence, label))
        for other in sentences:
            if _joined(_sentence_words(other, label)) in self.everything_old:
                continue
            found = _one_replacement(sentence, words, other, label)
            if found is not None:
                return found
        return None


def paired(before: Mapping[str, str], after: Mapping[str, str], split: Callable[[str], list[str]]) -> Pairing:
    if split is _said_in:
        return _paired_cached(tuple(sorted(before.items())), tuple(sorted(after.items())))
    return _build_paired(before, after, split)


@lru_cache(maxsize=16)
def _paired_cached(before: tuple[tuple[str, str], ...], after: tuple[tuple[str, str], ...]) -> Pairing:
    return _build_paired(dict(before), dict(after), _said_in)


def _build_paired(before: Mapping[str, str], after: Mapping[str, str], split: Callable[[str], list[str]]) -> Pairing:
    old = {clause: words(text) for clause, text in before.items()}
    new = {clause: words(text) for clause, text in after.items()}
    sources = _renumbered(old, new)
    away = {source: clause for clause, source in sources.items()}
    changed = frozenset(
        clause for clause, source in sources.items() if edits(before[source], after[clause], away, source)
    )
    joined_old = {clause: _joined(found) for clause, found in old.items()}
    return Pairing(
        sources,
        away,
        changed,
        joined_old,
        {clause: _joined(found) for clause, found in new.items()},
        {
            clause: frozenset(_joined(_sentence_words(sentence, clause)) for sentence in split(text))
            for clause, text in after.items()
        },
        _APART.join(joined_old.values()),
        {clause: _target_units(text, clause) for clause, text in after.items()},
    )


def _target_units(text: str, label: str) -> tuple[str, ...]:
    units = [_joined(_sentence_words(sentence, label)) for _span, sentence in _prose_sentences(text)]
    for line in text.splitlines():
        if "|" in line:
            units.extend(_table_cells(line))
    return tuple(dict.fromkeys(units))


def _table_cells(line: str) -> list[str]:
    found = []
    for cell in line.split("|"):
        parts = [word for word, _start, _end in tokens(cell)]
        if parts:
            found.append(_joined(parts))
    return found


def edits(old: str, new: str, away: Mapping[str, str], source: str, skip: Sequence[tuple[int, int]] = ()) -> list[Edit]:
    numbers = {was: now for was, now in away.items() if was == source or "." in was}
    was = [token for token in tokens(old, body(old)) if not _within(token, skip)]
    now = tokens(new, body(new))
    keys = [word for word, _start, _end in was], [word for word, _start, _end in now]
    steps = SequenceMatcher(None, *keys, autojunk=False).get_opcodes()
    return [_edit(old, new, was, now, step) for step in steps if step[0] != "equal" and not _named(keys, step, numbers)]


def _within(token: Token, spans: Sequence[tuple[int, int]]) -> bool:
    start, end = token[1], token[2]
    return any(low < end and start < high for low, high in spans)


def body(text: str) -> int:
    head, separator, _rest = text.partition("\n\n")
    heading = separator and BREADCRUMB_SEP in head and head.count("\n") < _HEADING_LINES
    start = len(head) + len(separator) if heading else 0
    line = _LABEL_LINE.match(text, start) if heading else None
    number = _LEADING_NUMBER.match(text, line.end() if line else start)
    return number.end() if number else line.end() if line else start


def tokens(text: str, start: int = 0) -> list[Token]:
    return [
        ("".join(found[0].casefold().split()), found.start(), found.end()) for found in _TOKEN.finditer(text, start)
    ]


def words(text: str) -> list[str]:
    return [word for word, _start, _end in tokens(text, body(text))]


def _renumbered(old: Mapping[str, list[str]], new: Mapping[str, list[str]]) -> dict[str, str]:
    best = {clause: _best(clause, found, old) for clause, found in new.items()}
    stayed = {clause for clause, source in best.items() if _kept_number(clause, source, old, new)}
    found = {
        clause: source
        for clause, source in best.items()
        if clause not in stayed and source not in (None, clause, *stayed)
    }
    taken = Counter(found.values())
    return {clause: source for clause, source in found.items() if taken[source] == 1}


def _kept_number(clause: str, source: str | None, old: Mapping[str, list[str]], new: Mapping[str, list[str]]) -> bool:
    if clause not in old:
        return False
    if source in old and source != clause and len(old[clause]) < len(old[source]):
        return False
    return _stayed(old[clause], new[clause], source, clause)


def _best(clause: str, found: list[str], old: Mapping[str, list[str]]) -> str | None:
    if len(found) < _WORDS:
        return None
    matcher = SequenceMatcher(None, autojunk=False)
    matcher.set_seq2(found)
    scored: dict[str, float] = {}
    for name, was in old.items():
        matcher.set_seq1(was)
        if len(was) >= _WORDS and matcher.real_quick_ratio() >= _SAME and matcher.quick_ratio() >= _SAME:
            scored[name] = matcher.ratio()
    alike = {name: ratio for name, ratio in scored.items() if ratio >= _SAME}
    if clause in alike or not alike:
        return clause if alike else None
    top = max(alike.values())
    winners = [name for name, ratio in alike.items() if ratio == top]
    return winners[0] if len(winners) == 1 else None


def _stayed(old: list[str], new: list[str], source: str | None, clause: str) -> bool:
    matcher = SequenceMatcher(None, old, new, autojunk=False)
    contained = sum(block.size for block in matcher.get_matching_blocks()) >= _CONTAINED * len(old)
    substantial = contained and matcher.ratio() >= _STAYED
    unclaimed = source is None and matcher.ratio() >= _STAYED
    return source == clause or len(old) >= _NAMED and substantial or unclaimed


def _named(keys: tuple[list[str], list[str]], step: tuple[str, int, int, int, int], numbers: Mapping[str, str]) -> bool:
    kind, start, end, first, last = step
    if kind != "replace" or end - start != last - first:
        return False
    return all(
        numbers.get(was) == now and _referred(keys[0], at) and _referred(keys[1], first + at - start)
        for at, (was, now) in enumerate(zip(keys[0][start:end], keys[1][first:last], strict=True), start)
    )


def _referred(keys: Sequence[str], at: int) -> bool:
    for word in reversed(keys[max(0, at - 4) : at]):
        if word in _REFERENCE_WORDS:
            return True
        if word not in _REFERENCE_LINKS and not _NUMBER.search(word):
            return False
    return False


def _edit(old: str, new: str, was: list[Token], now: list[Token], step: tuple[str, int, int, int, int]) -> Edit:
    _kind, start, end, first, last = step
    said = old[was[start][1] : was[end - 1][2]] if end > start else ""
    put = new[now[first][1] : now[last - 1][2]] if last > first else ""
    lead = new[now[max(0, first - _CONTEXT)][1] : now[first - 1][2]] if first else ""
    at = was[start][1] if end > start else now[first][1] if last > first else 0
    return Edit(said, put, lead, (now[first][1], now[last - 1][2]) if last > first else None, at)


def _one_replacement(sentence: str, found: list[Token], other: str, label: str = "") -> Reworded | None:
    spans = tokens(other, _sentence_start(other, label))
    keys = [word for word, _start, _end in found], [word for word, _start, _end in spans]
    steps = [step for step in SequenceMatcher(None, *keys, autojunk=False).get_opcodes() if step[0] != "equal"]
    kept = len(keys[0]) - sum(end - start for _kind, start, end, _first, _last in steps)
    if len(steps) != 1 or steps[0][0] != "replace" or kept < max(_WORDS - 2, _KEPT * len(keys[0])):
        return None
    _kind, start, end, first, last = steps[0]
    if _numbers(keys[0][start:end]) != _numbers(keys[1][first:last]):
        return None
    was = sentence[found[start][1] : found[end - 1][2]]
    return Reworded(was, other[spans[first][1] : spans[last - 1][2]], other)


def _numbers(run: Sequence[str]) -> list[str]:
    return sorted(word for word in run if _NUMBER.search(word))


def _sentence_start(sentence: str, label: str = "") -> int:
    bullet = _LABEL.match(sentence)
    if bullet:
        return bullet.end()
    head, separator, _rest = sentence.partition("\n\n")
    heading = separator and BREADCRUMB_SEP in head and head.count("\n") < _HEADING_LINES
    start = len(head) + len(separator) if heading else 0
    line = _LABEL_LINE.match(sentence, start) if heading else None
    start = line.end() if line else start
    if label:
        found = re.match(rf"\s*{re.escape(label)}(?![\w,.])", sentence[start:])
        if found:
            return start + found.end()
    return start


def _sentence_words(sentence: str, label: str = "") -> list[str]:
    return [word for word, _start, _end in tokens(sentence, _sentence_start(sentence, label))]


def _joined(found: Sequence[str]) -> str:
    return f" {' '.join(found)} "


def compared(
    old: Sequence[Any],
    new: Sequence[Any],
    missed_only: bool = False,
    edition: Sequence[Any] | None = None,
    removed_clauses: bool = True,
) -> dict[str, list[str]]:
    before, after = _clauses(old), _clauses(new)
    whole = after if edition is None else _clauses(edition)
    pairing = paired(_texts(before), _texts(whole), _said_in)
    found: dict[str, list[str]] = {}
    for clause, (text, marks, unread) in after.items():
        if missed_only and unread:
            continue
        listed = _compared_clause(clause, text, before, whole, pairing)
        listed = missed(listed, marks, text) if missed_only else listed
        if listed:
            found[clause] = [item.said for item in listed]
    if removed_clauses:
        _removed(before, whole, pairing, found)
    return found


_PARSED: dict[tuple[Any, ...], dict[str, Any]] = {}


def _clauses(chunks: Sequence[Any]) -> dict[str, Any]:
    key = tuple(
        (
            getattr(chunk, "chunk_id", None),
            getattr(chunk, "file_name", None),
            str(getattr(chunk, "content_type", "")),
            getattr(chunk, "content", ""),
            repr(getattr(chunk, "metadata", None)),
        )
        for chunk in chunks
    )
    found = _PARSED.get(key)
    if found is not None:
        return found
    parsed = _by_clause(chunks)
    if len(_PARSED) >= 16:
        _PARSED.pop(next(iter(_PARSED)))
    _PARSED[key] = parsed
    return parsed


def _removed(before: dict[str, Any], whole: dict[str, Any], pairing: Pairing, found: dict[str, list[str]]) -> None:
    if not (set(before) & set(whole) or pairing.sources):
        return
    paired = set(pairing.sources.values())
    for clause, (text, _marks, _unread) in before.items():
        if clause in whole or clause in paired or clause in found or not _CLAUSE_LABEL.match(clause):
            continue
        listed = [item.said for item in _left_sentences(text, clause, pairing, 1)]
        if listed:
            found[clause] = listed


def _texts(side: dict[str, Any]) -> dict[str, str]:
    return {clause: text for clause, (text, *_rest) in side.items()}


def _compared_clause(
    clause: str, text: str, before: dict[str, Any], whole: dict[str, Any], pairing: Pairing
) -> list[Difference]:
    source, away = pairing.sources.get(clause), pairing.away.get(clause)
    inherited = before[clause][0] if source and clause in before else ""
    listed = _was(text, before[source][0], source, pairing, clause, inherited) if source else []
    if away:
        changed = ", changed," if away in pairing.changed else ""
        listed.append(Difference(f"what {clause} said in the edition before now stands{changed} in {away}", ()))
    elif source and clause in before:
        old_same = before[clause][0]
        listed += _left_sentences(old_same, clause, pairing, 1)
    if source or away or clause not in before:
        return listed
    old = before[clause][0]
    if not _same_clause(_prose_words(old), _prose_words(text)):
        if not _CLAUSE_LABEL.match(clause):
            return listed
        items = _left_sentences(old, clause, pairing)
        return listed + _limited(items, _gone_limit(old, text, items))
    below = "\n".join(other for name, (other, _marks, _unread) in whole.items() if name.startswith(f"{clause}."))
    items = _settled(differences(old, text, below), clause, text, pairing)
    return listed + _limited(items, _gone_limit(old, text, items))


def _gone_limit(old: str, new: str, items: Sequence[Difference]) -> int:
    sentences = len(_prose_sentences(old))
    gone = sum(1 for item in items if item.said.startswith("no longer says"))
    if sentences <= 2 or gone * 2 <= sentences:
        return 1
    before, after = _content(words(old)), _content(words(new))
    shared = before & after
    overlap = 2 * len(shared) / (len(before) + len(after)) if before or after else 0.0
    if overlap >= _REWRITE:
        return 0
    return 1


def _content(found: Sequence[str]) -> set[str]:
    return {word for word in found if len(word) > 2 and not _NUMBER.search(word) and word not in _STOPWORDS}


def _overlap(old: str, new: str) -> float:
    before, after = _content(words(old)), _content(words(new))
    return 2 * len(before & after) / (len(before) + len(after)) if before or after else 0.0


def _prose_sentences(text: str) -> list[tuple[tuple[int, int], str]]:
    found = []
    for span, sentence in _sentences(text):
        start = text.rfind("\n", 0, span[0]) + 1
        end = text.find("\n", span[1])
        line = text[start : len(text) if end < 0 else end]
        if "|" not in line:
            found.append((span, sentence))
    return found


def _left_sentences(text: str, clause: str, pairing: Pairing, limit: int | None = None) -> list[Difference]:
    items = [item for _span, sentence in _prose_sentences(text) for item in _left(sentence, clause, pairing)]
    return _limited(items, limit)


def _limited(items: Sequence[Difference], limit: int | None) -> list[Difference]:
    gone = 0
    kept = []
    seen: set[str] = set()
    for item in items:
        if item.said in seen:
            continue
        seen.add(item.said)
        gone, keep = _kept_left(item, gone, limit)
        if keep:
            kept.append(item)
    return kept


def _kept_left(item: Difference, gone: int, limit: int | None) -> tuple[int, bool]:
    if not item.said.startswith("no longer says"):
        return gone, True
    if limit is None or gone < limit:
        return gone + 1, True
    return gone + 1, False


def _was(
    text: str, was: str, source: str, pairing: Pairing, clause: str | None = None, inherited: str = ""
) -> list[Difference]:
    listed = [Difference(f"was {source} in the edition before", ())]
    if read_rows(was) and read_rows(text):
        return listed + differences(was, text)
    moved = _moved_out(was, text, source, clause, pairing)
    changes = edits(was, text, pairing.away, source, tuple(span for span, _item in moved))
    prefix = _carried_prefix(text, inherited)
    changes = [change for change in changes if not _carried(change, prefix)]
    more = len(changes) - _PIECES
    pieces = [(change.at, _edited(change)) for change in changes[:_PIECES]]
    pieces += [(span[0], item) for span, item in moved]
    listed += [item for _at, item in sorted(pieces, key=lambda pair: pair[0])]
    return listed + ([Difference(f"and {more} more in its wording", ())] if more > 0 else [])


def _carried_prefix(text: str, inherited: str) -> int:
    if not inherited:
        return -1
    old = words(inherited)
    new = tokens(text, body(text))
    count = 0
    for index, word in enumerate(old):
        if index >= len(new) or new[index][0] != word:
            break
        count += 1
    return new[count - 1][2] if count else -1


def _carried(change: Edit, prefix_end: int) -> bool:
    return not change.was and bool(change.now) and change.span is not None and change.span[1] <= prefix_end


def _moved_out(
    was: str, text: str, source: str, clause: str | None, pairing: Pairing
) -> list[tuple[tuple[int, int], Difference]]:
    if clause is None:
        return []
    moved = []
    seen: set[str] = set()
    for span, sentence in _prose_sentences(was):
        key = _joined(_sentence_words(sentence, source))
        if key in seen or pairing.holds(clause, sentence, source):
            continue
        target = pairing.placed(sentence, clause, source)
        if target:
            seen.add(key)
            moved.append((span, Difference(f"{quoted(sentence, _LEAD_CHARS)} now stands in {target}", ())))
    return moved


def _edited(change: Edit) -> Difference:
    where = f"after {quoted(f'… {change.lead}', _LEAD_CHARS)}" if change.lead else "at its start"
    was, now = quoted(change.was, _LEAD_CHARS), quoted(change.now, _LEAD_CHARS)
    said = f"{was} → {now}" if change.was and change.now else f"drops {was}" if change.was else f"adds {now}"
    return Difference(f"{said} {where}", (change.span,) if change.span else ())


def _left(sentence: str, clause: str, pairing: Pairing) -> list[Difference]:
    if pairing.holds(clause, sentence, clause):
        return []
    moved = pairing.placed(sentence, clause, clause)
    if moved:
        return [Difference(f"{quoted(sentence, _LEAD_CHARS)} now stands in {moved}", ())]
    return [Difference(f"no longer says {quoted(sentence, _LEAD_CHARS)}", (), sentence=sentence)]


def _settled(found: Sequence[Difference], clause: str, text: str, pairing: Pairing) -> list[Difference]:
    settled = []
    for item in found:
        moved = pairing.placed(item.sentence, clause, clause) if item.sentence else None
        changed = pairing.reworded(item.sentence, _said_in(text), clause) if item.sentence and not moved else None
        if moved:
            item = Difference(f"{quoted(item.sentence, _LEAD_CHARS)} now stands in {moved}", ())
        settled.append(_reworded(changed) if changed else item)
    return settled


def _said_in(text: str) -> list[str]:
    return [sentence for _span, sentence in _prose_sentences(text)]


def _reworded(changed: Reworded) -> Difference:
    where = quoted(changed.sentence, _LEAD_CHARS)
    return Difference(f"{quoted(changed.was, _LEAD_CHARS)} → {quoted(changed.now, _LEAD_CHARS)} ({where})", ())
