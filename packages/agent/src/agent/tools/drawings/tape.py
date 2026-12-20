from __future__ import annotations

import asyncio
from collections.abc import Iterable
from collections.abc import Sequence
from typing import Annotated
from typing import Any
from typing import Literal
from uuid import UUID

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.common.turn_file_kinds import turn_states
from agent.drawings import sheet_probe
from agent.drawings.sheet_answers import CAUSE_OF_UNSNAPPED
from agent.drawings.sheet_answers import Answer
from agent.drawings.sheet_answers import Cause
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_count import MAX_WHAT_CHARS
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_count import Symbol
from agent.drawings.sheet_rooms import FoundRoom
from agent.drawings.sheet_rooms import RoomsFound
from agent.drawings.sheet_scale import display_ratio
from agent.drawings.sheet_types import inert

from ..look.resolve import stated_document
from .measure_register import ANSWER_TIMEOUT_S
from .measure_register import DrawingMeasureInput
from .measure_register import measure
from .sheet_source import LoadedSheet
from .sheet_source import load_resolved_sheet

TapeOperation = Literal["distance", "path", "area", "room", "rooms_detected", "count", "snap"]
EXACT_POINTS: dict[str, int] = {"distance": 2, "room": 1, "rooms_detected": 0}
COUNT_POINTS = (0, 1, 2, 3)
WITHOUT_POINTS = frozenset({"rooms_detected", "count"})
MAX_POINTS = 60
Share = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]


class TapeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    file_name: str = Field(min_length=1, max_length=1024)
    collection: str = Field(min_length=1, max_length=256)
    document_id: UUID | None = Field(default=None, description="The drawing's document id; its pixels are read by it")
    page: int = Field(default=1, ge=1)
    operation: TapeOperation
    points: list[tuple[Share, Share]] = Field(default_factory=list, max_length=MAX_POINTS)
    what: str | None = Field(
        default=None, max_length=MAX_WHAT_CHARS, description="For 'count': what to count, in words"
    )

    @model_validator(mode="after")
    def _placed(self) -> TapeRequest:
        if not self.points and self.operation not in WITHOUT_POINTS:
            raise ValueError(f"'{self.operation}' takes at least one point")
        return self


def _pairs(points: Iterable[Sequence[float]]) -> list[list[float]]:
    return [[float(point[0]), float(point[1])] for point in points]


def _printed_check(answer: Measurement) -> dict[str, Any] | None:
    if answer.provenance == "printed_figure" or answer.printed is None:
        return None
    return {"text": inert(answer.printed.text), "agrees": answer.printed.agrees}


def _measurement(answer: Measurement) -> dict[str, Any]:
    low, high = answer.interval
    outcome = answer.outcome
    return {
        "quantity": answer.quantity,
        "value": answer.value,
        "unit": answer.unit,
        "low": low,
        "high": high,
        "provenance": answer.provenance,
        "scaleState": answer.scale.state,
        "scaleRatio": answer.scale.ratio,
        "printed": inert(answer.printed.text) if answer.provenance == "printed_figure" and answer.printed else None,
        "printedCheck": _printed_check(answer),
        "perimeter": answer.perimeter,
        "verdict": outcome.verdict if outcome is not None else None,
        "reasons": list(outcome.reasons) if outcome is not None else [],
        "points": _pairs(answer.points),
        "room": list(answer.room),
        "judgements": [
            {"kind": j.kind, "count": j.count, "otherwise": j.otherwise, "widestM": j.widest_m}
            for j in answer.judgements
        ],
    }


def _no_number(
    code: Cause, reason: str, remedy: str, scale_state: str | None = None, candidates: Iterable = ()
) -> dict[str, Any]:
    return {
        "noNumber": {
            "code": code,
            "reason": reason,
            "remedy": remedy,
            "scaleState": scale_state,
            "candidates": _pairs(candidates),
        }
    }


_SCAN_READS_AS: frozenset[str] = frozenset({"uncalibrated", "none_in_reach"})


def _symbol(symbol: Symbol | None) -> dict[str, Any] | None:
    if symbol is None:
        return None
    return {"kind": symbol.kind, "sure": symbol.sure, "meaning": inert(symbol.meaning) if symbol.meaning else None}


def _count(found: Count) -> dict[str, Any]:
    return {
        "total": found.total,
        "withExample": found.with_example,
        "example": list(found.example) if found.example else None,
        "boxes": [list(box) for box in found.boxes],
        "unsure": [list(box) for box in found.unsure],
        "symbol": _symbol(found.symbol),
        "lookedFor": inert(found.looked_for) if found.looked_for else None,
        "within": list(found.within) if found.within else None,
        "suggestions": [{"kind": item.kind, "found": item.found} for item in found.suggestions],
        "kinds": [{"kind": item.kind, "found": item.found} for item in found.on_sheet],
        "read": found.read,
        "exampleInLegend": found.example_in_legend,
        "notLookedAt": found.not_looked_at,
        "leftOut": found.left_out,
        "unread": [list(box) for box in found.unread],
    }


def _found_room(room: FoundRoom, scan: bool) -> dict[str, Any]:
    stamp = room.stamp
    return {
        "points": _pairs(room.points),
        "labelAt": list(room.label_at),
        "stamp": [inert(line) for line in stamp.lines] if stamp else [],
        "printedArea": inert(stamp.area_text) if stamp and stamp.area_text else None,
        "stampsInside": room.stamps_inside,
        "label": inert(room.label) if room.label else None,
        "name": inert(room.name, 160) if room.name else None,
        "use": room.use,
        "method": room.method,
        "alternative": _pairs(room.alternative),
        **structured(room.answer, scan),
    }


def _rooms(found: RoomsFound, scan: bool) -> dict[str, Any]:
    return {
        "rooms": [_found_room(room, scan) for room in found.rooms],
        "scales": [
            {"ratio": display_ratio(scale.metres_per_point), "basis": inert(scale.basis)} for scale in found.geometry
        ],
        "capped": found.capped,
        "read": found.read,
    }


def structured(answer: Answer | Count | RoomsFound, scan: bool = False) -> dict[str, Any]:
    if isinstance(answer, RoomsFound):
        return {"rooms": _rooms(answer, scan)}
    if isinstance(answer, Count):
        return {"count": _count(answer)}
    if isinstance(answer, Measurement):
        return {"measurement": _measurement(answer)}
    state = answer.scale.state if answer.scale is not None else None
    code: Cause = "scan" if scan and answer.cause in _SCAN_READS_AS else answer.cause
    return _no_number(code, answer.reason, answer.remedy, state, answer.candidates)


def arguments_of(request: TapeRequest) -> DrawingMeasureInput:
    points = _pairs(request.points)
    if request.operation == "distance":
        return DrawingMeasureInput.model_validate(
            {"operation": "distance", "page": request.page, "from": points[0], "to": points[-1]}
        )
    if request.operation == "room":
        return DrawingMeasureInput.model_validate({"operation": "room", "page": request.page, "from": points[0]})
    if request.operation == "rooms_detected":
        return DrawingMeasureInput(operation="rooms_detected", page=request.page)
    if request.operation == "count":
        return _count_arguments(request, points)
    return DrawingMeasureInput(operation=request.operation, page=request.page, points=points)


def _count_arguments(request: TapeRequest, points: list[list[float]]) -> DrawingMeasureInput:
    region = None
    if len(points) >= 2:
        (ax, ay), (bx, by) = points[0], points[1]
        region = [min(ax, bx), min(ay, by), abs(bx - ax), abs(by - ay)]
    at = points[-1] if len(points) in (1, 3) else None
    return DrawingMeasureInput.model_validate(
        {"operation": "count", "page": request.page, "region": region, "from": at, "what": request.what}
    )


def measured(loaded: LoadedSheet, request: TapeRequest) -> dict[str, Any]:
    exact = EXACT_POINTS.get(request.operation)
    if request.operation == "count" and len(request.points) not in COUNT_POINTS:
        return _no_number("other", "'count' takes a box, a point, or a box and a point", "pass 0 to 3 points")
    if exact is not None and len(request.points) != exact:
        return _no_number("other", f"'{request.operation}' takes exactly {exact} point(s)", f"pass exactly {exact}")
    return structured(measure(loaded, arguments_of(request), as_placed=True), loaded.sheet.scan)


def _snap_of(loaded: LoadedSheet, share: Sequence[float]) -> dict[str, Any]:
    sheet = loaded.sheet
    found = sheet_probe.snap(sheet, sheet.point(share))
    if isinstance(found, sheet_probe.Snapped):
        return {
            "snapped": list(sheet.share(found.point)),
            "movedPt": found.moved,
            "code": None,
            "detail": None,
            "candidates": [],
        }
    candidates = _pairs(sheet.share(place) for place in found.candidates[:MAX_POINTS])
    code = CAUSE_OF_UNSNAPPED.get(found.cause, "other")
    return {
        "snapped": None,
        "movedPt": None,
        "code": "scan" if sheet.scan and code in _SCAN_READS_AS else code,
        "detail": found.reason,
        "candidates": candidates,
    }


def snapped(loaded: LoadedSheet, request: TapeRequest) -> dict[str, Any]:
    return {"snap": [_snap_of(loaded, share) for share in request.points]}


async def run_tape(request: TapeRequest) -> dict[str, Any]:
    if not turn_states("pdf"):
        return {"refused": "not_enabled"}
    resolved = stated_document(request.file_name, request.collection, request.document_id)
    loaded = await load_resolved_sheet(resolved, request.page)
    if isinstance(loaded, str):
        return _no_number("other", loaded, "")
    work = snapped if request.operation == "snap" else measured
    try:
        return await asyncio.wait_for(asyncio.to_thread(work, loaded, request), ANSWER_TIMEOUT_S)
    except TimeoutError:
        return _no_number(
            "too_dense", "the page is too dense to answer in time", "zoom in and place the points on clear corners"
        )
