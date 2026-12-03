from __future__ import annotations

import math
from collections import Counter
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import LineString
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon
from shapely.ops import polylabel
from shapely.strtree import STRtree

from agent.drawings import sheet_probe
from agent.drawings import sheet_reading
from agent.drawings import sheet_room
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
    label: str | None = None
    name: str | None = None
    use: sheet_reading.Use | None = None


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
) -> tuple[list[Face], list[Seen], tuple[GeometryScale, ...], bool]:
    scales = geometry_scales(sheet, request)
    keys = {_key(scale) for scale in scales}
    passes = scales if _key(ASSUMED) in keys or _note_covers_page(sheet) else [*scales, ASSUMED]
    reading: sheet_reading.SheetReading | None = None
    held: list[tuple[GeometryScale, list[Face]]] = []
    seen: dict[Point, Seen] = {}
    for scale in passes:
        levels = _Levels(sheet, barriers, scale.metres_per_point)
        if reading is None and scale is passes[0]:
            reading = _reading(sheet, levels)
        if reading is None:
            faces = _closed_rooms(sheet, levels)
        else:
            faces, unclosed = _read_rooms(sheet, levels, reading)
            seen = {room.place: room for room in unclosed} | seen
        held.append((scale, _held_by(sheet, faces, scale, keys, request)))
    used = tuple(scale for scale, faces in held if scale in scales or faces)
    faces = [face for _, faces in held for face in faces]
    unmeasured = [
        room for room in seen.values() if not any(face.filled.contains(ShapelyPoint(room.place)) for face in faces)
    ]
    return faces, unmeasured, used, reading is not None


@dataclass(frozen=True)
class Seen:
    place: Point
    label: str
    name: str


@dataclass(frozen=True)
class _Level:
    weight: float
    drawn: list[Polygon]
    faces: list[Polygon]


def _tried_weights(weights: set[float]) -> list[float]:
    ordered = sorted(weights, reverse=True)
    return sorted(set(ordered[: MAX_WEIGHTS_TRIED - 1] + ordered[-1:]), reverse=True)


class _Levels:
    def __init__(self, sheet: Sheet, barriers: Sequence[int], metres: float) -> None:
        self.sheet, self.barriers, self.metres = sheet, barriers, metres
        self.weight_of = {index: sheet_room.weight_of(sheet, index) for index in barriers}
        self.weights = _tried_weights(set(self.weight_of.values()))
        self.built: dict[float, _Level] = {}

    def at(self, weight: float) -> _Level:
        if weight not in self.built:
            kept = [index for index in self.barriers if self.weight_of[index] >= weight]
            drawn = sheet_room.faces(self.sheet, kept, MAX_OPENING_M / self.metres)
            skipped = sheet_furniture(self.sheet, drawn)
            page_area = self.sheet.width_pt * self.sheet.height_pt
            faces = [
                face
                for index, face in enumerate(drawn)
                if index not in skipped and _room_sized(Polygon(face.exterior), self.metres, page_area)
            ]
            self.built[weight] = _Level(weight, drawn, faces)
        return self.built[weight]

    def __iter__(self) -> Iterator[_Level]:
        return (self.at(weight) for weight in self.weights)

    @property
    def lightest(self) -> _Level | None:
        return self.at(self.weights[-1]) if self.weights else None


def _closed_rooms(sheet: Sheet, levels: _Levels) -> list[Face]:
    for level in levels:
        found = _rooms_among(sheet, level.drawn, level.weight, levels.metres)
        if found:
            return found
    return []


def _space_faces(sheet: Sheet, level: _Level, metres: float, places: Sequence[Point]) -> list[Polygon]:
    spaces = []
    for face in sorted(level.faces, key=lambda face: -face.area):
        filled = Polygon(face.exterior)
        if any(filled.contains(ShapelyPoint(place)) for place in places):
            continue
        if any(Polygon(other.exterior).contains(face.representative_point()) for other in spaces):
            continue
        _, clear = _anchor(face)
        if 2 * clear * metres < MIN_CLEAR_WIDTH_M or hatched(sheet, face):
            continue
        spaces.append(face)
        if len(spaces) == sheet_reading.MAX_SPACES:
            break
    return spaces


def _reading(sheet: Sheet, levels: _Levels) -> sheet_reading.SheetReading | None:
    if not sheet_reading.available():
        return None
    lightest = levels.lightest
    if lightest is None:
        return None
    light = [Polygon(face.exterior) for face in lightest.faces]
    tree = STRtree(light) if light else None

    def inside(place: Point) -> bool:
        return tree is not None and len(tree.query(ShapelyPoint(place), predicate="within")) > 0

    labels = sheet_reading.label_candidates(sheet, inside)
    places = [place for label in labels for place in label.places]
    spaces = [
        sheet_reading.SpaceCandidate(sheet_reading.tag_name(number), _anchor(face)[0])
        for number, face in enumerate(_space_faces(sheet, lightest, levels.metres, places))
    ]
    return sheet_reading.read(sheet, labels, spaces)


def _face_at(level: _Level, place: Point) -> Polygon | None:
    here = ShapelyPoint(place)
    return next((face for face in level.faces if Polygon(face.exterior).contains(here)), None)


def _outline_for(levels: _Levels, place: Point, others: np.ndarray) -> tuple[Polygon, float] | None:
    for level in levels:
        face = _face_at(level, place)
        if face is None:
            continue
        filled = Polygon(face.exterior)
        if int(shapely.contains_xy(filled, others[:, 0], others[:, 1]).sum()) == 1:
            return face, level.weight
    return None


def _read_rooms(sheet: Sheet, levels: _Levels, reading: sheet_reading.SheetReading) -> tuple[list[Face], list[Seen]]:
    named = [(label, place) for label in reading.labels if label.is_room for place in label.places]
    others = np.asarray([place for _, place in named], dtype=float).reshape(-1, 2)
    faces: list[Face] = []
    unclosed: list[Seen] = []
    for label, place in named:
        found = _outline_for(levels, place, others)
        if found is None:
            unclosed.append(Seen(place, label.text, label.name))
            continue
        face, weight = found
        filled = Polygon(face.exterior)
        anchor = _anchor(face)[0]
        faces.append(Face(face, filled, weight, anchor, _stamps_inside(sheet, filled, anchor), label.text, label.name))
    lightest = levels.lightest
    for space in reading.spaces:
        if space.is_room < sheet_reading.LIKELY or lightest is None:
            continue
        face = _face_at(lightest, space.anchor)
        if face is None or any(room.filled.contains(face.representative_point()) for room in faces):
            continue
        filled = Polygon(face.exterior)
        stamps = _stamps_inside(sheet, filled, space.anchor)
        faces.append(Face(face, filled, lightest.weight, space.anchor, stamps, use=space.use))
    return faces, unclosed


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
    near = sorted(
        index for index in sheet_probe.index_of(sheet).near_box(*face.bounds) if not sheet_room.faint(sheet, index)
    )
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
        face.label,
        face.name,
        face.use,
    )


NOT_CLOSED = "its walls do not close around it in the linework"
NOT_CLOSED_REMEDY = "click inside it with 'room', or measure its corners with 'area'"


def _unmeasured(sheet: Sheet, seen: Seen, request: Request) -> FoundRoom:
    answer = NoNumber(NOT_CLOSED, NOT_CLOSED_REMEDY, request.page, cause="no_room")
    return FoundRoom((), sheet.share(seen.place), None, 0, answer, seen.label, seen.name)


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
    faces, unmeasured, scales, read = _faces_by_scale(sheet, barriers, request)
    found = [_found(sheet, face, request) for face in faces[:MAX_ROOMS]]
    found += [_unmeasured(sheet, seen, request) for seen in unmeasured[: max(0, MAX_ROOMS - len(found))]]
    found.sort(key=lambda room: (round(room.label_at[1] * sheet.height_pt / 20), room.label_at[0]))
    capped = len(faces) + len(unmeasured) > MAX_ROOMS
    return RoomsFound(request.page, tuple(found), scales, capped=capped, read=read)


def geometry_line(found: RoomsFound) -> str:
    scales = "; ".join(f"1:{display_ratio(scale.metres_per_point):.4g} ({scale.basis})" for scale in found.geometry)
    return f"Outlines from the walls' linework, door openings up to {MAX_OPENING_M:g} m closed, at {scales}."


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
