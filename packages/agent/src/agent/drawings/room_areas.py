from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon

from agent.drawings import sheet_rooms
from agent.drawings.room_stamps import MeasuredArea
from agent.drawings.room_stamps import PlanRoom
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_types import Sheet


def _centre(room: PlanRoom) -> ShapelyPoint:
    x, y, width, height = room.box
    return ShapelyPoint(x + width / 2, y + height / 2)


def _measured(found: sheet_rooms.RoomsFound, room: PlanRoom, rooms: Sequence[PlanRoom]) -> MeasuredArea | None:
    centre = _centre(room)
    for detected in found.rooms:
        answer = detected.answer
        outline = Polygon(detected.points)
        if not (isinstance(answer, Measurement) and outline.contains(centre)):
            continue
        if detected.stamps_inside > 1 or sum(outline.contains(_centre(other)) for other in rooms) > 1:
            return None
        low, high = answer.interval
        return MeasuredArea(answer.value, low, high, answer.provenance, answer.scale.ratio)
    return None


def with_measured_areas(sheet: Sheet, rooms: Sequence[PlanRoom], page: int) -> list[PlanRoom]:
    if all(room.area is not None for room in rooms):
        return list(rooms)
    found = sheet_rooms.detect_rooms(sheet, Request(page=page))
    if not isinstance(found, sheet_rooms.RoomsFound):
        return list(rooms)
    return [room if room.area is not None else replace(room, measured=_measured(found, room, rooms)) for room in rooms]
