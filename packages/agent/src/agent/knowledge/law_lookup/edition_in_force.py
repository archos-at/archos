from __future__ import annotations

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
from agent.common.binding_table import family_choices
from agent.common.binding_table import family_for
from agent.common.binding_table import family_name
from agent.common.binding_table import unrecorded_deviations
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings
from agent.common.knowledge_context import editions_in_reach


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


def _one_land(territory: str, binding: list[EditionBindings], day: str, when: str) -> list[str]:
    if len(binding) > 1:
        readings = [
            f"- {edition.name}: {bound_by(law)}" for edition in binding for law in _bindings_in(edition, territory)
        ]
        return [f"More than one edition binds in {territory}{f' on {day}' if day else ''}.", *readings]
    laws = _bindings_in(binding[0], territory)
    by = " and ".join(bound_by(law) for law in laws)
    return [
        f"{when} {binding[0].name}, {by}.",
        *deviation_calls(binding[:1], day, territory),
        *unrecorded_deviations(binding[:1], day, territory),
    ]


def _every_land(
    own: tuple[EditionBindings, ...], family: tuple[EditionBindings, ...], day: str, assumed: str
) -> list[str]:
    name = family_name(family)
    on = f" on {day}" if day else ""
    note = (
        f"No jurisdiction was named or assumed, so every Land is listed{on}."
        if not assumed
        else (
            f"No jurisdiction argument was passed, so every Land is listed{on}; "
            f"the site this turn assumes is {assumed}."
        )
    )
    rows = by_land(own)
    table = [f"{name}:", *rows] if rows else [f"The binding data holds no record of {name} in any Land{on}."]
    recorded = {binding.territory for edition in family for binding in (*edition.bindings, *edition.periods)}
    held = {binding.territory for edition in own for binding in edition.bindings}
    missing = sorted(recorded - held)
    gap = [f"The binding data holds no record{on} for {', '.join(missing)}."] if day and missing else []
    return [note, *table, *deviation_calls(own, day), *gap]


def edition_answer(instrument: str, territory: str = "", as_of: str = "") -> EditionAnswer | str:
    editions = editions_in_reach()
    family = family_for(instrument, editions)
    if not family:
        choices = family_choices(editions)
        if not choices:
            return "The knowledge context carries no edition bindings for this site."
        listed = ", ".join(choices)
        if not (instrument or "").strip():
            return f"Name the work in `instrument` to read its binding editions. Known works: {listed}."
        return f"No edition binding is recorded for {instrument!r}. Known works: {listed}."
    own = tuple(on_day(edition, as_of) for edition in family) if as_of else family
    land = territory
    if land:
        binding = [edition for edition in own if land in edition.binding_in]
        if binding:
            when = f"On {as_of} the edition in force in {land} was" if as_of else f"In {land} the edition in force is"
            lines = [
                BINDING_SOURCE,
                *_one_land(land, binding, as_of, when),
                *history_lines(family, land),
            ]
            return EditionAnswer(text="\n".join(lines), laws=_laws(binding, land))
        on = f" on {as_of}" if as_of else ""
        lines = [
            BINDING_SOURCE,
            f"The binding data holds no record of {family_name(family)} in {land}{on}; that does not say none bound.",
            *history_lines(family, land),
        ]
        return EditionAnswer(text="\n".join(lines), laws=())
    lines = [BINDING_SOURCE, *_every_land(own, family, as_of, "")]
    return EditionAnswer(text="\n".join(lines), laws=_laws(own, ""))
