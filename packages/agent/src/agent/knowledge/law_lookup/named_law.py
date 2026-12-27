from __future__ import annotations

import re

from public_sources.access.base import fold

from agent.common.edition_bindings import EditionBinding
from agent.common.knowledge_context import editions_in_reach
from agent.common.quoted_lines import named
from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.source import LawSource

_PARENTHESIS = re.compile(r"\s*\(([^()]*)\)")
_WORD = re.compile(r"[^\W_]+")
_YEAR = re.compile(r"\b(?:19|20)\d{2}\b")


def _places(law: LawSource, *, aliases: bool = False) -> set[str]:
    territory = law.lookup.territory
    if territory is None:
        return set()
    return {fold(name) for name in (*territory.choices, *(territory.aliases if aliases else ()))}


def without_places(name: str, law: LawSource) -> str:
    places = _places(law, aliases=True)

    def only_place(match: re.Match[str]) -> str:
        words = _WORD.findall(match.group(1))
        return "" if words and all(fold(word) in places for word in words) else match.group(0)

    kept = _PARENTHESIS.sub(only_place, name or "")
    kept = " ".join(word for word in kept.split() if fold(word.strip(",;")) not in places)
    return kept.strip(" ,;-–")


def words_of(text: str, law: LawSource) -> tuple[str, ...]:
    places = _places(law)
    words = (fold(word) for word in _WORD.findall(text or ""))
    return tuple(word for word in words if word and not word.isdigit() and word not in places)


def runs_in(words: tuple[str, ...], run: tuple[str, ...]) -> bool:
    return bool(run) and any(words[start : start + len(run)] == run for start in range(len(words) - len(run) + 1))


def binding_laws(territory: str) -> list[EditionBinding]:
    if not territory:
        return []
    found = [binding for edition in editions_in_reach() for binding in edition.bindings]
    own = [binding for binding in found if binding.territory == territory]
    return list({(binding.title, binding.address): binding for binding in own}.values())


def _names(binding: EditionBinding, law: LawSource) -> tuple[tuple[str, ...], ...]:
    return tuple(words_of(name, law) for name in (binding.title, binding.address, binding.designation) if name)


def closest_binding(address: Address, law: LawSource) -> EditionBinding | None:
    wanted = words_of(address.law, law)
    if not wanted:
        return None
    for binding in binding_laws(address.territory):
        if any(runs_in(words, wanted) or runs_in(wanted, words) for words in _names(binding, law)):
            return binding
    return None


def binding_title(binding: EditionBinding, law: LawSource) -> str:
    return without_places(binding.title, law)


def searched_titles(address: Address, law: LawSource) -> list[str]:
    binding = closest_binding(address, law)
    bound = binding_title(binding, law) if binding is not None else ""
    titles = (address.law, without_places(address.law, law), bound)
    return list(dict.fromkeys(title for title in titles if title))


def replaced_note(asked: str, read: str, law: LawSource) -> str:
    asked_years, read_years = _YEAR.findall(asked or ""), _YEAR.findall(read or "")
    if not asked_years or set(asked_years) <= set(read_years):
        return ""
    if not runs_in(words_of(read, law), words_of(asked, law)):
        return ""
    if read_years and max(read_years) > max(asked_years):
        return (
            f"[{named(asked)} is no longer in force: {named(read)} replaced it. "
            "The passages below are of the law that replaced it.]"
        )
    return f"[No {named(asked)} was found; the passages below are of {named(read)}, the law of that name in force.]"
