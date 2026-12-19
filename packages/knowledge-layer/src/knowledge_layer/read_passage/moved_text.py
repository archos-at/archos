from __future__ import annotations

import re
from collections import Counter
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher

_WORD = re.compile(r"\w+")
_NUMBER = re.compile(r"\d")
_LEADING_NUMBER = re.compile(r"^\s*\d+(?:\.\d+)*[a-z]?(?!\w)")
_VERBATIM = 0.9
_ALIKE = 0.7
_KEPT = 0.4
_CONTAINED = 0.95
_WORDS = 5

Others = Sequence[tuple[str, Sequence[str], Sequence[str]]]


@dataclass(frozen=True)
class Reworded:
    was: str
    now: str
    sentence: str


def renumbered(before: Mapping[str, str], after: Mapping[str, str]) -> dict[str, str]:
    old = {clause: _words(text) for clause, text in before.items()}
    new = {clause: _words(text) for clause, text in after.items()}
    stayed = {clause for clause, words in new.items() if clause in old and _kept(old[clause], words)}
    found: dict[str, str] = {}
    for clause, words in new.items():
        sources = [] if clause in stayed else _sources(clause, words, old, stayed)
        found |= {clause: sources[0]} if len(sources) == 1 else {}
    taken = Counter(found.values())
    return {clause: source for clause, source in found.items() if taken[source] == 1}


def held(text: str, after: Mapping[str, str], before: Mapping[str, str]) -> str | None:
    words = _words(text)
    for clause, other in after.items():
        found = _kept(words, _words(other)) or _verbatim(words, _words(other))
        if found and not _kept(words, _words(before.get(clause, ""))):
            return clause
    return None


def placed(sentence: str, others: Others) -> str | None:
    words = _words(sentence)
    numbers = {word for word in words if _NUMBER.search(word)}
    for clause, sentences, before in others:
        hit = any(_verbatim_sentence(words, numbers, _words(other)) for other in sentences)
        if hit and not any(_verbatim_sentence(words, numbers, _words(other)) for other in before):
            return clause
    return None


def resembled(sentence: str, others: Others) -> bool:
    words = _words(sentence)
    return any(_share(words, _words(other)) >= _ALIKE for _clause, sentences, _before in others for other in sentences)


def reworded(sentence: str, sentences: Sequence[str]) -> Reworded | None:
    words = list(_WORD.finditer(_LEADING_NUMBER.sub("", sentence)))
    plain = _LEADING_NUMBER.sub("", sentence)
    for other in sentences:
        found = _one_replacement(plain, words, other)
        if found is not None:
            return found
    return None


def _one_replacement(plain: str, words: Sequence[re.Match[str]], other: str) -> Reworded | None:
    text = _LEADING_NUMBER.sub("", other)
    spans = list(_WORD.finditer(text))
    keys = [word[0].casefold() for word in words], [word[0].casefold() for word in spans]
    steps = [step for step in SequenceMatcher(None, *keys, autojunk=False).get_opcodes() if step[0] != "equal"]
    kept = len(keys[0]) - sum(end - start for _kind, start, end, _first, _last in steps)
    if len(steps) != 1 or steps[0][0] != "replace" or kept < max(_WORDS - 2, _KEPT * len(keys[0])):
        return None
    _kind, start, end, first, last = steps[0]
    was = plain[words[start].start() : words[end - 1].end()]
    return Reworded(was, text[spans[first].start() : spans[last - 1].end()], other)


def _sources(clause: str, words: Sequence[str], old: Mapping[str, Sequence[str]], stayed: set[str]) -> list[str]:
    return [
        source for source, was in old.items() if source != clause and source not in stayed and _verbatim(was, words)
    ]


def _kept(old: Sequence[str], new: Sequence[str]) -> bool:
    matched = sum(block.size for block in SequenceMatcher(None, old, new, autojunk=False).get_matching_blocks())
    return _verbatim(old, new) or (bool(old) and matched >= _CONTAINED * len(old))


def _verbatim(old: Sequence[str], new: Sequence[str]) -> bool:
    return len(old) >= _WORDS and _share(old, new) >= _VERBATIM and _share(new, old) >= _VERBATIM


def _verbatim_sentence(words: Sequence[str], numbers: set[str], other: Sequence[str]) -> bool:
    return _verbatim(words, other) and numbers <= set(other)


def _words(text: str) -> list[str]:
    return [word.casefold() for word in _WORD.findall(_LEADING_NUMBER.sub("", text))]


def _share(part: Sequence[str], whole: Sequence[str]) -> float:
    kept = set(whole)
    return sum(word in kept for word in part) / max(len(part), 1)
