from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Sequence
from difflib import SequenceMatcher

from agent.common.quoted_lines import one_line

_TERM = re.compile(r"\w+")
_BROKEN = re.compile(r"(\w)-\s+(?!(?:und|oder|bzw|sowie)\b)(?=[a-zäöüß])")
_FOLD = str.maketrans({"ä": "a", "ö": "o", "ü": "u", "ß": "ss"})
_DETERMINER = re.compile(
    r"^(?:d(?:er|ie|as|en|em|es|ies\w*)|jed\w*|solch\w*|ein\w*|kein\w*|all\w*|welch\w*|jen\w*|manch\w*"
    r"|sein\w*|ihr\w*|es|sie|er|wir)$"
)
_MEANING = {
    "muss": "müssen",
    "müssen": "müssen",
    "darf": "dürfen",
    "dürfen": "dürfen",
    "kann": "können",
    "können": "können",
    "soll": "sollen",
    "sollen": "sollen",
    "nicht": "nicht",
    "kein": "nicht",
    "keine": "nicht",
    "keinen": "nicht",
    "keiner": "nicht",
    "keines": "nicht",
    "keinem": "nicht",
}
_THRESHOLDS = (
    ("nicht", "weniger", "als"),
    ("nicht", "mehr", "als"),
    ("nicht", "unterschreiten"),
    ("nicht", "überschreiten"),
    ("nicht", "übersteigen"),
)
_SMALL = 3
_NOUN = 4
_STEM = 3
_ENDING = 3
_MARKS = str.maketrans(dict.fromkeys("ʼ’´`′‘", "'"))
_HIDDEN = frozenset({"Cc", "Cf", "Cs", "Co"})


def reworded(
    old: str, new: str, kept: tuple[str, str], context: int
) -> tuple[str, str, tuple[tuple[int, int], ...]] | None:
    before, after = _plain(old), _plain(new)
    was, now = _TERM.findall(before), _TERM.findall(after)
    olds, news = _TERM.findall(_plain(kept[0])), _TERM.findall(_plain(kept[1]))
    changed, flagged = _changed(was, now, olds, news)
    if not changed:
        return None
    spans = _term_spans(new)
    shown = tuple(spans[at] for at in sorted(flagged) if at < len(spans))
    was_said, now_said = around(before, after, context)
    return was_said, now_said, shown


def _changed(was: Sequence[str], now: Sequence[str], olds: Sequence[str], news: Sequence[str]) -> tuple[bool, set[int]]:
    meant = _meaning(was) != _meaning(now)
    steps = SequenceMatcher(None, [word.casefold() for word in was], [word.casefold() for word in now], autojunk=False)
    changed, flagged = False, set()
    for kind, start, end, first, last in steps.get_opcodes():
        run, put = was[start:end], now[first:last]
        if kind == "equal" or len(run) > _SMALL or len(put) > _SMALL or _spaced(run) == _spaced(put):
            continue
        meaning = meant and _meaning(run) != _meaning(put)
        telling = _telling(run, put, olds, news)
        if not (meaning or telling):
            continue
        changed = True
        flagged |= _flagged(put, first, meaning, telling, olds)
    return changed, flagged


def _flagged(put: Sequence[str], first: int, meaning: bool, telling: bool, olds: Sequence[str]) -> set[int]:
    found = set()
    for at, word in enumerate(put):
        if (meaning and _meaning([word])) or (telling and _new_noun(word, olds)):
            found.add(first + at)
    return found


def _spaced(words: Sequence[str]) -> str:
    return "".join(words).casefold()


def _plain(text: str) -> str:
    return one_line(_BROKEN.sub(r"\1", text.translate(_MARKS)))


def _term_spans(text: str) -> list[tuple[int, int]]:
    plain, owners = _plain_mapping(text)
    return [(owners[found.start()], owners[found.end() - 1] + 1) for found in _TERM.finditer(plain)]


def _plain_mapping(text: str) -> tuple[str, list[int]]:
    chars, owners = _broken(text.translate(_MARKS))
    words = _words_of(chars, owners)
    plain: list[str] = []
    taken: list[int] = []
    for number, word in enumerate(words):
        if number:
            plain.append(" ")
            taken.append(word[0][1])
        chars_out, owners_out = _visible(word)
        plain.extend(chars_out)
        taken.extend(owners_out)
    return "".join(plain), taken


def _broken(marked: str) -> tuple[list[str], list[int]]:
    chars: list[str] = []
    owners: list[int] = []
    last = 0
    for found in _BROKEN.finditer(marked):
        _take(marked, last, found.start(), chars, owners)
        _take(marked, found.start(1), found.end(1), chars, owners)
        last = found.end()
    _take(marked, last, len(marked), chars, owners)
    return chars, owners


def _take(source: str, start: int, end: int, chars: list[str], owners: list[int]) -> None:
    chars.extend(source[start:end])
    owners.extend(range(start, end))


def _words_of(chars: Sequence[str], owners: Sequence[int]) -> list[list[tuple[str, int]]]:
    words: list[list[tuple[str, int]]] = []
    current: list[tuple[str, int]] = []
    for char, at in zip(chars, owners, strict=True):
        if not char.isspace():
            current.append((char, at))
            continue
        if current:
            words.append(current)
            current = []
    if current:
        words.append(current)
    return words


def _visible(word: Sequence[tuple[str, int]]) -> tuple[list[str], list[int]]:
    plain = [char for char, _at in word if unicodedata.category(char) not in _HIDDEN]
    taken = [at for char, at in word if unicodedata.category(char) not in _HIDDEN]
    return plain, taken


def around(was: str, now: str, context: int) -> tuple[str, str]:
    before, after = was.split(" "), now.split(" ")
    head = next((at for at, pair in enumerate(zip(before, after, strict=False)) if pair[0] != pair[1]), 0)
    ends = zip(reversed(before[head:]), reversed(after[head:]), strict=False)
    tail = next((at for at, pair in enumerate(ends) if pair[0] != pair[1]), 0)
    start, cut = max(0, head - context), max(0, tail - context)
    return _kept(before, start, len(before) - cut), _kept(after, start, len(after) - cut)


def _kept(words: Sequence[str], start: int, end: int) -> str:
    return f"{'… ' if start else ''}{' '.join(words[start:end])}{' …' if end < len(words) else ''}"


def _telling(run: Sequence[str], put: Sequence[str], olds: Sequence[str], news: Sequence[str]) -> bool:
    return any(_new_noun(word, news) for word in run) or any(_new_noun(word, olds) for word in put)


def _meaning(words: Sequence[str]) -> Counter[str]:
    folded = [word.casefold() for word in words]
    found: list[str] = []
    at = 0
    while at < len(folded):
        phrase = next((phrase for phrase in _THRESHOLDS if tuple(folded[at : at + len(phrase)]) == phrase), None)
        if phrase is not None:
            at += len(phrase)
            continue
        if folded[at] in _MEANING:
            found.append(_MEANING[folded[at]])
        at += 1
    return Counter(found)


def _new_noun(word: str, other: Sequence[str]) -> bool:
    noun = word[:1].isupper() and word.isalpha() and len(word) >= _NOUN
    if not noun or _DETERMINER.match(word.casefold()):
        return False
    return not any(_same_stem(word, each) for each in other)


def _same_stem(one: str, other: str) -> bool:
    first, second = one.casefold().translate(_FOLD), other.casefold().translate(_FOLD)
    shared = next((at for at, pair in enumerate(zip(first, second, strict=False)) if pair[0] != pair[1]), None)
    shared = min(len(first), len(second)) if shared is None else shared
    return shared >= max(_STEM, max(len(first), len(second)) - _ENDING)
