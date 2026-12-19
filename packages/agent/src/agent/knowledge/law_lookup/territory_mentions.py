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
_TOWN_REACH = 3


@dataclass(frozen=True)
class PlaceWords:
    adjectives: dict[str, str] = field(default_factory=dict)
    adjective_endings: tuple[str, ...] = ("",)
    adjective_nouns: tuple[str, ...] = ()
    adjective_joiners: tuple[str, ...] = ()
    list_words: tuple[str, ...] = ()
    placing_words: tuple[str, ...] = ()
    comparing_words: tuple[str, ...] = ()
    company_words: tuple[str, ...] = ()


@dataclass(frozen=True)
class Mention:
    choice: str
    index: int
    end: int
    adjective: bool
    placed: bool = False
    compared: bool = False


@dataclass(frozen=True)
class _Text:
    folded: str
    words: tuple[str, ...]
    spans: tuple[tuple[int, int], ...]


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
    return PlaceWords(**{key: value if key == "adjectives" else tuple(value) for key, value in raw.items()})


def _text(text: str) -> _Text:
    lowered = folded(text)
    hits = list(_WORD.finditer(lowered))
    return _Text(lowered, tuple(hit.group(0) for hit in hits), tuple(hit.span() for hit in hits))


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


def _names(territory: Territory, forms: dict[str, str]) -> list[tuple[tuple[str, ...], str]]:
    named = [(words_of(choice), choice) for choice in territory.choices]
    named += [(words_of(alias), choice) for alias, choice in territory.aliases.items() if folded(alias) not in forms]
    return sorted(((p, c) for p, c in named if p), key=lambda item: (-len(item[0]), -len(" ".join(item[0]))))


def _before_noun(words: Sequence[str], index: int, forms: dict[str, str], place: PlaceWords) -> bool:
    joiners = {folded(word) for word in place.adjective_joiners}
    nouns = [folded(noun) for noun in place.adjective_nouns]
    following = index + 1
    while following < len(words) and (words[following] in joiners or words[following] in forms):
        following += 1
    word = words[following] if following < len(words) else ""
    return any(word == noun or (len(noun) > _SHORT_NOUN and word.startswith(noun)) for noun in nouns)


def _firm(words: Sequence[str], end: int, place: PlaceWords) -> bool:
    return any(
        _starts_at(words, start, phrase)
        for phrase in _phrases(place.company_words)
        for start in range(end, end + _COMPANY_REACH)
    )


def _name_at(words: Sequence[str], index: int, names: list[tuple[tuple[str, ...], str]]) -> tuple[tuple[str, ...], str]:
    return next(((phrase, choice) for phrase, choice in names if _starts_at(words, index, phrase)), ((), ""))


def _found(text: _Text, territory: Territory, place: PlaceWords) -> list[Mention]:
    words, forms = text.words, _forms(place)
    names = _names(territory, forms)
    found: list[Mention] = []
    index = 0
    while index < len(words):
        phrase, choice = _name_at(words, index, names)
        end = index + len(phrase)
        if phrase and not _firm(words, end, place):
            found.append(Mention(choice, index, end, adjective=False))
        elif not phrase and (form := forms.get(words[index])) and _before_noun(words, index, forms, place):
            found.append(Mention(form, index, index + 1, adjective=True))
        index = max(end, index + 1)
    return found


def _asked_here(text: _Text, index: int, place: PlaceWords) -> bool:
    placing = _ends_before(text.words, index, _phrases(place.placing_words))
    return (
        placing is not None and _ends_before(text.words, index - len(placing), _phrases(place.comparing_words)) is None
    )


def _compared_here(text: _Text, index: int, place: PlaceWords) -> bool:
    comparing = _phrases(place.comparing_words)
    placing = _ends_before(text.words, index, _phrases(place.placing_words))
    after = index - len(placing) if placing is not None else index
    return _ends_before(text.words, after, comparing) is not None


def _after_town(text: _Text, index: int, taken: set[int], place: PlaceWords) -> bool:
    if index == 0 or text.folded[text.spans[index - 1][1] : text.spans[index][0]].strip() != ",":
        return False
    starts = range(max(index - _TOWN_REACH, 1), index)
    return any(_asked_here(text, start, place) and not taken & set(range(start, index)) for start in starts)


def _groups(text: _Text, names: list[Mention], place: PlaceWords) -> list[list[Mention]]:
    joining = {folded(word) for word in place.list_words}
    groups: list[list[Mention]] = []
    for mention in names:
        if groups and all(word in joining for word in text.words[groups[-1][-1].end : mention.index]):
            groups[-1].append(mention)
        else:
            groups.append([mention])
    return groups


def _group_placed(text: _Text, group: list[Mention], taken: set[int], place: PlaceWords) -> bool:
    if group[0].index == 0 and text.folded[text.spans[group[-1].end - 1][1] :].lstrip().startswith(":"):
        return True
    return any(_asked_here(text, m.index, place) or _after_town(text, m.index, taken, place) for m in group)


def mentions(text: str, territory: Territory | None, place: PlaceWords | None = None) -> tuple[Mention, ...]:
    if territory is None or not text:
        return ()
    words, read = place or place_words(), _text(text)
    found = _found(read, territory, words)
    names = [mention for mention in found if not mention.adjective]
    taken = {index for mention in names for index in range(mention.index, mention.end)}
    groups = _groups(read, names, words)
    placed = {m.index for group in groups if _group_placed(read, group, taken, words) for m in group}
    compared = {m.index for group in groups if any(_compared_here(read, n.index, words) for n in group) for m in group}
    compared |= {m.index for m in found if m.adjective and _compared_here(read, m.index, words)}
    return tuple(Mention(m.choice, m.index, m.end, m.adjective, m.index in placed, m.index in compared) for m in found)


def territories_named(text: str, territory: Territory | None) -> tuple[str, ...]:
    return tuple(dict.fromkeys(mention.choice for mention in mentions(text, territory)))


def territories_placed(text: str, territory: Territory | None) -> tuple[str, ...]:
    return tuple(dict.fromkeys(mention.choice for mention in mentions(text, territory) if mention.placed))


def territories_asked(text: str, territory: Territory | None) -> tuple[str, ...]:
    return tuple(dict.fromkeys(mention.choice for mention in mentions(text, territory) if not mention.compared))
