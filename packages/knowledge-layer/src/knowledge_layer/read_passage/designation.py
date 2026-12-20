from __future__ import annotations

import re
import unicodedata
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Sequence
from dataclasses import dataclass

_EDITION_WORD = r"(?:Ausgabe|Fassung|Stand)"
_TITLE_EDITION = re.compile(rf"^(?P<work>[^,]*\S)\s*,\s*{_EDITION_WORD}\b(?P<edition>.*)$", re.IGNORECASE)
_ASKED_EDITION = re.compile(rf"\b{_EDITION_WORD}\s+(?P<edition>(?:[^\W\d]+\s+)?\d{{4}})\b", re.IGNORECASE)
_QUOTES = "„“”‟\"«»‹›‚‘’'"
_QUOTED = re.compile(rf"(?:^|[\s(])[{_QUOTES}](?P<subject>[^{_QUOTES}]+)[{_QUOTES}]")
_SEPARATORS = re.compile(rf"[\s,;:()\-–—{_QUOTES}]+")


def _fold(text: str) -> str:
    return _SEPARATORS.sub(" ", unicodedata.normalize("NFC", text).casefold()).strip(" .")


def _words(edition: str) -> frozenset[str]:
    return frozenset(re.findall(r"\w+", edition.casefold()))


@dataclass(frozen=True)
class AskedTitle:
    name: str
    subject: str
    edition: frozenset[str]


def asked_title(text: str) -> AskedTitle:
    edition = _ASKED_EDITION.search(text)
    quoted = _QUOTED.search(text)
    return AskedTitle(
        name=_fold(_ASKED_EDITION.sub(" ", text)),
        subject=_fold(quoted["subject"]) if quoted else "",
        edition=_words(edition["edition"]) if edition else frozenset(),
    )


@dataclass(frozen=True)
class HeldWork[Row]:
    row: Row
    names: frozenset[str]
    edition: frozenset[str]
    subject: str


def edition_of_title(title: str) -> tuple[str, str] | None:
    match = _TITLE_EDITION.match(title.strip())
    return (match["work"], match["edition"]) if match else None


def _recorded_subjects() -> dict[str, str]:
    from agent.common.knowledge_context import editions_in_reach

    return {_fold(held.designation): _fold(held.title) for held in editions_in_reach() if held.designation}


def held_works[Row](rows: Iterable[Row], names: Callable[[Row], Sequence[str]]) -> list[HeldWork[Row]]:
    subjects = _recorded_subjects()
    works = []
    for row in rows:
        spelled = names(row)
        titled = next((parts for parts in map(edition_of_title, spelled) if parts), None)
        if titled is None:
            continue
        folded = frozenset(_fold(name) for name in spelled if not edition_of_title(name))
        subject = next((subjects[name] for name in sorted(folded) if name in subjects), "")
        works.append(HeldWork(row, folded, _words(titled[1]), subject))
    return works


@dataclass(frozen=True)
class Designated[Row]:
    matches: list[Row]
    near: list[Row]


def designated[Row](works: Sequence[HeldWork[Row]], text: str) -> Designated[Row]:
    asked = asked_title(text)
    named = [work for work in works if asked.name in work.names]
    near = named
    if not named:
        heads = {name for work in works for name in work.names if asked.name.startswith(f"{name} ")}
        head = max(heads, key=len, default="")
        rest = asked.name.removeprefix(head).strip()
        near = [work for work in works if head and (head in work.names or rest == work.subject)]
        named = [work for work in near if head in work.names and rest == (work.subject or asked.subject)]
    return Designated(
        matches=[work.row for work in named if asked.edition <= work.edition], near=[work.row for work in near]
    )


def binding_edition[Row](
    works: Sequence[HeldWork[Row]], rows: list[Row], text: str, file_name: Callable[[Row], str]
) -> list[Row]:
    from knowledge_layer.search import binds_here

    editions = [work.row for work in works]
    if len(rows) < 2 or asked_title(text).edition or not all(row in editions for row in rows):
        return rows
    return [row for row in rows if binds_here(None, file_name(row))] or rows
