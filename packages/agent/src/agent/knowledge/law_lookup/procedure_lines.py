from __future__ import annotations

from collections.abc import Sequence

from agent.common.edition_bindings import EditionBindings
from agent.knowledge.law_lookup.procedure_day import ProcedureDay
from agent.knowledge.law_lookup.procedure_day import ProcedureReading


def _changes_within(family: Sequence[EditionBindings], lands: Sequence[str], day: ProcedureDay) -> list[str]:
    changes = sorted(
        {
            (binding.since, binding.territory, edition.label)
            for edition in family
            for binding in (*edition.bindings, *edition.periods)
            if binding.since and day.day < binding.since <= day.last and (not lands or binding.territory in lands)
        }
    )
    return [
        f"Within that period the edition changed in {land} on {since}, to {label}: a procedure filed before "
        f"{since} falls under the edition in force on {day.day} below, one filed from {since} on under {label}. "
        "Which of the two binds it depends on its filing day and the rule for procedures pending at the change below; "
        "ask for the filing day."
        for since, land, label in changes
    ]


def first_change(family: Sequence[EditionBindings], land: str, day: ProcedureDay) -> str:
    return min(
        (
            binding.since
            for edition in family
            for binding in (*edition.bindings, *edition.periods)
            if binding.since and day.day < binding.since <= day.last and binding.territory == land
        ),
        default="",
    )


def headline(family: Sequence[EditionBindings], land: str, day: str, reading: ProcedureReading | None) -> str:
    period = reading.day if reading and reading.day and reading.day.last else None
    if period is None:
        return f"On {day} the edition in force in {land} was" if day else f"In {land} the edition in force is"
    change = first_change(family, land, period)
    end = f"the change on {change}" if change else period.last
    return f"From {period.day} to {end}, the edition in force in {land} was"


def _day_lines(family: Sequence[EditionBindings], lands: Sequence[str], day: ProcedureDay) -> list[str]:
    if not day.last:
        return [f"The procedure's day, read from the question ({day.said}): {day.day}."]
    return [
        f"The procedure's day, read from the question ({day.said}), is a period, {day.day} to {day.last}, "
        f"read on {day.day}.",
        *_changes_within(family, lands, day),
    ]


def procedure_lines(
    reading: ProcedureReading | None, family: Sequence[EditionBindings], lands: Sequence[str]
) -> list[str]:
    if reading is None:
        return []
    lines = _day_lines(family, lands, reading.day) if reading.day else []
    if reading.unread:
        listed = "; ".join(f'"{unread.said}" ({unread.why})' for unread in reading.unread)
        lines.append(f"Not read as the procedure's day: {listed}.")
    if reading.day is None and reading.unread:
        lines.append("No date in the question is the procedure's day, so the editions below are today's.")
    return lines
