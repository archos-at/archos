from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon

from agent.drawings import room_reading
from agent.drawings import sheet_lines
from agent.drawings import sheet_reading
from agent.drawings import sheet_room
from agent.drawings.room_hatch import hatched
from agent.drawings.room_levels import MAX_UNGLAZED_OPENING_M
from agent.drawings.room_levels import MIN_CLEAR_WIDTH_M
from agent.drawings.room_levels import Face
from agent.drawings.room_levels import Levels
from agent.drawings.room_levels import label_point
from agent.drawings.room_levels import room_sized
from agent.drawings.room_levels import sheet_furniture
from agent.drawings.room_levels import stamp_centres
from agent.drawings.room_levels import stamps_inside
from agent.drawings.sheet_answers import CONFIRM_THE_SCALE
from agent.drawings.sheet_answers import Answer
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_answers import render
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_room import MAX_OPENING_M
from agent.drawings.sheet_room import Outline
from agent.drawings.sheet_room import Stamp
from agent.drawings.sheet_scale import METRES_PER_POINT_ON_PAPER
from agent.drawings.sheet_scale import Hint
from agent.drawings.sheet_scale import decode_region
from agent.drawings.sheet_scale import display_ratio
from agent.drawings.sheet_scale import hint_at
from agent.drawings.sheet_scale import note_hint
from agent.drawings.sheet_scale import scale_at
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

MAX_SEGMENTS_ON_PAGE = 250_000
MAX_ROOMS = 400
ASSUMED_RATIO = 100
_ON_EDGE_PT = 1.0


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


def _distinct(scales: Sequence[GeometryScale]) -> list[GeometryScale]:
    kept: dict[float, GeometryScale] = {}
    for scale in scales:
        kept.setdefault(round(scale.metres_per_point, 9), scale)
    return list(kept.values())


def _key(scale: GeometryScale) -> float:
    return round(scale.metres_per_point, 9)


ASSUMED = GeometryScale(ASSUMED_RATIO * METRES_PER_POINT_ON_PAPER, f"an assumed 1:{ASSUMED_RATIO}")


def geometry_scales(sheet: Sheet, request: Request) -> list[GeometryScale]:
    found = [
        GeometryScale(held.metres_per_point, held.label or "a person's calibration") for held in request.calibrations
    ]
    hints = [decode_region(sheet, region) for region in sheet.regions] + [note_hint(sheet)]
    found += [
        GeometryScale(hint.metres_per_point, f"{hint.label}, not confirmed") for hint in hints if isinstance(hint, Hint)
    ]
    return _distinct(found) or [ASSUMED]


def _note_covers_page(sheet: Sheet) -> bool:
    return not sheet.regions and isinstance(note_hint(sheet), Hint)


def _scale_here(sheet: Sheet, place: Point, request: Request) -> float | None:
    reading = scale_at(sheet, place, request.calibrations)
    if reading.metres_per_point is not None:
        return round(reading.metres_per_point, 9)
    hint = hint_at(sheet, place)
    return round(hint.metres_per_point, 9) if isinstance(hint, Hint) else None


def _held_by(
    sheet: Sheet, faces: Sequence[Face], scale: GeometryScale, keys: set[float], request: Request
) -> list[Face]:
    own = _key(scale)
    here = [_scale_here(sheet, face.anchor, request) for face in faces]
    return [
        face for face, key in zip(faces, here, strict=True) if key == own or (key not in keys and own == _key(ASSUMED))
    ]


def _faces_by_scale(
    sheet: Sheet, barriers: Sequence[int], request: Request
) -> tuple[list[Face], list[room_reading.Seen], tuple[GeometryScale, ...], bool]:
    scales = geometry_scales(sheet, request)
    keys = {_key(scale) for scale in scales}
    passes = scales if _key(ASSUMED) in keys or _note_covers_page(sheet) else [*scales, ASSUMED]
    reading: sheet_reading.SheetReading | None = None
    held: list[tuple[GeometryScale, list[Face]]] = []
    seen: dict[Point, room_reading.Seen] = {}
    for scale in passes:
        levels = Levels(sheet, barriers, scale.metres_per_point)
        if reading is None and scale is passes[0]:
            reading = room_reading.reading(sheet, levels)
        if reading is None:
            faces = _closed_rooms(sheet, levels)
        else:
            faces, unclosed = room_reading.read_rooms(sheet, levels, reading)
            seen = {room.place: room for room in unclosed} | seen
        held.append((scale, _held_by(sheet, faces, scale, keys, request)))
    used = tuple(scale for scale, faces in held if scale in scales or faces)
    faces = [face for _, faces in held for face in faces]
    unmeasured = [
        room for room in seen.values() if not any(face.filled.contains(ShapelyPoint(room.place)) for face in faces)
    ]
    return faces, unmeasured, used, reading is not None


def _closed_rooms(sheet: Sheet, levels: Levels) -> list[Face]:
    found: list[Face] = []
    for level in levels:
        here = _rooms_among(sheet, level.drawn, level.weight, levels.metres)
        if found:
            here = [room for room in here if room.stamps and not _covered(room, found)]
        found += here
        if found and not _stamps_outside(sheet, found):
            break
    return found


def _stamps_outside(sheet: Sheet, found: Sequence[Face]) -> bool:
    centres, _ = stamp_centres(sheet)
    if not len(centres):
        return False
    inside = np.zeros(len(centres), dtype=bool)
    for room in found:
        inside |= shapely.contains_xy(room.filled, centres[:, 0], centres[:, 1])
    return not inside.all()


def _covered(room: Face, found: Sequence[Face]) -> bool:
    return any(
        other.filled.contains(room.filled.representative_point()) or room.filled.contains(ShapelyPoint(other.anchor))
        for other in found
    )


def _candidate(sheet: Sheet, face: Polygon, weight: float, metres: float) -> Face | None:
    filled = Polygon(face.exterior)
    if not room_sized(filled, metres, sheet.width_pt * sheet.height_pt):
        return None
    anchor, clear = label_point(face)
    stamps = stamps_inside(sheet, filled, anchor)
    if stamps:
        return Face(face, filled, weight, anchor, stamps)
    if 2 * clear * metres < MIN_CLEAR_WIDTH_M or hatched(sheet, face):
        return None
    return Face(face, filled, weight, anchor, ())


def _rooms_among(sheet: Sheet, faces: Sequence[Polygon], weight: float, metres: float) -> list[Face]:
    skipped = sheet_furniture(sheet, faces)
    found: list[Face] = []
    for index in sorted(set(range(len(faces))) - skipped, key=lambda index: -faces[index].area):
        place = faces[index].representative_point()
        if any(room.filled.contains(place) for room in found):
            continue
        candidate = _candidate(sheet, faces[index], weight, metres)
        if candidate is not None:
            found.append(candidate)
    return found


def _several(face: Face) -> tuple[str, ...]:
    if len(face.stamps) < 2:
        return ()
    return (
        f"{len(face.stamps)} room stamps lie inside this outline: a wall between them may be missing from the "
        "linework, so it may hold more than one room.",
    )


def _found(sheet: Sheet, face: Face, request: Request) -> FoundRoom:
    simple = sheet_room.outline_points(face.filled)
    outline = Outline(face.filled, sheet_lines.drawn_weight(face.weight), len(face.polygon.interiors))
    stamp = face.stamps[0] if face.stamps else None
    answer = sheet_room.measured_outline(sheet, outline, simple, request, stamp, _several(face))
    return FoundRoom(
        tuple(sheet.share(place) for place in simple[0]),
        sheet.share(face.anchor),
        stamp,
        len(face.stamps),
        answer,
        face.label,
        face.name,
        face.use,
    )


NOT_CLOSED = "its walls do not close around it in the linework"
NOT_CLOSED_REMEDY = "click inside it with 'room', or measure its corners with 'area'"


def _unmeasured(sheet: Sheet, seen: room_reading.Seen, request: Request) -> FoundRoom:
    answer = NoNumber(NOT_CLOSED, NOT_CLOSED_REMEDY, request.page, cause="no_room")
    return FoundRoom((), sheet.share(seen.place), None, 0, answer, seen.label, seen.name)


def detect_rooms(sheet: Sheet, request: Request) -> RoomsFound | NoNumber:
    if sheet.scan:
        return NoNumber(
            "the page is a scan: it has no linework to find rooms in", "read it with look", request.page, cause="scan"
        )
    barriers = sheet_lines.barriers(sheet, range(len(sheet.segments)))
    if len(barriers) > MAX_SEGMENTS_ON_PAGE:
        return NoNumber(
            f"the page holds {len(barriers)} lines, more than {MAX_SEGMENTS_ON_PAGE} are searched for rooms",
            "click inside one room with 'room' instead",
            request.page,
            cause="too_dense",
        )
    faces, unmeasured, scales, read = _faces_by_scale(sheet, barriers, request)
    found = [_found(sheet, face, request) for face in faces[:MAX_ROOMS]]
    found += [_unmeasured(sheet, seen, request) for seen in unmeasured[: max(0, MAX_ROOMS - len(found))]]
    found.sort(key=lambda room: (round(room.label_at[1] * sheet.height_pt / 20), room.label_at[0]))
    capped = len(faces) + len(unmeasured) > MAX_ROOMS
    return RoomsFound(request.page, tuple(found), scales, capped=capped, read=read)


def geometry_line(found: RoomsFound) -> str:
    scales = "; ".join(f"1:{display_ratio(scale.metres_per_point):.4g} ({scale.basis})" for scale in found.geometry)
    return (
        f"Outlines from the walls' linework, door openings up to {MAX_OPENING_M:g} m closed "
        f"(up to {MAX_UNGLAZED_OPENING_M:g} m around a named room), at {scales}."
    )


MAX_ROOMS_LISTED = 40
MAX_OUTLINE_POINTS_LISTED = 16


def _square_metres(value: float) -> str:
    return f"{value:.3f} m²"


def _named(room: FoundRoom) -> str:
    if room.name:
        label = f" (labelled {inert(room.label)})" if room.label and room.label != room.name else ""
        return f"{inert(room.name)}{label}"
    if room.stamp and room.stamp.lines:
        return " / ".join(inert(line) for line in room.stamp.lines)
    if room.use:
        return f"unlabelled, looks like: {sheet_reading.USES[room.use]}"
    return "no stamp"


def _printed(room: FoundRoom) -> str:
    if room.stamp is None or room.stamp.area_text is None:
        return ""
    answer = room.answer
    agrees = answer.printed.agrees if isinstance(answer, Measurement) and answer.printed is not None else None
    said = {True: "agrees", False: "DISAGREES", None: "not compared"}[agrees]
    return f"; its stamp prints {inert(room.stamp.area_text)} ({said})"


def _outline(room: FoundRoom) -> str:
    if len(room.points) > MAX_OUTLINE_POINTS_LISTED:
        return f" Outline: {len(room.points)} corners; 'room' at the point inside returns them."
    return " Outline: " + " -> ".join(f"[{x:.5f}, {y:.5f}]" for x, y in room.points) + "."


def _room_line(number: int, room: FoundRoom) -> str:
    answer = room.answer
    where = f" Point inside: [{room.label_at[0]:.5f}, {room.label_at[1]:.5f}].{_outline(room) if room.points else ''}"
    if not room.outlined:
        return f"  {number}. {_named(room)}: seen on the sheet, area not measured ({answer.reason}).{where}"
    if isinstance(answer, NoNumber):
        return f"  {number}. {_named(room)}: no number ({answer.reason}){_printed(room)}.{where}"
    low, high = answer.interval
    said = (
        f"{_square_metres(answer.value)} (interval {_square_metres(low)} to {_square_metres(high)}), "
        f"{answer.provenance} at 1:{answer.scale.ratio:.4g}"
    )
    return f"  {number}. {_named(room)}: {said}{_printed(room)}.{where}"


def _total_lines(found: RoomsFound) -> list[str]:
    rooms = [room for room in found.rooms if room.outlined]
    measured = [room.answer for room in rooms if isinstance(room.answer, Measurement)]
    lines = []
    if not measured:
        lines.append(f"No area is stated: {CONFIRM_THE_SCALE}.")
    else:
        total = sum(answer.value for answer in measured)
        low, high = sum(answer.interval[0] for answer in measured), sum(answer.interval[1] for answer in measured)
        estimated = any(answer.provenance == "vector_estimated" for answer in measured)
        lines.append(
            f"Total of the {len(measured)} measured room(s): {_square_metres(total)} (interval {_square_metres(low)} "
            f"to {_square_metres(high)})"
            + (", at an ESTIMATED scale: state it with that caveat." if estimated else ".")
        )
    left = len(rooms) - len(measured)
    if measured and left:
        lines.append(f"{left} room(s) without a number are not in the total.")
    unmeasured = len(found.rooms) - len(rooms)
    if unmeasured:
        lines.append(
            f"{unmeasured} room(s) seen on the sheet have no outline in the linework and are not in the total; "
            f"remedy: {NOT_CLOSED_REMEDY}."
        )
    return lines


def render_rooms(found: RoomsFound | NoNumber) -> str:
    if isinstance(found, NoNumber):
        return render(found)
    head = f"rooms_detected: {len(found.rooms)} room(s) on page {found.page}, {len(found.measured)} with an area."
    lines = [head, geometry_line(found), _reading_line(found)]
    if not found.rooms:
        return "\n".join([*lines, f"No closed room was found. Remedy: {sheet_room.NO_ROOM_REMEDY}."])
    shown = found.rooms[:MAX_ROOMS_LISTED]
    capped = f" (the first {len(shown)} of {len(found.rooms)})" if len(shown) < len(found.rooms) else ""
    lines.append(f"Rooms, top to bottom{capped}:")
    lines.extend(_room_line(number, room) for number, room in enumerate(shown, start=1))
    lines.extend(_total_lines(found))
    if found.capped:
        lines.append(f"The page holds more than {MAX_ROOMS} rooms; only the first {MAX_ROOMS} were measured.")
    lines.append(
        "Each outline runs on the faces of its walls as drawn; no rule for what counts as floor area is applied. "
        "Wall fills, hatches, door swings, cubicles, the sheet frame and the title block are left out."
    )
    return "\n".join(lines)


def _reading_line(found: RoomsFound) -> str:
    if found.read:
        return (
            "Which texts label rooms, and what a legend on the sheet says they mean, was read from the whole page by "
            "the decision model: every name is printed on the sheet, every area comes from the linework."
        )
    return "The page was not read by the decision model: rooms are the closed outlines of the linework."
