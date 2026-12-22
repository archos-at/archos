from __future__ import annotations

from collections.abc import Iterable
from collections.abc import Sequence
from typing import Any

from agent.drawings.sheet_answers import Answer
from agent.drawings.sheet_answers import Cause
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_count import Symbol
from agent.drawings.sheet_rooms import FoundRoom
from agent.drawings.sheet_rooms import RoomsFound
from agent.drawings.sheet_scale import display_ratio
from agent.drawings.sheet_types import inert


def pairs(points: Iterable[Sequence[float]]) -> list[list[float]]:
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
        "points": pairs(answer.points),
        "room": list(answer.room),
        "judgements": [
            {"kind": j.kind, "count": j.count, "otherwise": j.otherwise, "widestM": j.widest_m}
            for j in answer.judgements
        ],
    }


def no_number(
    code: Cause, reason: str, remedy: str, scale_state: str | None = None, candidates: Iterable = ()
) -> dict[str, Any]:
    return {
        "noNumber": {
            "code": code,
            "reason": reason,
            "remedy": remedy,
            "scaleState": scale_state,
            "candidates": pairs(candidates),
        }
    }


SCAN_READS_AS: frozenset[str] = frozenset({"uncalibrated", "none_in_reach"})


def _symbol(symbol: Symbol | None) -> dict[str, Any] | None:
    if symbol is None:
        return None
    return {"kind": symbol.kind, "sure": symbol.sure, "meaning": inert(symbol.meaning) if symbol.meaning else None}


def count_record(found: Count) -> dict[str, Any]:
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
        "points": pairs(room.points),
        "labelAt": list(room.label_at),
        "stamp": [inert(line) for line in stamp.lines] if stamp else [],
        "printedArea": inert(stamp.area_text) if stamp and stamp.area_text else None,
        "stampsInside": room.stamps_inside,
        "label": inert(room.label) if room.label else None,
        "name": inert(room.name, 160) if room.name else None,
        "use": room.use,
        "method": room.method,
        "alternative": pairs(room.alternative),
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
        return {"count": count_record(answer)}
    if isinstance(answer, Measurement):
        return {"measurement": _measurement(answer)}
    state = answer.scale.state if answer.scale is not None else None
    code: Cause = "scan" if scan and answer.cause in SCAN_READS_AS else answer.cause
    return no_number(code, answer.reason, answer.remedy, state, answer.candidates)
