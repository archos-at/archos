from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict
from dataclasses import dataclass
from typing import TYPE_CHECKING
from typing import Any

from pydantic_core import to_jsonable_python

from agent.common.action_rows import capturing_settled_rows
from agent.common.action_rows import emit_literal_search
from agent.common.action_rows import recording_literal_searches
from agent.common.image_view_budget import note_region_viewed
from agent.common.tool_facts import FILE_ACCESS_KEY
from agent.common.tool_facts import ToolFacts
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import note_evidence
from agent.common.tool_facts import noted_facts
from agent.common.turn_status import begin_lane_capture
from agent.common.turn_status import end_lane_capture
from agent.common.turn_status import get_lane_captures
from agent.common.turn_status import record_lane_hit
from agent.knowledge.restricted_use import note_collections_read
from agent.observability.retrieval_trace import RETRIEVAL_SPAN_PREFIX
from agent.observability.retrieval_trace import emit_step_span
from agent.observability.retrieval_trace import recording_step_spans
from agent.tools.bim.measurement_sources import MeasurementSource
from agent.tools.bim.measurement_sources import begin_measurement_capture
from agent.tools.bim.measurement_sources import end_measurement_capture
from agent.tools.bim.measurement_sources import get_measurement_captures
from agent.tools.bim.measurement_sources import record_measurements
from agent.tools.execute.tool_data import ToolData
from agent.tools.execute.tool_data import handing_tool_data_to_the_door
from agent.tools.execute.tool_data import keep_tool_data
from agent.tools.look.cards import looking_for_the_door
from agent.tools.look.cards import show_look
from agent.tools.look.counts import counting_for_the_door
from agent.tools.look.counts import hold_door_count

if TYPE_CHECKING:
    from agent.tools.workspace.client import ToolResult

logger = logging.getLogger(__name__)

READS_KEY = "reads"
MEASUREMENTS_KEY = "measurements"
READ_KEY = "read"
DATA_KEY = "data"
COUNTS_KEY = "counts"
COLLECTIONS_KEY = "collections"
LOOKS_KEY = "looks"
SPANS_KEY = "spans"
LITERAL_KEY = "literal"
EVIDENCE_KEY = "evidence"
PLAN_KEY = "plan"

COUNTED = ("documents", "searched", "files", "folders")


_LANE_FIELDS = ("name", "title", "detail", "shelf", "connector_id")

_READ_FIELDS = {
    "status": "status",
    "target": "target",
    "document_id": "documentId",
    "pages": "pages",
    "incomplete": "incomplete",
    "measure": "measure",
    "counts": "counts",
}


@dataclass
class _Recorded:
    rows: list[dict[str, Any]]
    data: list[ToolData]
    counted: list[dict[str, Any]]
    looked: list[dict[str, Any]]
    spans: list[dict[str, Any]]
    literal: list[str]
    facts: ToolFacts

    def records(self) -> dict[str, Any]:
        records: dict[str, Any] = {
            READS_KEY: [{key: hit[key] for key in _LANE_FIELDS if key in hit} for hit in get_lane_captures()],
            MEASUREMENTS_KEY: [entry.to_door() for entry in get_measurement_captures()],
            DATA_KEY: asdict(self.data[-1]) if self.data else None,
            COUNTS_KEY: list(self.counted),
            READ_KEY: _read_of(self.rows[-1]) if self.rows else None,
            COLLECTIONS_KEY: sorted(self.facts.collections),
            LOOKS_KEY: list(self.looked),
            SPANS_KEY: list(self.spans),
            LITERAL_KEY: list(self.literal),
            EVIDENCE_KEY: self.facts.evidence,
            PLAN_KEY: self.facts.plan,
            FILE_ACCESS_KEY: self.facts.file_access,
        }
        return to_jsonable_python({key: value for key, value in records.items() if value}, fallback=str)


def _read_of(row: dict[str, Any]) -> dict[str, Any]:
    return {name: row[key] for key, name in _READ_FIELDS.items() if row.get(key) is not None}


@contextmanager
def recording_door_records() -> Iterator[_Recorded]:
    lanes = begin_lane_capture()
    measurements = begin_measurement_capture()
    try:
        with (
            capturing_settled_rows() as rows,
            handing_tool_data_to_the_door() as data,
            counting_for_the_door() as counted,
            looking_for_the_door() as looked,
            recording_step_spans() as spans,
            recording_literal_searches() as literal,
            collecting_facts() as facts,
        ):
            yield _Recorded(
                rows=rows,
                data=data,
                counted=counted,
                looked=looked,
                spans=spans,
                literal=literal,
                facts=facts,
            )
    finally:
        end_measurement_capture(measurements)
        end_lane_capture(lanes)


@dataclass(frozen=True)
class Replayed:
    text: str
    status: str | None
    placed: dict[str, Any]
    hits: int | None
    counts: dict[str, int]


def _replay_reads(records: dict[str, Any]) -> None:
    for hit in records.get(READS_KEY) or []:
        if isinstance(hit, dict) and isinstance(hit.get("name"), str):
            record_lane_hit(
                hit["name"],
                title=hit.get("title"),
                detail=hit.get("detail"),
                shelf=hit.get("shelf"),
                connector_id=hit.get("connector_id"),
            )


def _replay_measurements(records: dict[str, Any]) -> None:
    entries: list[MeasurementSource] = []
    for record in records.get(MEASUREMENTS_KEY) or []:
        try:
            entries.append(MeasurementSource.from_door(record))
        except KeyError, TypeError, AttributeError:
            logger.warning("A measurement on a door answer did not read as one", exc_info=True)
    record_measurements(entries)


def _replay_counts(records: dict[str, Any]) -> list[str]:
    return [line for line in (hold_door_count(counted) for counted in records.get(COUNTS_KEY) or []) if line]


async def _replay_data(records: dict[str, Any]) -> str:
    data = records.get(DATA_KEY)
    if not isinstance(data, dict):
        return ""
    try:
        return await keep_tool_data(ToolData(**data))
    except TypeError:
        logger.warning("The data on a door answer did not read as a tool's result", exc_info=True)
        return ""


def _record(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _placed(read: dict[str, Any]) -> dict[str, Any]:
    placed = {key: read[name] for key, name in _READ_FIELDS.items() if key not in ("status", "counts") and name in read}
    return {key: value for key, value in placed.items() if value is not None}


def _replay_collections(records: dict[str, Any]) -> None:
    collections = records.get(COLLECTIONS_KEY)
    if isinstance(collections, list):
        note_collections_read(name for name in collections if isinstance(name, str))


def _replay_file_access(records: dict[str, Any]) -> None:
    for tried in records.get(FILE_ACCESS_KEY) or []:
        match tried:
            case [str(name), str(reason)]:
                noted_facts().file_access.append((name, reason))


def replay_evidence(records: dict[str, Any]) -> None:
    evidence = records.get(EVIDENCE_KEY)
    if isinstance(evidence, str):
        note_evidence(evidence)


def _replay_looks(records: dict[str, Any]) -> None:
    for look in records.get(LOOKS_KEY) or []:
        document = look.get("document") if isinstance(look, dict) else None
        item = look.get("item") if isinstance(look, dict) else None
        if not isinstance(document, dict) or not isinstance(item, dict) or not document.get("name"):
            continue
        show_look(look)
        if item.get("scope") == "region":
            note_region_viewed()


def _replay_spans(records: dict[str, Any]) -> None:
    for span in records.get(SPANS_KEY) or []:
        name = span.get("name") if isinstance(span, dict) else None
        if isinstance(name, str) and name.startswith(RETRIEVAL_SPAN_PREFIX):
            emit_step_span(name, _record(span.get("input")), _record(span.get("output")))
    for mode in records.get(LITERAL_KEY) or []:
        if isinstance(mode, str):
            emit_literal_search(mode)


async def replay(text: str, records: dict[str, Any]) -> Replayed:
    _replay_spans(records)
    _replay_looks(records)
    _replay_collections(records)
    _replay_file_access(records)
    replay_evidence(records)
    _replay_reads(records)
    _replay_measurements(records)
    lines = [text, *_replay_counts(records), await _replay_data(records)]
    read = _record(records.get(READ_KEY))
    counts = _record(read.get("counts"))
    status = read.get("status") if read.get("status") in ("ok", "empty", "error") else None
    hits = counts.get("hits")
    return Replayed(
        text="\n".join(line for line in lines if line),
        status=status,
        placed=_placed(read),
        hits=hits if isinstance(hits, int) else None,
        counts={key: value for key, value in counts.items() if key in COUNTED and isinstance(value, int)},
    )


async def present(result: ToolResult, _arguments: dict[str, Any], observed: dict[str, Any]) -> str:
    if result.is_error:
        return result.text
    replayed = await replay(result.text, result.records)
    if replayed.status is not None:
        observed["settled"] = replayed.status
    if replayed.placed:
        observed["placed"] = replayed.placed
    if replayed.hits is not None:
        observed["hits"] = replayed.hits
    if replayed.counts:
        observed[COUNTS_KEY] = replayed.counts
    return replayed.text
