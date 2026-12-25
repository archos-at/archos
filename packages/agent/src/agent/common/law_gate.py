from __future__ import annotations

from collections.abc import Iterable
from typing import TYPE_CHECKING

from agent.common.knowledge_context import HOME_COUNTRY_SET_BY
from agent.common.knowledge_context import RELEASED_BY
from agent.common.knowledge_context import base_update_note
from agent.common.knowledge_context import gate_note
from agent.common.knowledge_context import gate_policy
from agent.common.knowledge_context import law_tools_allowed
from agent.common.knowledge_context import turn_knowledge_context

if TYPE_CHECKING:
    from agent.citations.entries import SourceEntry

LAW_SOURCE_COUNTRIES: dict[str, str] = {"ris": "AT"}

BUILDING_LAW_TAG = "<building_law>"


def law_sources_withheld(*, reads_turn_sources: bool = False) -> frozenset[str]:
    if reads_turn_sources and turn_carries_readable_source():
        return frozenset()
    return frozenset(source for source, country in LAW_SOURCE_COUNTRIES.items() if not law_tools_allowed(country))


def turn_carries_readable_source() -> bool:
    return any(law_tools_allowed(source.country) for source in turn_knowledge_context().sources)


def withheld_notice(source_id: str, label: str) -> str | None:
    country = LAW_SOURCE_COUNTRIES.get(source_id.lower())
    return None if country is None else withheld_notice_for_country(country, label)


def withheld_notice_for_country(country: str, label: str) -> str | None:
    if law_tools_allowed(country):
        return None
    context = turn_knowledge_context()
    site = context.site_country or "a country"
    reason = {
        "organization_unplaced": "the office's country is not set, so no country's law is read",
        "not_entitled": f"the site is in {site} and this office's workspace does not include its law",
        "knowledge_unavailable": "the building-law base could not be read for this turn",
    }.get(context.gate, f"{label} holds the law of {country}, which this turn does not read")
    who = {"organization_unplaced": HOME_COUNTRY_SET_BY, "not_entitled": RELEASED_BY}.get(context.gate)
    if context.gate == "site_unknown" and country.upper() not in context.retrieval_countries:
        reason, who = f"no building law of {country} is released for this office", RELEASED_BY
    return (
        f"Not executed: {label} was not consulted because {reason}.{f' {who}' if who else ''} Answer with what "
        "you already have, say in one sentence which source could not be read and why, and keep confidence "
        "below high."
    )


def law_unsettled(cited: Iterable[SourceEntry]) -> bool:
    if gate_policy(turn_knowledge_context().gate).settled:
        return False
    from agent.citations.source_identity import source_lane
    from agent.common.source_kinds import kind_for_lane

    return any(kind_for_lane(source_lane(entry)[0]) == "building_law" for entry in cited)


def jurisdiction_note() -> str | None:
    return gate_note(turn_knowledge_context(), frozenset(LAW_SOURCE_COUNTRIES.values()))


def law_base_update() -> str | None:
    return base_update_note(turn_knowledge_context())


def building_law_block(chain_text: str | None) -> str | None:
    if not chain_text or not chain_text.strip() or turn_knowledge_context().withholds_law:
        return None
    return f"{BUILDING_LAW_TAG}\n{chain_text.strip()}\n</building_law>"


def turn_building_law_block() -> str | None:
    return building_law_block(turn_knowledge_context().text)
