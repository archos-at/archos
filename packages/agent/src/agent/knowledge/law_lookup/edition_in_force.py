from __future__ import annotations

import re
from dataclasses import dataclass
from dataclasses import replace

from agent.common.binding_table import BINDING_SOURCE
from agent.common.binding_table import bound_by
from agent.common.binding_table import by_land
from agent.common.binding_table import deviation_calls
from agent.common.binding_table import family_in
from agent.common.binding_table import family_name
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import editions_in_reach
from agent.knowledge.law_lookup.address import TERRITORY_FROM_BRIEF
from agent.knowledge.law_lookup.address import Address

_ASKS_EDITION = re.compile(
    r"\b(ausgabe|ausgaben|edition|editions|fassung|version|gilt|gelten|verbindlich|bindend|massgeblich|"
    r"anzuwenden|binds|binding|in force|applies|apply)\b",
    re.IGNORECASE,
)
_NO_SEARCH = "No search was made."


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


def _bindings_in(edition: EditionBindings, territory: str) -> list[EditionBinding]:
    return [binding for binding in edition.bindings if not territory or binding.territory == territory]


def _laws(editions: list[EditionBindings] | tuple[EditionBindings, ...], territory: str) -> tuple[BindingLaw, ...]:
    stated: dict[EditionBinding, list[str]] = {}
    for edition in editions:
        for binding in _bindings_in(edition, territory):
            stated.setdefault(replace(binding, since=None, deviations=()), []).append(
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


def _one_land(territory: str, binding: list[EditionBindings]) -> list[str]:
    if len(binding) > 1:
        readings = [
            f"- {edition.name}: {bound_by(law)}" for edition in binding for law in _bindings_in(edition, territory)
        ]
        return [f"More than one edition binds in {territory}. {_NO_SEARCH}", *readings]
    laws = _bindings_in(binding[0], territory)
    by = " and ".join(bound_by(law) for law in laws)
    return [f"In {territory} the edition in force is {binding[0].name}, {by}. {_NO_SEARCH}", *deviation_calls(laws)]


def _every_land(own: tuple[EditionBindings, ...], address: Address) -> list[str]:
    territory = address.territory
    if territory and address.territory_source != TERRITORY_FROM_BRIEF:
        why = f"No edition binds in {territory}."
    elif territory:
        why = f"No Land was named, so every Land is listed; the place this turn assumes is {territory}."
    else:
        why = "No Land was named, so every Land is listed."
    rows = by_land(own)
    table = [f"{family_name(own)}:", *rows] if rows else [f"{family_name(own)} binds in no Land."]
    return [f"{why} {_NO_SEARCH}", *table]


def edition_in_force_answer(question: str, address: Address, *, reads_past_day: bool) -> EditionAnswer | None:
    if address.has_section or reads_past_day or not asks_edition(question):
        return None
    own = family_in(question, editions_in_reach())
    if not own:
        return None
    territory = address.territory if address.territory_source != TERRITORY_FROM_BRIEF else ""
    binding = [edition for edition in own if territory and territory in edition.binding_in]
    lines = _one_land(territory, binding) if binding else _every_land(own, address)
    laws = _laws(binding, territory) if binding else _laws(own, "")
    return EditionAnswer(text="\n".join([BINDING_SOURCE, *lines]), laws=laws)
