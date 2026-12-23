from __future__ import annotations

import logging
from dataclasses import dataclass

from pydantic import BaseModel
from pydantic import Field

from agent.common.action_outcome import ActionOutcome
from agent.common.action_rows import ActionRow
from agent.knowledge.law_lookup.address import AddressRefusal
from agent.knowledge.law_lookup.address import parse_address
from agent.knowledge.law_lookup.address import territory_sentence
from agent.knowledge.law_lookup.as_of import as_of_error
from agent.knowledge.law_lookup.as_of import parse_day
from agent.knowledge.law_lookup.as_of import reads_today
from agent.knowledge.law_lookup.as_of import today
from agent.knowledge.law_lookup.as_of import today_note
from agent.knowledge.law_lookup.asked import also_matched_line
from agent.knowledge.law_lookup.asked import in_force_lines
from agent.knowledge.law_lookup.asked import other_subsections_lines
from agent.knowledge.law_lookup.asked import reads_for
from agent.knowledge.law_lookup.asked import swap_lines
from agent.knowledge.law_lookup.asked import unfound_lines
from agent.knowledge.law_lookup.cache import ttl_seconds
from agent.knowledge.law_lookup.candidates import Search
from agent.knowledge.law_lookup.candidates import collect_candidates
from agent.knowledge.law_lookup.candidates import picked_versions
from agent.knowledge.law_lookup.candidates import territory_example
from agent.knowledge.law_lookup.client import SourceClient
from agent.knowledge.law_lookup.description import describe
from agent.knowledge.law_lookup.description import input_model
from agent.knowledge.law_lookup.edition_in_force import edition_answer
from agent.knowledge.law_lookup.extract import select_passages
from agent.knowledge.law_lookup.fetch import fetch_documents
from agent.knowledge.law_lookup.ingest import ingest_documents
from agent.knowledge.law_lookup.miss import contents_message
from agent.knowledge.law_lookup.miss import miss_message
from agent.knowledge.law_lookup.passages import build_passages
from agent.knowledge.law_lookup.passages import picked_sections
from agent.knowledge.law_lookup.render import format_edition_answer
from agent.knowledge.law_lookup.render import format_listing
from agent.knowledge.law_lookup.render import format_passages
from agent.knowledge.law_lookup.render import listing_notes
from agent.knowledge.law_lookup.render import unread_versions
from agent.knowledge.law_lookup.source import LawSource
from agent.knowledge.law_lookup.source import law_source
from agent.knowledge.law_lookup.telemetry import capture_passages
from agent.knowledge.law_lookup.telemetry import emit_lookup_span
from agent.knowledge.law_lookup.trace import LookupTrace
from agent.knowledge.law_lookup.turn_source import WITHHELD_PREFIX
from agent.knowledge.law_lookup.turn_source import dropped_note
from agent.knowledge.law_lookup.turn_source import note_fallback
from agent.knowledge.law_lookup.turn_source import note_unreadable
from agent.knowledge.law_lookup.turn_source import released_law_source
from agent.knowledge.law_lookup.turn_source import turn_source
from agent.knowledge.law_lookup.turn_source import withheld_note
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

logger = logging.getLogger(__name__)

_MAX_BOUND = 16


class LawLookupToolConfig(FunctionBaseConfig, name="law_lookup"):
    source: str = Field(
        description=(
            "The repository record (configs/sources/, by id) read when no released record reaches the turn; "
            "it must carry a `lookup` block. Named by the binding, never by code."
        ),
    )
    tool_name: str = Field(
        default="law_lookup",
        description=(
            "The name this tool is bound under, as its errors, its sources step and its retrieval span state it. "
            "Set it to the binding's name: the citation parser and the eval columns key on it."
        ),
    )
    base_url: str = Field(default="", description="The search API's base URL; empty: the record's")
    timeout: float = Field(default=60.0, description="HTTP timeout in seconds")
    catalog_path: str = Field(
        default="",
        description="DEPRECATED (ADR-0025): a legacy flat catalog YAML. Empty = the norm registry (configs/norms).",
    )
    ingest_into_knowledge: bool = Field(
        default=True,
        description=(
            "Ingest each fetched document's FULL text into the per-session knowledge collection, so "
            "read_passage can reopen another provision of it later in the conversation"
        ),
    )
    cache_ttl_days: int = Field(default=7, description="How long fetched documents stay in the shared cache")


@register_function(config_type=LawLookupToolConfig)
async def law_lookup(tool_config: LawLookupToolConfig, builder: Builder):
    fallback = law_source(tool_config.source)
    lookup = _Lookup(tool_config)

    async def _law_lookup(arguments: BaseModel) -> str:
        asked = arguments.model_dump()
        return await lookup.call(
            view=asked["view"],
            instrument=asked["instrument"],
            provisions=asked["provisions"],
            query=asked["query"],
            jurisdiction=asked["jurisdiction"],
            application=asked["application"],
            as_of=asked["as_of"],
        )

    _law_lookup.__annotations__ = {"arguments": input_model(fallback), "return": str}

    try:
        yield FunctionInfo.from_fn(_law_lookup, description=describe(fallback))
    finally:
        await lookup.aclose()


@dataclass
class _Bound:
    law: LawSource
    client: object
    search: Search
    origin: str = ""
    revision: str = ""


class _Lookup:
    def __init__(self, config: LawLookupToolConfig) -> None:
        self.config = config
        self.ttl = ttl_seconds(config.cache_ttl_days)
        self.bound: dict[str, _Bound] = {}
        self.retired: list[_Bound] = []

    def _bind(self, key: str, law: LawSource, origin: str, revision: str) -> _Bound:
        if key not in self.bound:
            if len(self.bound) >= _MAX_BOUND:  # revisions come and go; a process keeps a few
                self.retired.append(self.bound.pop(next(iter(self.bound))))
            client = SourceClient(law, base_url=self.config.base_url, timeout=self.config.timeout)
            search = Search(law=law, client=client, catalog_path=self.config.catalog_path)
            self.bound[key] = _Bound(law=law, client=client, search=search, origin=origin, revision=revision)
        return self.bound[key]

    def for_turn(self) -> tuple[_Bound, str]:
        chosen = turn_source()
        if chosen is not None:
            try:
                law = released_law_source(chosen)
            except ValueError:  # SourceError, LawSourceError: a record this build cannot read
                note_unreadable(chosen.key, chosen.revision_id)
            else:
                return self._bind(f"turn:{chosen.revision_id}", law, "turn", chosen.revision_id), ""
        law = law_source(self.config.source)
        note_fallback(law)
        bound = self._bind(f"repository:{self.config.source}", law, "repository", "")
        return bound, withheld_note(law) or dropped_note(law)

    async def aclose(self) -> None:
        for bound in [*self.bound.values(), *self.retired]:
            await bound.client.aclose()

    async def call(
        self,
        *,
        view: str = "passages",
        instrument: str = "",
        provisions: list[str] | None = None,
        query: str = "",
        jurisdiction: str = "",
        application: str = "",
        as_of: str = "",
    ) -> str:
        bound, note = self.for_turn()
        if note.startswith(WITHHELD_PREFIX):
            return note
        law = bound.law
        instrument, query, jurisdiction = instrument.strip(), query.strip(), jurisdiction.strip()
        application, as_of = application.strip(), as_of.strip()
        if error := as_of_error(as_of):
            return error
        if application and law.lookup.collection(application) is None:
            choices = ", ".join(f'"{c.id}"' for c in law.lookup.collections)
            return f"Error: {self.config.tool_name} has no application {application!r}; choose one of {choices}."
        if view != "editions" and not (instrument or query or provisions):
            language = law.wording.language or law.lookup.language
            return (
                f"Error: {self.config.tool_name} needs `instrument` (a law's title, document number or URL) or "
                f"`query` search terms in {language}."
            )
        outcome = ActionOutcome()
        row = ActionRow("law", query=query or instrument, target=instrument)
        try:
            result = await self._answer(
                bound,
                view=view,
                instrument=instrument,
                provisions=list(provisions or ()),
                query=query,
                jurisdiction=jurisdiction,
                application=application,
                outcome=outcome,
                as_of=as_of,
                note=note,
            )
        except AddressRefusal as refusal:
            row.finish("error")
            return f"Error: {refusal}"
        except BaseException:
            row.finish("error")
            raise
        outcome.settle(row)
        return result

    async def _answer(
        self,
        bound: _Bound,
        *,
        view: str,
        instrument: str,
        provisions: list[str],
        query: str,
        jurisdiction: str,
        application: str,
        outcome: ActionOutcome,
        as_of: str,
        note: str,
    ) -> str:
        law, tool = bound.law, self.config.tool_name
        if view == "editions":
            address = parse_address(instrument, [], jurisdiction, law)
            answer = edition_answer(address.law or instrument, address.territory, as_of, national=address.national)
            if isinstance(answer, str):
                return answer
            outcome.hits = len(answer.laws)
            notes = [line for line in (note, territory_sentence(address, law)) if line]
            return format_edition_answer(answer, law, tool, notes)
        address = parse_address(instrument, provisions, jurisdiction, law)
        now = today()
        current = bool(as_of) and reads_today(as_of, now)
        trace = LookupTrace(
            collection=application, as_of="" if current else as_of, as_of_today=as_of if current else ""
        )
        trace.source, trace.source_revision, trace.source_origin = law.source.id, bound.revision, bound.origin
        trace.candidates = await collect_candidates(bound.search, address, trace, trace.as_of, query)
        reads = reads_for(trace.candidates, address)
        documents = await fetch_documents(bound.client, trace.candidates, trace, self.ttl, reads)
        selections = select_passages(address, documents, trace, law, reads)
        dates = await picked_versions(bound.search, picked_sections(selections), address)
        passages = build_passages(selections, address, law, now, dates)
        ingested = await ingest_documents(
            documents, self.config.ingest_into_knowledge, law, self.ttl, listings=trace.listings
        )
        emit_lookup_span(query or instrument, address, trace, passages, tool)
        outcome.hits = len(passages)
        notes = [line for line in (note, today_note(as_of, now) if current else "") if line]
        if not passages and trace.listings:
            return format_listing(trace.listings, address, law, tool, notes)
        if not passages and trace.headings and not address.has_section and not query:
            return "\n".join([*notes, contents_message(address, trace, law)])
        if not passages:
            matched = [candidate.title for candidate in trace.candidates]
            example = territory_example(bound.search, address.territory, matched)
            return "\n".join([*notes, miss_message(query or instrument, address, trace, law, example, query)])
        capture_passages(passages)
        day = parse_day(trace.as_of) or now
        facts = swap_lines(passages, address, law) + in_force_lines(passages, now)
        facts += unfound_lines(passages, address, trace, law, f"on {day.isoformat()}" if trace.as_of else "today")
        facts += other_subsections_lines(selections, law) + also_matched_line(address, trace, law)
        notes += unread_versions(trace, law) + listing_notes(trace.listings, law)
        return format_passages(passages, ingested, address, law, tool, notes, facts)
