from __future__ import annotations

import functools
import json
import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path

from public_sources.lookup import Territory

logger = logging.getLogger(__name__)

PLACE_WORDS_FILE = Path("configs") / "places" / "place-words.json"
_WORD = re.compile(r"[^\W_]+")
_SHORT_NOUN = 5
_COMPANY_REACH = 3
_SENTENCE_BREAK = re.compile(r"[.!?;:\n\r]")
_COMPANY_GAP = re.compile(r"[\s\-–—&().]*")


@dataclass(frozen=True)
class PlaceWords:
    adjectives: dict[str, str] = field(default_factory=dict)
    short_forms: dict[str, str] = field(default_factory=dict)
    adjective_endings: tuple[str, ...] = ("",)
    adjective_nouns: tuple[str, ...] = ()
    adjective_joiners: tuple[str, ...] = ()
    list_words: tuple[str, ...] = ()
    placing_words: tuple[str, ...] = ()
    article_words: tuple[str, ...] = ()
    comparing_words: tuple[str, ...] = ()
    comparing_modifiers: tuple[str, ...] = ()
    company_words: tuple[str, ...] = ()


@dataclass(frozen=True)
class Mention:
    choice: str
    index: int
    end: int
    adjective: bool
    compared: bool = False


@dataclass(frozen=True)
class _Text:
    folded: str
    words: tuple[str, ...]
    spans: tuple[tuple[int, int], ...]
    raw: tuple[str, ...]


def folded(text: str) -> str:
    return text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")


def words_of(text: str) -> tuple[str, ...]:
    return tuple(_WORD.findall(folded(text)))


@functools.cache
def place_words() -> PlaceWords:
    candidates = [Path.cwd() / PLACE_WORDS_FILE] + [p / PLACE_WORDS_FILE for p in Path(__file__).resolve().parents]
    path = next((candidate for candidate in candidates if candidate.exists()), None)
    if path is None:
        logger.error(
            "law_lookup: %s is missing, so no Land is read by its adjective or placing words", PLACE_WORDS_FILE
        )
        return PlaceWords()
    raw = json.loads(path.read_text(encoding="utf-8"))
    return PlaceWords(**{key: value if isinstance(value, dict) else tuple(value) for key, value in raw.items()})


def _text(text: str) -> _Text:
    lowered = folded(text)
    hits = list(_WORD.finditer(lowered))
    raw = tuple(hit.group(0) for hit in _WORD.finditer(text))
    return _Text(lowered, tuple(hit.group(0) for hit in hits), tuple(hit.span() for hit in hits), raw)


def _phrases(items: Sequence[str]) -> list[tuple[str, ...]]:
    phrases = [words_of(item) for item in items]
    return sorted((phrase for phrase in phrases if phrase), key=lambda phrase: (-len(phrase), -len(" ".join(phrase))))


def _starts_at(words: Sequence[str], index: int, phrase: Sequence[str]) -> bool:
    return index >= 0 and tuple(words[index : index + len(phrase)]) == tuple(phrase)


def _ends_before(words: Sequence[str], index: int, phrases: Sequence[Sequence[str]]) -> Sequence[str] | None:
    return next((phrase for phrase in phrases if _starts_at(words, index - len(phrase), phrase)), None)


def _forms(words: PlaceWords) -> dict[str, str]:
    stems = sorted(words.adjectives.items(), key=lambda item: len(item[0]))
    return {folded(stem + ending): choice for stem, choice in stems for ending in words.adjective_endings}


def _names(territory: Territory, forms: dict[str, str], place: PlaceWords) -> list[tuple[tuple[str, ...], str, bool]]:
    choices = set(territory.choices)
    named = [(words_of(choice), choice, False) for choice in territory.choices]
    named += [
        (words_of(alias), choice, False) for alias, choice in territory.aliases.items() if folded(alias) not in forms
    ]
    named += [(words_of(short), choice, True) for short, choice in place.short_forms.items() if choice in choices]
    return sorted(((p, c, s) for p, c, s in named if p), key=lambda item: (-len(item[0]), -len(" ".join(item[0]))))


def _before_noun(words: Sequence[str], index: int, forms: dict[str, str], place: PlaceWords) -> bool:
    joiners = {folded(word) for word in place.adjective_joiners}
    nouns = [folded(noun) for noun in place.adjective_nouns]
    following = index + 1
    while following < len(words) and (words[following] in joiners or words[following] in forms):
        following += 1
    word = words[following] if following < len(words) else ""
    return any(word == noun or (len(noun) > _SHORT_NOUN and word.startswith(noun)) for noun in nouns)


def _known_words(place: PlaceWords) -> set[str]:
    groups = (
        place.adjective_nouns,
        place.adjective_joiners,
        place.article_words,
        place.list_words,
        place.placing_words,
        place.comparing_words,
    )
    return {word for group in groups for item in group for word in words_of(item)}


def _short_before_name(text: _Text, end: int, place: PlaceWords, known: set[str]) -> bool:
    if end >= len(text.words) or end >= len(text.raw):
        return False
    gap = text.folded[text.spans[end - 1][1] : text.spans[end][0]]
    if "." not in gap or not text.raw[end] or not text.raw[end][0].isupper():
        return False
    return text.words[end] not in known


def _plain_gap(text: _Text, end: int, at: int, place: PlaceWords) -> bool:
    plain = {folded(word) for word in (*place.list_words, *place.placing_words, *place.article_words)}
    if any(not word.isalpha() or word in plain for word in text.words[end:at]):
        return False
    return all(_COMPANY_GAP.fullmatch(text.folded[text.spans[i - 1][1] : text.spans[i][0]]) for i in range(end, at + 1))


def _firm(text: _Text, end: int, place: PlaceWords) -> bool:
    forms = _phrases(place.company_words)
    for at in range(end, min(end + _COMPANY_REACH, len(text.words))):
        if any(_starts_at(text.words, at, form) for form in forms):
            return _plain_gap(text, end, at, place)
    return False


def _name_at(
    words: Sequence[str], index: int, names: list[tuple[tuple[str, ...], str, bool]]
) -> tuple[tuple[str, ...], str, bool]:
    return next(
        ((phrase, choice, short) for phrase, choice, short in names if _starts_at(words, index, phrase)),
        ((), "", False),
    )


def _found(text: _Text, territory: Territory, place: PlaceWords) -> list[Mention]:
    words, forms = text.words, _forms(place)
    names, known = _names(territory, forms, place), _known_words(place)
    found: list[Mention] = []
    index = 0
    while index < len(words):
        phrase, choice, short = _name_at(words, index, names)
        end = index + len(phrase)
        skipped = short and _short_before_name(text, end, place, known)
        if phrase and not skipped and not _firm(text, end, place):
            found.append(Mention(choice, index, end, adjective=False))
        elif not phrase and (form := forms.get(words[index])) and _before_noun(words, index, forms, place):
            found.append(Mention(form, index, index + 1, adjective=True))
        index = max(end, index + 1)
    return found


def _after_modifiers(words: Sequence[str], index: int, place: PlaceWords) -> int:
    articles = {folded(word) for word in (*place.article_words, *place.comparing_modifiers)}
    placing = _phrases(place.placing_words)
    at, changed = index, True
    while at > 0 and changed:
        changed = False
        while at > 0 and words[at - 1] in articles:
            at, changed = at - 1, True
        if phrase := _ends_before(words, at, placing):
            at, changed = at - len(phrase), True
    return at


def _compared_here(text: _Text, index: int, place: PlaceWords) -> bool:
    comparing = _phrases(place.comparing_words)
    return _ends_before(text.words, _after_modifiers(text.words, index, place), comparing) is not None


def _list_period(gap: str, at: int, joining: set[str]) -> bool:
    word = re.search(r"([a-zäöüß]+)$", gap[:at])
    return word is not None and word.group(1) in joining


def _sentence_breaks(gap: str, joining: set[str]) -> bool:
    for hit in _SENTENCE_BREAK.finditer(gap):
        if hit.group() != "." or not _list_period(gap, hit.start(), joining):
            return True
    return False


def _joined(text: _Text, previous: Mention, mention: Mention, place: PlaceWords) -> bool:
    gap = text.folded[text.spans[previous.end - 1][1] : text.spans[mention.index][0]]
    joining = {folded(word) for word in place.list_words}
    if _sentence_breaks(gap, joining):
        return False
    between = text.words[previous.end : mention.index]
    if not between:
        return True
    allowed = {folded(word) for word in (*place.article_words, *place.adjective_nouns)}
    allowed |= {word for phrase in place.placing_words for word in words_of(phrase)}
    return all(word in joining or word in allowed for word in between) and any(word in joining for word in between)


def _groups(text: _Text, names: list[Mention], place: PlaceWords) -> list[list[Mention]]:
    groups: list[list[Mention]] = []
    for mention in names:
        if groups and _joined(text, groups[-1][-1], mention, place):
            groups[-1].append(mention)
        else:
            groups.append([mention])
    return groups


def mentions(text: str, territory: Territory | None, place: PlaceWords | None = None) -> tuple[Mention, ...]:
    if territory is None or not text:
        return ()
    words, read = place or place_words(), _text(text)
    found = _found(read, territory, words)
    groups = _groups(read, found, words)
    compared = {m.index for group in groups if any(_compared_here(read, n.index, words) for n in group) for m in group}
    return tuple(Mention(m.choice, m.index, m.end, m.adjective, m.index in compared) for m in found)


def territories_named(text: str, territory: Territory | None) -> tuple[str, ...]:
    return tuple(dict.fromkeys(mention.choice for mention in mentions(text, territory)))


def territories_asked(text: str, territory: Territory | None) -> tuple[str, ...]:
    return tuple(dict.fromkeys(mention.choice for mention in mentions(text, territory) if not mention.compared))
