from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Any
from typing import Literal
from typing import NamedTuple

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field

from agent.common.action_outcome import ActionOutcome
from agent.common.action_outcome import SettledStatus
from agent.common.quoted_lines import quote
from agent.common.tool_facts import note_evidence
from agent.common.turn_file_kinds import turn_states
from agent.common.turn_status import record_lane_hit
from agent.common.wire_action import MeasuredShape
from agent.drawings import sheet_count
from agent.drawings import sheet_listing
from agent.drawings import sheet_measure
from agent.drawings import sheet_overlaps
from agent.drawings import sheet_room
from agent.drawings import sheet_rooms
from agent.drawings.sheet_answers import Answer
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_answers import render
from agent.drawings.sheet_count import MAX_WHAT_CHARS
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_count import render_count
from agent.drawings.sheet_figures import Kind
from agent.drawings.sheet_listing import Listing
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_proposal import proposal_for
from agent.drawings.sheet_proposal import proposal_lines
from agent.drawings.sheet_rooms import RoomsFound
from agent.drawings.sheet_rooms import render_rooms
from agent.knowledge.restricted_use import may_name
from agent.tools.measuring_rows import DRAWING_MEASURING
from agent.tools.measuring_rows import drawing_row
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

from ..execute.tool_data import ToolData
from ..execute.tool_data import keep_tool_data
from ..look.counts import note_count
from ..look.reading import kinds_of
from . import sorting_store
from .answer_records import structured
from .sheet_source import LoadedSheet
from .sheet_source import load_sheet

logger = logging.getLogger(__name__)

Operation = Literal[
    "sheet",
    "figures",
    "rooms",
    "text_overlaps",
    "scale_check",
    "clearance",
    "distance",
    "path",
    "area",
    "room",
    "rooms_detected",
    "count",
]
MEASURING = DRAWING_MEASURING
ANSWER_TIMEOUT_S = 100
NOT_ENABLED = (
    "drawing_measure is not available in this conversation: measuring from PDF drawings is not switched on for "
    "this organization, or this run has no project with a PDF. Look at the page instead, and state no length "
    "worked out from a printed scale."
)

TOOL_DESCRIPTION = (
    "Read and measure a page of a PDF drawing of this project (a floor plan, a section, a site plan plotted from "
    "CAD) from the file itself: its printed figures as text, its linework as geometry. Places are shares of the "
    "page as shown, 0 to 1, origin top left, as in look's `region`: look first to see where things are, then "
    "pass points. Points are [x, y]; `start` and `end` (`from`, `to`) are the two.\n"
    "\n"
    "operation:\n"
    "  'sheet'       - size, format, whether it is a scan, each region's scale with its state, the unit convention. "
    "Start here once per page.\n"
    "  'figures'     - printed figures in `region` ([x, y, w, h]), filtered by `query` (a substring) or `kind`.\n"
    "  'rooms'       - the room stamps: name, printed area and further lines, as printed.\n"
    "  'text_overlaps' - every pair of printed figures lying on top of each other in `region` (or the whole page), "
    "worst first, from the text layer. Use it for legibility or colliding labels: it finds overlaps the image "
    "hides.\n"
    "  'scale_check' - whether the page's own dimension figures corroborate the scale hinted for `region`.\n"
    "  'clearance'   - the clear width between two lines: `start` and `end` placed near the two faces. The "
    "engine moves each to the one line within reach; with two lines in reach it returns the crossings and no "
    "number, and you call again with `between`: [i, j].\n"
    "  'distance'    - between two points, each moved to the one line end or corner within reach.\n"
    "  'path', 'area' - along or inside `points` ([[x, y], ...]), each moved the same way.\n"
    "  'room'        - area of the room around the point `start`, from its walls, doors closed; names its stamp.\n"
    "  'rooms_detected' - every room of the page in one pass: outline, area with interval, its stamp and whether the "
    "printed area agrees, and the total. Use it for a room list or schedule instead of 'room' per room.\n"
    "  'count'       - how often one kind of symbol occurs in `region` (none: the page), named in `what`, "
    "pointed at with `start`, or both; sure and unsure apart.\n"
    "\n"
    "`threshold_min` / `threshold_max` (metres, or m² for an area): a value to compare with, which you pass from "
    "the requirement you looked up; the answer then says met, not_met or undecidable. A scale is verified (a "
    "person calibrated it), estimated (the file hints at it and the sheet's own figures agree) or uncalibrated. "
    "An estimated scale gives a length with a caveat and never a verdict; an uncalibrated one gives no number. "
    "`snap` false takes points as given. To keep a measurement, place it with annotation-create, shape `line`, "
    "`path` or `polygon`, on the points answered; the server measures it again. "
    "'No number' and 'undecidable' are answers: report the reason and the remedy as given, and do not work a "
    "length out yourself from a printed scale. Quote every number as returned, with its interval and provenance."
)


class DrawingMeasureInput(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    operation: Operation = Field(description="What to read or measure; start with 'sheet'.")
    document: str = Field(
        default="",
        description="The PDF's file name, `@v3` added for a version; empty for the open document or the subject.",
    )
    page: int = Field(default=1, ge=1, description="The page, starting at 1.")
    region: list[float] | None = Field(
        default=None,
        min_length=4,
        max_length=4,
        description="[x, y, w, h] in shares of the page, origin top left.",
    )
    query: str = Field(default="", max_length=120, description="Text a figure must contain, for 'figures'.")
    kind: Kind | None = Field(default=None, description="The kind of figure to list, for 'figures'.")
    limit: int = Field(
        default=50, ge=1, le=200, description="Rows at most, for 'figures', 'rooms' and 'text_overlaps'."
    )
    start: list[float] | None = Field(
        default=None,
        alias="from",
        min_length=2,
        max_length=2,
        description="[x, y]: the first point.",
    )
    end: list[float] | None = Field(
        default=None, alias="to", min_length=2, max_length=2, description="[x, y]: the second point."
    )
    between: list[int] | None = Field(
        default=None, min_length=2, max_length=2, description="Two crossing indices a refused 'clearance' returned."
    )
    points: list[list[float]] = Field(
        default_factory=list, max_length=60, description="[[x, y], ...] for 'path' and 'area', in order."
    )
    what: str | None = Field(
        default=None, max_length=MAX_WHAT_CHARS, description="For 'count': what to count, e.g. 'doors'."
    )
    snap: bool = Field(
        default=True,
        description="False: the points as given, off any linework.",
    )
    threshold_min: float | None = Field(
        default=None, ge=0, allow_inf_nan=False, description="A minimum to compare with, in m or m²."
    )
    threshold_max: float | None = Field(
        default=None, ge=0, allow_inf_nan=False, description="A maximum to compare with, in m or m²."
    )


def _need_two(arguments: DrawingMeasureInput, page: int) -> NoNumber | None:
    if arguments.start is None or arguments.end is None:
        return NoNumber(
            f"'{arguments.operation}' needs two points", "pass `start` and `end` (`from`, `to`) as [x, y]", page
        )
    return None


def measure(
    loaded: LoadedSheet, arguments: DrawingMeasureInput, as_placed: bool = False
) -> Answer | Count | RoomsFound:
    as_placed = as_placed or not arguments.snap
    request = Request(
        loaded.page, arguments.threshold_min, arguments.threshold_max, loaded.calibrations, as_placed=as_placed
    )
    sheet = loaded.sheet
    if arguments.operation == "rooms_detected":
        return sheet_rooms.detect_rooms(sheet, request)
    if arguments.operation == "count":
        return sheet_count.count(
            sheet, arguments.region, request, at=arguments.start, what=arguments.what, namer=kinds_of
        )
    if arguments.operation == "room":
        if arguments.start is None:
            return NoNumber("'room' needs a point", "pass `start` (`from`) as [x, y] inside the room", loaded.page)
        return sheet_room.room(sheet, arguments.start, request)
    if arguments.operation in ("path", "area"):
        operation = sheet_measure.path if arguments.operation == "path" else sheet_measure.area
        return operation(sheet, arguments.points, request)
    missing = _need_two(arguments, loaded.page)
    if missing is not None:
        return missing
    if arguments.operation == "distance":
        return sheet_measure.distance(sheet, arguments.start, arguments.end, request)
    return sheet_measure.clearance(sheet, arguments.start, arguments.end, request, arguments.between)


def listing(loaded: LoadedSheet, arguments: DrawingMeasureInput) -> tuple[Listing, ...]:
    sheet = loaded.sheet
    if arguments.operation == "sheet":
        return (sheet_listing.overview(sheet, loaded.calibrations),)
    if arguments.operation == "figures":
        return (sheet_listing.figures(sheet, arguments.region, arguments.query, arguments.kind, arguments.limit),)
    if arguments.operation == "rooms":
        return (sheet_listing.rooms(sheet, arguments.limit),)
    if arguments.operation == "text_overlaps":
        return (sheet_overlaps.text_overlaps(sheet, arguments.region, arguments.limit),)
    return sheet_listing.scale_check(sheet, arguments.region)


def _listed(found: Listing) -> str:
    parts = ["\n".join(found.head)]
    if found.quoted:
        parts.append(quote("\n".join(found.quoted)))
    return "\n".join(parts)


def _confirmation(loaded: LoadedSheet, result: Answer | Count | RoomsFound) -> list[str]:
    if not loaded.document_id or isinstance(result, Count | RoomsFound):
        return []
    proposal = proposal_for(loaded.sheet, result.scale, loaded.page)
    return [] if proposal is None else proposal_lines(proposal, loaded.document_id)


@dataclass(frozen=True)
class Answered:
    text: str
    status: SettledStatus
    loaded: LoadedSheet | None = None
    measured: Measurement | None = None
    data: ToolData | None = None


class Records(NamedTuple):
    content: dict[str, Any]
    rows: int
    noun: str


class Reply(NamedTuple):
    text: str
    answered: bool
    measured: Measurement | None
    counted: Count | None = None
    records: Records | None = None


_BASIS = {"vector_verified": "confirmed", "vector_estimated": "estimated", "printed_figure": "printed"}


def shape_of(measured: Measurement) -> MeasuredShape:
    ratio = measured.scale.ratio if measured.provenance != "printed_figure" else None
    return MeasuredShape(
        quantity=measured.quantity,
        points=[[min(1.0, max(0.0, x)), min(1.0, max(0.0, y))] for x, y in measured.points],
        value=measured.value,
        unit=measured.unit,
        basis=_BASIS[measured.provenance],
        ratio=ratio if ratio and ratio > 0 else None,
    )


def _shown(operation: str, result: Answer | Count | RoomsFound) -> str:
    if operation == "count":
        return render_count(result)
    if operation == "rooms_detected":
        return render_rooms(result)
    return render(result)


def _records(loaded: LoadedSheet, result: Answer | Count | RoomsFound) -> Records | None:
    if isinstance(result, RoomsFound):
        return Records(structured(result, loaded.sheet.scan)["rooms"], len(result.rooms), "rooms")
    if isinstance(result, Count):
        return Records(structured(result)["count"], result.total, "places")
    return None


def _listed_records(operation: str, listings: tuple[Listing, ...]) -> Records | None:
    records = [record for found in listings for record in found.records]
    return Records({operation: records}, len(records), operation) if records else None


def answer(loaded: LoadedSheet, arguments: DrawingMeasureInput) -> Reply:
    head = f"File: {loaded.file_name}, page {loaded.page}"
    if loaded.calibrations_unread:
        head += (
            f"\n{loaded.calibrations_unread} stored calibration(s) of this page could not be read and were not used."
        )
    if arguments.operation in MEASURING:
        result = measure(loaded, arguments)
        if arguments.operation == "count":
            sorting_store.keep(loaded)
        lines = [head, _shown(arguments.operation, result), *_confirmation(loaded, result)]
        measured = result if isinstance(result, Measurement) else None
        counted = result if isinstance(result, Count) else None
        return Reply(
            "\n".join(lines),
            measured is not None or isinstance(result, Count | RoomsFound),
            measured,
            counted,
            _records(loaded, result),
        )
    listings = listing(loaded, arguments)
    records = _listed_records(arguments.operation, listings)
    return Reply("\n".join([head, *(_listed(found) for found in listings)]), True, None, records=records)


def _data_of(loaded: LoadedSheet, operation: str, records: Records | None) -> ToolData | None:
    if records is None:
        return None
    return ToolData(
        tool="drawing_measure",
        operation=operation,
        about=f"{loaded.file_name}, page {loaded.page}",
        content=records.content,
        rows=records.rows,
        row_noun=records.noun,
        provenance="Read from the drawing's own text and linework; places are shares of the page, origin top left.",
    )


async def _answered(arguments: DrawingMeasureInput) -> Answered:
    if not turn_states("pdf"):
        return Answered(NOT_ENABLED, "error")
    loaded = await load_sheet(arguments.document, arguments.page)
    if isinstance(loaded, str):
        return Answered(loaded, "error")
    try:
        text, answered, measured, counted, records = await asyncio.wait_for(
            asyncio.to_thread(answer, loaded, arguments), ANSWER_TIMEOUT_S
        )
    except TimeoutError:
        return Answered(
            f"File: {loaded.file_name}, page {loaded.page}\nNo answer: the page is too dense for '"
            f"{arguments.operation}' to finish in time. Narrow `region`, or read the page with look.",
            "error",
        )
    status: SettledStatus = "ok" if answered else "empty"
    if not may_name(loaded.collection):
        return Answered(text, status)
    record_lane_hit(loaded.file_name, detail=f"{arguments.operation} · p.{loaded.page}")
    if counted is not None and loaded.document_id:
        ringed = note_count(loaded.document_id, loaded.file_name, counted, loaded.version_id)
        text = f"{text}\n{ringed}" if ringed else text
    return Answered(text, status, loaded, measured, _data_of(loaded, arguments.operation, records))


def _placed(result: Answered) -> dict[str, Any]:
    loaded = result.loaded
    if loaded is None:
        return {}
    return {
        "target": loaded.file_name,
        "document_id": loaded.document_id,
        "pages": str(loaded.page),
        "measure": shape_of(result.measured) if result.measured and loaded.document_id else None,
    }


async def run_drawing_measure(arguments: DrawingMeasureInput) -> str:
    outcome = ActionOutcome()
    row = drawing_row(arguments.model_dump())
    try:
        result = await _answered(arguments)
        outcome.failed = result.status == "error"
        outcome.settle(row, default=result.status, **_placed(result))
        if outcome.failed:
            return result.text
        note_evidence(result.text)
        handed = await keep_tool_data(result.data) if result.data else ""
        return f"{result.text}\n{handed}" if handed else result.text
    except BaseException:
        row.finish("error")
        raise


class DrawingMeasureConfig(FunctionBaseConfig, name="drawing_measure"): ...


@register_function(config_type=DrawingMeasureConfig)
async def drawing_measure(tool_config: DrawingMeasureConfig, builder: Builder):
    async def _drawing_measure(arguments: DrawingMeasureInput) -> str:
        return await run_drawing_measure(arguments)

    yield FunctionInfo.from_fn(_drawing_measure, input_schema=DrawingMeasureInput, description=TOOL_DESCRIPTION)
