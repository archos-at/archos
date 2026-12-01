from __future__ import annotations

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext

LAW_RECORD_SOURCE_TYPE = "law_record"
LAW_RECORD_LANE = "building_law_record"
LAW_RECORD_LANE_LABEL = "Rechtsstand der Plattform"


def is_law_record(entry: SourceEntry) -> bool:
    return entry.source_type == LAW_RECORD_SOURCE_TYPE


def _entry(use: EditionUse) -> SourceEntry | None:
    record = use.record
    if record is None:
        return None
    return SourceEntry(
        title=record.line,
        citation_key=record.citation_key,
        source_type=LAW_RECORD_SOURCE_TYPE,
        chunk_text=record.line,
        work_id=use.work_id,
        edition_id=use.edition_id,
        public_url=use.source_url,
    )


def law_record_entries(context: KnowledgeContext) -> list[SourceEntry]:
    shown = context.text or ""
    if context.withholds_law or not shown.strip():
        return []
    entries = (_entry(use) for use in context.uses if use.role == "binding")
    return [entry for entry in entries if entry is not None and f"„{entry.citation_key}“" in shown]


def register_law_records(registry: SourceRegistry, context: KnowledgeContext) -> int:
    entries = law_record_entries(context)
    for entry in entries:
        held = registry.entry_for_citation_key(entry.citation_key or "")
        if held is not None and is_law_record(held):
            held.title, held.chunk_text = entry.title, entry.chunk_text
            held.work_id, held.edition_id = entry.work_id, entry.edition_id
            held.public_url = entry.public_url
        else:
            registry.add(entry)
    return len(entries)
