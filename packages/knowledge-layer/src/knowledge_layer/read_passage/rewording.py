from __future__ import annotations

import re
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
_SMALL = 3
_NOUN = 4
_STEM = 3
_ENDING = 3
_MARKS = str.maketrans(dict.fromkeys("ʼ’´`′‘", "'"))


def reworded(old: str, new: str, kept: tuple[str, str], context: int) -> tuple[str, str] | None:
    before, after = _plain(old), _plain(new)
    was, now = _TERM.findall(before), _TERM.findall(after)
    olds, news = _TERM.findall(_plain(kept[0])), _TERM.findall(_plain(kept[1]))
    meant = _meaning(was) != _meaning(now)
    steps = SequenceMatcher(None, [word.casefold() for word in was], [word.casefold() for word in now], autojunk=False)
    for kind, start, end, first, last in steps.get_opcodes():
        run, put = was[start:end], now[first:last]
        if kind == "equal" or len(run) > _SMALL or len(put) > _SMALL or _spaced(run) == _spaced(put):
            continue
        if (meant and _meaning(run) != _meaning(put)) or _telling(run, put, olds, news):
            return around(before, after, context)
    return None


def _spaced(words: Sequence[str]) -> str:
    return "".join(words).casefold()


def _plain(text: str) -> str:
    return one_line(_BROKEN.sub(r"\1", text.translate(_MARKS)))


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
    return Counter(_MEANING[word.casefold()] for word in words if word.casefold() in _MEANING)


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
