from __future__ import annotations

import re
from dataclasses import dataclass
from dataclasses import replace

from agent.common.binding_periods import history_lines
from agent.common.binding_periods import on_day
from agent.common.binding_periods import span
from agent.common.binding_table import BINDING_SOURCE
from agent.common.binding_table import bound_by
from agent.common.binding_table import by_land
from agent.common.binding_table import deviating
from agent.common.binding_table import deviation_calls
from agent.common.binding_table import family_in
from agent.common.binding_table import family_name
from agent.common.binding_table import unrecorded_deviations
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import editions_in_reach
from agent.knowledge.law_lookup.address import TERRITORY_FROM_BRIEF
from agent.knowledge.law_lookup.address import Address
from agent.knowledge.law_lookup.procedure_day import ProcedureReading
from agent.knowledge.law_lookup.procedure_day import asks_pending
from agent.knowledge.law_lookup.procedure_day import read_procedure
from agent.knowledge.law_lookup.procedure_lines import headline
from agent.knowledge.law_lookup.procedure_lines import procedure_lines

_ASKS_EDITION = re.compile(
    r"\b(ausgabe|ausgaben|edition|editions|fassung|version|gilt|gelten|verbindlich|bindend|massgeblich|"
    r"anzuwenden|binds|binding|in force|applies|apply)\b",
    re.IGNORECASE,
)
_ASKS_HISTORY = re.compile(
    r"\b(davor|vorher|bisher|frueher|früher|frühere[nmrs]?|bis wann|history|before|previous|earlier|until when)\b",
    re.IGNORECASE,
)
_ASKS_DEVIATIONS = re.compile(
    r"\b(abweichung\w*|massgabe\w*|maßgabe\w*|deviation\w*|deviate\w*|proviso\w*)", re.IGNORECASE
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
            stated.setdefault(replace(binding, since=None, until=None, deviations=()), []).append(
                f"{edition.name} {span(binding)}{deviating(binding)}"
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


def _one_land(territory: str, binding: list[EditionBindings], day: str, question: str, when: str) -> list[str]:
    if len(binding) > 1:
        readings = [
            f"- {edition.name}: {bound_by(law)}" for edition in binding for law in _bindings_in(edition, territory)
        ]
        return [f"More than one edition binds in {territory}{f' on {day}' if day else ''}. {_NO_SEARCH}", *readings]
    laws = _bindings_in(binding[0], territory)
    by = " and ".join(bound_by(law) for law in laws)
    unrecorded = unrecorded_deviations(binding[:1], day, territory) if _ASKS_DEVIATIONS.search(question) else []
    return [f"{when} {binding[0].name}, {by}. {_NO_SEARCH}", *deviation_calls(binding[:1], day, territory), *unrecorded]


Family = tuple[EditionBindings, ...]


def _unrecorded(family: Family, own: Family, territory: str) -> list[str]:
    recorded = {binding.territory for edition in family for binding in (*edition.bindings, *edition.periods)}
    held = {binding.territory for edition in own for binding in edition.bindings}
    return sorted(recorded - held - {territory})


def _unrecorded_in(family: Family, land: str, day: str) -> str:
    on = f" on {day}" if day else ""
    return f"The binding data holds no record of {family_name(family)} in {land}{on}; that does not say none bound."


def _every_land(own: Family, family: Family, land: str, assumed: str, day: str) -> list[str]:
    name = family_name(family)
    on = f" on {day}" if day else ""
    if land:
        why = _unrecorded_in(family, land, day)
    elif assumed:
        why = f"No Land was named, so every Land is listed{on}; the place this turn assumes is {assumed}."
    else:
        why = f"No Land was named, so every Land is listed{on}."
    rows = by_land(own)
    table = [f"{name}:", *rows] if rows else [f"The binding data holds no record of {name} in any Land{on}."]
    missing = _unrecorded(family, own, land or assumed) if day else []
    gap = [f"The binding data holds no record{on} for {', '.join(missing)}."] if missing else []
    return [f"{why} {_NO_SEARCH}", *table, *deviation_calls(own, day), *gap]


def _named_lands(
    own: Family, family: Family, lands: tuple[str, ...], day: str, question: str, reading: ProcedureReading | None
) -> list[str]:
    lines: list[str] = []
    for land in lands:
        binding = [edition for edition in own if land in edition.binding_in]
        unrecorded = [f"{_unrecorded_in(family, land, day)} {_NO_SEARCH}"]
        when = headline(family, land, day, reading)
        lines += _one_land(land, binding, day, question, when) if binding else unrecorded
    return lines


def _history_of(family: Family, land: str, asked: bool) -> list[str]:
    lines = history_lines(family, land)
    if lines or not asked:
        return lines
    return [f"The binding data holds no earlier edition of {family_name(family)} in {land}."]


def _histories(family: Family, question: str, lands: tuple[str, ...], as_of: str) -> list[str]:
    asked = _ASKS_HISTORY.search(question) is not None or asks_pending(question)
    if not as_of and not asked:
        return []
    if lands:
        return [line for land in lands for line in _history_of(family, land, asked)]
    every = sorted({binding.territory for edition in family for binding in (*edition.bindings, *edition.periods)})
    return [line for land in every for line in history_lines(family, land)]


def edition_in_force_answer(question: str, address: Address, *, as_of: str = "") -> EditionAnswer | None:
    if address.has_section or not asks_edition(question):
        return None
    family = family_in(question, editions_in_reach())
    if not family:
        return None
    reading = None if as_of else read_procedure(question)
    as_of = reading.day.day if reading and reading.day else as_of
    own = tuple(on_day(edition, as_of) for edition in family) if as_of else family
    territory = address.territory if address.territory_source != TERRITORY_FROM_BRIEF else ""
    lands = address.territories or ((territory,) if territory else ())
    read_day = procedure_lines(reading, family, lands)
    if len(lands) > 1:
        lines = _named_lands(own, family, lands, as_of, question, reading)
        laws = tuple(law for land in lands for law in _laws(own, land))
    else:
        land = lands[0] if lands else ""
        binding = [edition for edition in own if land and land in edition.binding_in]
        if binding:
            lines = _one_land(land, binding, as_of, question, headline(family, land, as_of, reading))
        else:
            lines = _every_land(own, family, land, address.territory, as_of)
        laws = _laws(binding, land) if binding else _laws(own, "")
    text = [BINDING_SOURCE, *read_day, *lines, *_histories(family, question, lands, as_of)]
    return EditionAnswer(text="\n".join(text), laws=laws)
