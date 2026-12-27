import logging

from agent.common.wire_steps import TraceLane
from agent.common.wire_steps import TraceLaneSource
from knowledge_layer.search.grounding_hits import grounding_hit

logger = logging.getLogger(__name__)


def trace_lanes_for_chunks(chunks) -> tuple[TraceLane, ...]:
    return trace_lanes_for_hits(
        [
            grounding_hit(chunk, resolved={}, resolved_titles={}, resolved_folders={}, ambiguous=set())
            for chunk in chunks
        ]
    )


def trace_lanes_for_hits(hits) -> tuple[TraceLane, ...]:
    from agent.common.norm_registry import lane_for_knowledge_hit
    from agent.common.source_kinds import kind_for_lane

    lanes: dict[str, tuple[str, list]] = {}
    for hit in hits:
        key, label = lane_for_knowledge_hit(
            doc_class=hit.doc_class,
            file_name=hit.file_name,
            collection=hit.collection,
            shelf=hit.shelf,
            authored_by=hit.authored_by,
            source_format=hit.source_format,
        )
        lanes.setdefault(key, (label, []))[1].append(hit)
    return tuple(
        TraceLane(
            key=key,
            label=label,
            kind=kind_for_lane(key),
            hit_count=len(members),
            sources=_lane_sources(members),
        )
        for key, (label, members) in lanes.items()
    )


def _lane_detail(hit) -> str | None:
    page = f"p.{hit.page}" if hit.page is not None else ""
    if not hit.clause:
        return page or None
    return f"Pkt. {hit.clause} {page}".strip()


def _lane_sources(hits) -> list[TraceLaneSource]:
    sources: list[TraceLaneSource] = []
    seen: set[tuple[str, str]] = set()
    for hit in hits:
        detail = _lane_detail(hit)
        if not hit.file_name or (hit.file_name, detail or "") in seen:
            continue
        seen.add((hit.file_name, detail or ""))
        sources.append(_lane_source(hit, detail))
    return sources


def _lane_source(hit, detail: str | None) -> TraceLaneSource:
    from agent.common.provenance import provenance_metadata
    from agent.common.turn_status import current_retrieval_round
    from agent.common.turn_status import record_lane_hit

    source = TraceLaneSource(
        name=hit.file_name,
        title=hit.display_title if hit.display_title and hit.display_title != hit.file_name else None,
        detail=detail,
        shelf=str(hit.shelf) if hit.shelf is not None else None,
        round=current_retrieval_round(),
        provenance=provenance_metadata(hit.provenance) if hit.provenance is not None else None,
    )
    record_lane_hit(source.name, title=source.title, detail=source.detail, shelf=source.shelf)
    return source
