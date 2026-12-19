from __future__ import annotations

import re
from dataclasses import dataclass

from public_sources.lookup import Territory

_EDGE = r"(?<![a-z0-9]){}(?![a-z0-9])"
_SHORT_NOUN = 5


@dataclass(frozen=True)
class Mention:
    choice: str
    at: int
    end: int


def folded(text: str) -> str:
    return text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")


def _names(territory: Territory) -> dict[str, str]:
    return {
        **{folded(choice): choice for choice in territory.choices},
        **{folded(a): c for a, c in territory.aliases.items()},
    }


def _adjective(territory: Territory) -> re.Pattern[str] | None:
    forms = [folded(stem + ending) for stem in territory.adjectives for ending in territory.adjective_endings]
    nouns = [folded(noun) for noun in territory.adjective_nouns]
    if not forms or not nouns:
        return None
    form = "|".join(re.escape(item) for item in sorted(set(forms), key=len, reverse=True))
    noun = "|".join(_noun(item) for item in sorted(set(nouns), key=len, reverse=True))
    joined = "|".join([*(re.escape(folded(word)) for word in territory.adjective_joiners), form])
    return re.compile(rf"(?<![a-z0-9])(?P<form>{form})(?=(?:\s+(?:{joined})(?![a-z0-9]))*[\s-]+(?:{noun}))")


def _noun(noun: str) -> str:
    return re.escape(noun) if len(noun) > _SHORT_NOUN else f"{re.escape(noun)}(?![a-z0-9])"


def mentions(text: str, territory: Territory | None) -> tuple[Mention, ...]:
    if territory is None or not text:
        return ()
    lowered = folded(text)
    found: list[Mention] = []
    for name, choice in _names(territory).items():
        found += [
            Mention(choice, hit.start(), hit.end()) for hit in re.finditer(_EDGE.format(re.escape(name)), lowered)
        ]
    adjective = _adjective(territory)
    stems = {folded(stem): choice for stem, choice in territory.adjectives.items()}
    for hit in adjective.finditer(lowered) if adjective else ():
        stem = max((item for item in stems if hit["form"].startswith(item)), key=len)
        found.append(Mention(stems[stem], hit.start(), hit.end()))
    return tuple(sorted(found, key=lambda mention: mention.at))


def territories_named(text: str, territory: Territory | None) -> tuple[str, ...]:
    return tuple(dict.fromkeys(mention.choice for mention in mentions(text, territory)))
