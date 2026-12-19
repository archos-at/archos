from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

from public_sources.lookup import Territory

_WORD = re.compile(r"[^\W_]+")
_SHORT_NOUN = 5


@dataclass(frozen=True)
class Mention:
    choice: str
    index: int
    adjective: bool


def folded(text: str) -> str:
    return text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")


def words_of(text: str) -> tuple[str, ...]:
    return tuple(_WORD.findall(folded(text)))


def _starts_at(words: Sequence[str], index: int, phrase: Sequence[str]) -> bool:
    return tuple(words[index : index + len(phrase)]) == tuple(phrase)


def _names(territory: Territory) -> list[tuple[tuple[str, ...], str]]:
    named = [(words_of(choice), choice) for choice in territory.choices]
    named += [(words_of(alias), choice) for alias, choice in territory.aliases.items()]
    return sorted(
        ((phrase, choice) for phrase, choice in named if phrase),
        key=lambda item: (-len(item[0]), -len(" ".join(item[0]))),
    )


def _forms(territory: Territory) -> dict[str, str]:
    stems = sorted(territory.adjectives.items(), key=lambda item: len(item[0]))
    return {folded(stem + ending): choice for stem, choice in stems for ending in territory.adjective_endings}


def _is_noun(word: str, nouns: Sequence[str]) -> bool:
    return any(word == noun or (len(noun) > _SHORT_NOUN and word.startswith(noun)) for noun in nouns)


def _before_noun(words: Sequence[str], index: int, forms: dict[str, str], territory: Territory) -> bool:
    joiners = {folded(word) for word in territory.adjective_joiners}
    nouns = [folded(noun) for noun in territory.adjective_nouns]
    following = index + 1
    while following < len(words) and (words[following] in joiners or words[following] in forms):
        following += 1
    return following < len(words) and _is_noun(words[following], nouns)


def mentions(text: str, territory: Territory | None) -> tuple[Mention, ...]:
    if territory is None or not text:
        return ()
    words = words_of(text)
    names, forms = _names(territory), _forms(territory)
    found: list[Mention] = []
    index = 0
    while index < len(words):
        name = next(((phrase, choice) for phrase, choice in names if _starts_at(words, index, phrase)), None)
        if name is not None:
            found.append(Mention(name[1], index, adjective=False))
            index += len(name[0])
            continue
        choice = forms.get(words[index])
        if choice and _before_noun(words, index, forms, territory):
            found.append(Mention(choice, index, adjective=True))
        index += 1
    return tuple(found)


def territories_named(text: str, territory: Territory | None) -> tuple[str, ...]:
    return tuple(dict.fromkeys(mention.choice for mention in mentions(text, territory)))
