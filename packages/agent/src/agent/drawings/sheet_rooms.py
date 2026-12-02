from __future__ import annotations

import math
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import LineString
from shapely.geometry import Polygon
from shapely.ops import polylabel
from shapely.strtree import STRtree

from agent.drawings import sheet_probe
from agent.drawings import sheet_room
from agent.drawings.room_reading import RoomReading
from agent.drawings.sheet_answers import CONFIRM_THE_SCALE
from agent.drawings.sheet_answers import Answer
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_answers import render
from agent.drawings.sheet_figures import scale_ratio
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_room import MAX_OPENING_M
from agent.drawings.sheet_room import MAX_ROOM_SHARE_OF_PAGE
from agent.drawings.sheet_room import MAX_WEIGHTS_TRIED
from agent.drawings.sheet_room import MIN_ROOM_M2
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
MIN_CLEAR_WIDTH_M = 0.6
MIN_HATCH_LINES = 6
ASSUMED_RATIO = 100
NOT_A_ROOM_BELOW = 0.5
_TOUCH_PT = 0.5
_ON_EDGE_PT = 1.0
_LABEL_PRECISION_PT = 1.0
_HATCH_DEGREES = 3.0
_CROSS_SHARE = 0.8


@dataclass(frozen=True)
class GeometryScale:
    metres_per_point: float
    basis: str


@dataclass(frozen=True)
class Face:
    polygon: Polygon
    filled: Polygon
    weight: float
    anchor: Point
    stamps: tuple[Stamp, ...]


@dataclass(frozen=True)
class FoundRoom:
    points: tuple[tuple[float, float], ...]
    label_at: tuple[float, float]
    stamp: Stamp | None
    stamps_inside: int
    answer: Answer
    reading: RoomReading | None = None


@dataclass(frozen=True)
class RoomsFound:
    page: int
    rooms: tuple[FoundRoom, ...]
    geometry: tuple[GeometryScale, ...]
    capped: bool = False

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
) -> tuple[list[Face], tuple[GeometryScale, ...]]:
    scales = geometry_scales(sheet, request)
    keys = {_key(scale) for scale in scales}
    passes = scales if _key(ASSUMED) in keys or _note_covers_page(sheet) else [*scales, ASSUMED]
    held = [
        (scale, _held_by(sheet, room_faces(sheet, barriers, scale.metres_per_point), scale, keys, request))
        for scale in passes
    ]
    used = tuple(scale for scale, faces in held if scale in scales or faces)
    return [face for _, faces in held for face in faces], used


def _stamp_centres(sheet: Sheet) -> tuple[np.ndarray, list[int]]:
    kept = sheet.memo.get("stamp_centres")
    if kept is None:
        places = [
            (centre, number) for number, (_, centres) in enumerate(sheet_room.page_stamps(sheet)) for centre in centres
        ]
        kept = sheet.memo["stamp_centres"] = (
            np.asarray([centre for centre, _ in places], dtype=float).reshape(-1, 2),
            [number for _, number in places],
        )
    return kept


def _stamps_inside(sheet: Sheet, polygon: Polygon, anchor: Point) -> tuple[Stamp, ...]:
    centres, owners = _stamp_centres(sheet)
    if not len(centres):
        return ()
    inside = shapely.contains_xy(polygon, centres[:, 0], centres[:, 1])
    stamps = [
        sheet_room.page_stamps(sheet)[number][0] for number in sorted({owners[i] for i in np.flatnonzero(inside)})
    ]
    return tuple(sorted(stamps, key=lambda stamp: math.dist(stamp.place, anchor)))


def _root(parent: list[int], node: int) -> int:
    while parent[node] != node:
        parent[node] = parent[parent[node]]
        node = parent[node]
    return node


def _clusters(pairs: np.ndarray, size: int) -> list[int]:
    parent = list(range(size))
    for first, second in zip(pairs[0], pairs[1], strict=True):
        parent[_root(parent, int(first))] = _root(parent, int(second))
    return [_root(parent, node) for node in range(size)]


def _holding(tree: STRtree, places: np.ndarray) -> set[int]:
    if not len(places):
        return set()
    return {int(index) for index in tree.query(shapely.points(places), predicate="within")[1]}


def sheet_furniture(sheet: Sheet, faces: Sequence[Polygon]) -> set[int]:
    limit = MAX_ROOM_SHARE_OF_PAGE * sheet.width_pt * sheet.height_pt
    frames = {index for index, face in enumerate(faces) if Polygon(face.exterior).area > limit}
    kept = [index for index in range(len(faces)) if index not in frames]
    if not kept:
        return frames
    shapes = [faces[index] for index in kept]
    tree = STRtree(shapes)
    cluster = _clusters(tree.query(shapes, predicate="dwithin", distance=_TOUCH_PT), len(kept))
    notes = np.asarray([figure.centre for figure in sheet.figures if scale_ratio(figure) is not None], dtype=float)
    seeds = _holding(tree, notes.reshape(-1, 2))
    rings = [LineString(faces[index].exterior.coords) for index in frames]
    if rings:
        seeds |= {int(n) for n in tree.query(rings, predicate="dwithin", distance=_TOUCH_PT)[1]}
    stamped = {cluster[number] for number in _holding(tree, _stamp_centres(sheet)[0])}
    outside = {cluster[number] for number in seeds} - stamped
    return frames | {kept[number] for number in range(len(kept)) if number in seeds or cluster[number] in outside}


def _angle(ends: tuple[float, float, float, float]) -> float:
    return math.degrees(math.atan2(ends[3] - ends[1], ends[2] - ends[0])) % 180


def _lines_at(sheet: Sheet, face: Polygon) -> tuple[np.ndarray, np.ndarray]:
    near = sorted(sheet_probe.index_of(sheet).near_box(*face.bounds))
    if not near:
        return np.empty((0, 4)), np.empty(0, dtype=bool)
    ends = np.asarray([sheet.segments.ends(index) for index in near], dtype=float)
    ends = ends[np.hypot(ends[:, 2] - ends[:, 0], ends[:, 3] - ends[:, 1]) > 2 * _ON_EDGE_PT]
    starts, stops = shapely.points(ends[:, :2]), shapely.points(ends[:, 2:])
    edge = face.boundary
    on_edge = (shapely.distance(edge, starts) <= _ON_EDGE_PT) & (shapely.distance(edge, stops) <= _ON_EDGE_PT)
    middle = shapely.contains_xy(face, (ends[:, 0] + ends[:, 2]) / 2, (ends[:, 1] + ends[:, 3]) / 2)
    beyond = ~shapely.intersects(face.buffer(_ON_EDGE_PT), starts) | ~shapely.intersects(
        face.buffer(_ON_EDGE_PT), stops
    )
    crossing = shapely.intersects(face.buffer(-_ON_EDGE_PT), shapely.linestrings(ends.reshape(-1, 2, 2))) & beyond
    spanning = on_edge & middle
    return ends[spanning | crossing], spanning[spanning | crossing]


def _direction(line: Sequence[float]) -> int:
    return round(_angle(tuple(line)) / _HATCH_DEGREES) % round(180 / _HATCH_DEGREES)


def _bounded_hatch(lines: np.ndarray, spanning: np.ndarray) -> bool:
    bins = Counter(_direction(line) for line in lines[spanning])
    if not bins:
        return False
    direction, count = bins.most_common(1)[0]
    passing = sum(1 for line in lines[~spanning] if _direction(line) == direction)
    return count >= MIN_HATCH_LINES and passing * 4 <= count


def _crossed(face: Polygon, lines: Sequence[tuple[float, float, float, float]]) -> bool:
    corners = list(face.minimum_rotated_rectangle.exterior.coords)
    diagonal = math.dist(corners[0], corners[2])
    long = [line for line in lines if math.dist(line[:2], line[2:]) >= _CROSS_SHARE * diagonal]
    return len({round(_angle(line) / 10) for line in long}) >= 2


def hatched(sheet: Sheet, face: Polygon) -> bool:
    lines, spanning = _lines_at(sheet, face)
    if spanning.sum() < 2:
        return False
    return _bounded_hatch(lines, spanning) or _crossed(face, [tuple(line) for line in lines[spanning]])


def _anchor(face: Polygon) -> tuple[Point, float]:
    label = polylabel(face, _LABEL_PRECISION_PT)
    return (float(label.x), float(label.y)), float(face.boundary.distance(label))


def _room_sized(filled: Polygon, metres: float, page_area: float) -> bool:
    return MIN_ROOM_M2 <= filled.area * metres**2 and filled.area <= MAX_ROOM_SHARE_OF_PAGE * page_area


def _candidate(sheet: Sheet, face: Polygon, weight: float, metres: float) -> Face | None:
    filled = Polygon(face.exterior)
    if not _room_sized(filled, metres, sheet.width_pt * sheet.height_pt):
        return None
    anchor, clear = _anchor(face)
    stamps = _stamps_inside(sheet, filled, anchor)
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


def room_faces(sheet: Sheet, barriers: Sequence[int], metres: float) -> list[Face]:
    gap_pt = MAX_OPENING_M / metres
    weights = {index: sheet_room.weight_of(sheet, index) for index in barriers}
    for weight in sorted(set(weights.values()), reverse=True)[:MAX_WEIGHTS_TRIED]:
        faces = sheet_room.faces(sheet, [index for index in barriers if weights[index] >= weight], gap_pt)
        found = _rooms_among(sheet, faces, weight, metres)
        if found:
            return found
    return []


def _several(face: Face) -> tuple[str, ...]:
    if len(face.stamps) < 2:
        return ()
    return (
        f"{len(face.stamps)} room stamps lie inside this outline: a wall between them may be missing from the "
        "linework, so it may hold more than one room.",
    )


def _found(sheet: Sheet, face: Face, request: Request) -> FoundRoom:
    simple = sheet_room.outline_points(face.filled)
    outline = Outline(face.filled, sheet_room.drawn_weight(face.weight), len(face.polygon.interiors))
    stamp = face.stamps[0] if face.stamps else None
    answer = sheet_room.measured_outline(sheet, outline, simple, request, stamp, _several(face))
    return FoundRoom(
        tuple(sheet.share(place) for place in simple[0]),
        sheet.share(face.anchor),
        stamp,
        len(face.stamps),
        answer,
    )


def detect_rooms(sheet: Sheet, request: Request) -> RoomsFound | NoNumber:
    if sheet.scan:
        return NoNumber(
            "the page is a scan: it has no linework to find rooms in", "read it with look", request.page, cause="scan"
        )
    barriers = sheet_room.barriers(sheet, range(len(sheet.segments)))
    if len(barriers) > MAX_SEGMENTS_ON_PAGE:
        return NoNumber(
            f"the page holds {len(barriers)} lines, more than {MAX_SEGMENTS_ON_PAGE} are searched for rooms",
            "click inside one room with 'room' instead",
            request.page,
            cause="too_dense",
        )
    faces, scales = _faces_by_scale(sheet, barriers, request)
    faces.sort(key=lambda face: (round(face.anchor[1] / 20), face.anchor[0]))
    rooms = tuple(_found(sheet, face, request) for face in faces[:MAX_ROOMS])
    return RoomsFound(request.page, rooms, scales, capped=len(faces) > MAX_ROOMS)


def geometry_line(found: RoomsFound) -> str:
    scales = "; ".join(f"1:{display_ratio(scale.metres_per_point):.4g} ({scale.basis})" for scale in found.geometry)
    return f"Outlines from the walls' linework, door openings up to {MAX_OPENING_M:g} m closed, at {scales}."


MAX_ROOMS_LISTED = 40
MAX_OUTLINE_POINTS_LISTED = 16


def _square_metres(value: float) -> str:
    return f"{value:.3f} m²"


def _named(room: FoundRoom) -> str:
    return " / ".join(inert(line) for line in room.stamp.lines) if room.stamp and room.stamp.lines else "no stamp"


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


def _is_room(room: FoundRoom) -> bool:
    return room.reading is None or room.reading.room >= NOT_A_ROOM_BELOW


def _read_as(room: FoundRoom) -> str:
    reading = room.reading
    if reading is None:
        return ""
    said = f" Looks like: {reading.use} (p {reading.sure:.2f})."
    if not _is_room(room):
        said += f" Probably not a room (p {reading.room:.2f})."
    if reading.several >= 0.5:
        said += f" May hold more than one room (p {reading.several:.2f})."
    return said


def _room_line(number: int, room: FoundRoom) -> str:
    answer = room.answer
    where = f"{_read_as(room)} Point inside: [{room.label_at[0]:.5f}, {room.label_at[1]:.5f}].{_outline(room)}"
    if isinstance(answer, NoNumber):
        return f"  {number}. {_named(room)}: no number ({answer.reason}){_printed(room)}.{where}"
    low, high = answer.interval
    said = (
        f"{_square_metres(answer.value)} (interval {_square_metres(low)} to {_square_metres(high)}), "
        f"{answer.provenance} at 1:{answer.scale.ratio:.4g}"
    )
    return f"  {number}. {_named(room)}: {said}{_printed(room)}.{where}"


def _total_lines(found: RoomsFound) -> list[str]:
    rooms = [room for room in found.rooms if _is_room(room)]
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
    not_rooms = len(found.rooms) - len(rooms)
    if not_rooms:
        lines.append(f"{not_rooms} outline(s) the reading calls probably not a room are not in the total.")
    return lines


def render_rooms(found: RoomsFound | NoNumber) -> str:
    if isinstance(found, NoNumber):
        return render(found)
    head = f"rooms_detected: {len(found.rooms)} room(s) on page {found.page}, {len(found.measured)} with an area."
    lines = [head, geometry_line(found)]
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
        "A hatched stair or shaft without a stamp, the sheet frame and the title block are left out."
    )
    return "\n".join(lines)
