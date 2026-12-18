from __future__ import annotations

import re
from dataclasses import dataclass
from dataclasses import replace

from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import editions_in_reach
from agent.knowledge.law_lookup.address import Address

_ASKS_EDITION = re.compile(
    r"\b(ausgabe|ausgaben|edition|editions|fassung|version|gilt|gelten|verbindlich|bindend|massgeblich|"
    r"anzuwenden|binds|binding|in force|applies|apply)\b",
    re.IGNORECASE,
)
_YEAR_SUFFIX = re.compile(r"-\d{4}$")
_HEAD = "Read from the base knowledge's binding relations, the data project-get `view: base` shows."


def _fold(text: str) -> str:
    folded = text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub(r"[^a-z0-9]+", "-", folded.replace("richtlinie", "rl")).strip("-")


def family_of(edition_id: str) -> str:
    return _YEAR_SUFFIX.sub("", edition_id.removeprefix("edition:"))


def _family_in(question: str, families: set[str]) -> str:
    asked = f"-{_fold(question)}-"
    named = [family for family in families if f"-{family}-" in asked or f"-{family.replace('-rl-', '-')}-" in asked]
    return max(named, key=len, default="")


@dataclass(frozen=True)
class BindingLaw:
    title: str
    work_id: str
    address: str | None
    territory: str
    source_url: str | None
    statement: str


@dataclass(frozen=True)
class EditionAnswer:
    text: str
    laws: tuple[BindingLaw, ...]


def _bound_by(binding: EditionBinding) -> str:
    since = f" since {binding.since}" if binding.since else ""
    if not binding.address or binding.title in binding.address:
        return f"binding{since} by {binding.address or binding.title}"
    return f"binding{since} by {binding.address} ({binding.title})"


def _bindings_in(edition: EditionBindings, territory: str) -> list[EditionBinding]:
    return [binding for binding in edition.bindings if not territory or binding.territory == territory]


def _readings(edition: EditionBindings, territory: str) -> list[str]:
    bindings = _bindings_in(edition, territory)
    if not bindings:
        return [f"- {edition.name}: binds in no Land"]
    return [f"- {edition.name}: {binding.territory}, {_bound_by(binding)}" for binding in bindings]


def _laws(editions: list[EditionBindings], territory: str) -> tuple[BindingLaw, ...]:
    stated: dict[EditionBinding, list[str]] = {}
    for edition in editions:
        for binding in _bindings_in(edition, territory):
            stated.setdefault(replace(binding, since=None), []).append(
                f"{edition.name}{f' since {binding.since}' if binding.since else ''}"
            )
    return tuple(
        BindingLaw(
            title=binding.title,
            work_id=binding.work_id,
            address=binding.address,
            territory=binding.territory,
            source_url=binding.source_url,
            statement=f"Makes binding in {binding.territory}: {'; '.join(names)}.",
        )
        for binding, names in stated.items()
    )


def asks_edition(question: str) -> bool:
    return _ASKS_EDITION.search(question or "") is not None


def edition_in_force_answer(question: str, address: Address, *, reads_past_day: bool) -> EditionAnswer | None:
    if address.has_section or reads_past_day or not asks_edition(question):
        return None
    editions = editions_in_reach()
    family = _family_in(question, {family_of(edition.edition_id) for edition in editions})
    if not family:
        return None
    own = sorted(
        (edition for edition in editions if family_of(edition.edition_id) == family), key=lambda e: e.edition_id
    )
    territory = address.territory
    binding = [edition for edition in own if territory and territory in edition.binding_in]
    if len(binding) == 1:
        by = " and ".join(_bound_by(law) for law in _bindings_in(binding[0], territory))
        answer = f"In {territory} the edition in force is {binding[0].name}, {by}. No search was made."
    elif binding:
        listed = [line for edition in binding for line in _readings(edition, territory)]
        answer = "\n".join([f"More than one edition binds in {territory}:", *listed])
    else:
        where = (
            f"No edition binds in {territory}." if territory else "No Land was named; each edition binds where listed."
        )
        answer = "\n".join([where, *(line for edition in own for line in _readings(edition, ""))])
    laws = _laws(binding, territory) if binding else _laws(own, "")
    return EditionAnswer(text=f"{_HEAD}\n{answer}", laws=laws)
