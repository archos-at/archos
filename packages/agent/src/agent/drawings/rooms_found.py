"""Every room of a page as read: the rooms with their answers, and the scales their outlines were found at."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from agent.drawings import sheet_reading
from agent.drawings.sheet_answers import Answer
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_room import Stamp
from agent.drawings.sheet_scale import METRES_PER_POINT_ON_PAPER
from agent.drawings.sheet_scale import Hint
from agent.drawings.sheet_scale import decode_region
from agent.drawings.sheet_scale import hint_at
from agent.drawings.sheet_scale import note_hint
from agent.drawings.sheet_scale import scale_at
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

MAX_ROOMS = 400
ASSUMED_RATIO = 100
NOT_CLOSED = "its walls do not close around it in the linework"
NOT_CLOSED_REMEDY = "click inside it with 'room', or measure its corners with 'area'"


@dataclass(frozen=True)
class GeometryScale:
    metres_per_point: float
    basis: str


@dataclass(frozen=True)
class FoundRoom:
    points: tuple[tuple[float, float], ...]
    label_at: tuple[float, float]
    stamp: Stamp | None
    stamps_inside: int
    answer: Answer
    label: str | None = None
    name: str | None = None
    use: sheet_reading.Use | None = None
    method: str = "walls"  # what read the outline: the walls' cells or the line weights' faces
    alternative: tuple[tuple[float, float], ...] = ()  # the other method's outline, while nobody settled which is right

    @property
    def outlined(self) -> bool:
        return bool(self.points)


@dataclass(frozen=True)
class RoomsFound:
    page: int
    rooms: tuple[FoundRoom, ...]
    geometry: tuple[GeometryScale, ...]
    capped: bool = False
    read: bool = False

    @property
    def measured(self) -> list[Measurement]:
        return [room.answer for room in self.rooms if isinstance(room.answer, Measurement)]


@dataclass(frozen=True)
class Seen:
    """A label the reading names a room, whose walls close no outline around it."""

    place: Point
    label: str
    name: str


ASSUMED = GeometryScale(ASSUMED_RATIO * METRES_PER_POINT_ON_PAPER, f"an assumed 1:{ASSUMED_RATIO}")


def scale_key(scale: GeometryScale) -> float:
    return round(scale.metres_per_point, 9)


def geometry_scales(sheet: Sheet, request: Request) -> list[GeometryScale]:
    found = [
        GeometryScale(held.metres_per_point, held.label or "a person's calibration") for held in request.calibrations
    ]
    hints = [decode_region(sheet, region) for region in sheet.regions] + [note_hint(sheet)]
    found += [
        GeometryScale(hint.metres_per_point, f"{hint.label}, not confirmed") for hint in hints if isinstance(hint, Hint)
    ]
    return _distinct(found) or [ASSUMED]


def _distinct(scales: Sequence[GeometryScale]) -> list[GeometryScale]:
    kept: dict[float, GeometryScale] = {}
    for scale in scales:
        kept.setdefault(scale_key(scale), scale)
    return list(kept.values())


def note_covers_page(sheet: Sheet) -> bool:
    return not sheet.regions and isinstance(note_hint(sheet), Hint)


def scale_here(sheet: Sheet, place: Point, request: Request) -> float | None:
    reading = scale_at(sheet, place, request.calibrations)
    if reading.metres_per_point is not None:
        return round(reading.metres_per_point, 9)
    hint = hint_at(sheet, place)
    return round(hint.metres_per_point, 9) if isinstance(hint, Hint) else None


def unmeasured(sheet: Sheet, seen: Seen, request: Request) -> FoundRoom:
    answer = NoNumber(NOT_CLOSED, NOT_CLOSED_REMEDY, request.page, cause="no_room")
    return FoundRoom((), sheet.share(seen.place), None, 0, answer, seen.label, seen.name)
