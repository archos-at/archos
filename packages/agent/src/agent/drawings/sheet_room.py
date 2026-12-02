from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace

import shapely
from shapely.geometry import LineString
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry import Polygon

from agent.drawings import sheet_probe
from agent.drawings.sheet_answers import VERDICT_FLOOR_M
from agent.drawings.sheet_answers import Answer
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_answers import PrintedOnSpan
from agent.drawings.sheet_answers import decide
from agent.drawings.sheet_answers import provenance_of
from agent.drawings.sheet_figures import room_stamps
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_measure import off_page
from agent.drawings.sheet_measure import one_scale
from agent.drawings.sheet_measure import unscaled
from agent.drawings.sheet_scale import scale_at
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

MAX_OPENING_M = 1.2
MAX_ROOM_SHARE_OF_PAGE = 0.2
MIN_ROOM_M2 = 0.5
MAX_ROOM_POINTS = 60
WINDOW_HALF_M = (10.0, 25.0, 60.0)
MAX_WEIGHTS_TRIED = 4
MAX_SEGMENTS_IN_WINDOW = 40_000
_REACH_PT = 0.5
_IN_LINE_DEGREES = 3.0
_IN_LINE_OFFSET_PT = 0.5
_SIMPLIFY_PT = (0.05, 0.25, 0.5, 1.0, 2.0, 4.0)
_FILLED = math.inf
_AREA = re.compile(r"(\d{1,5})[.,](\d{1,3})\s?(?:m²|m2|qm)", re.IGNORECASE)

NO_ROOM_REMEDY = (
    "click inside a room whose walls are drawn closed, or measure its corners with 'area' (an opening wider than "
    f"{MAX_OPENING_M:g} m is not closed)"
)


@dataclass(frozen=True)
class Outline:
    polygon: Polygon
    weight_pt: float
    islands: int


def _weight(sheet: Sheet, index: int) -> float:
    return _FILLED if sheet.segments.flags[index] & 2 else round(float(sheet.segments.widths[index]), 2)


def _barriers(sheet: Sheet, near: Sequence[int]) -> list[int]:
    table = sheet.segments
    return [
        index for index in near if not table.flags[index] & 1 and math.dist(*_ends(sheet, index)) > sheet_probe.MERGE_PT
    ]


def _ends(sheet: Sheet, index: int) -> tuple[Point, Point]:
    x0, y0, x1, y1 = sheet.segments.ends(index)
    return (x0, y0), (x1, y1)


def _reached(start: Point, end: Point) -> LineString:
    length = math.dist(start, end)
    ux, uy = (end[0] - start[0]) / length, (end[1] - start[1]) / length
    return LineString(
        [(start[0] - ux * _REACH_PT, start[1] - uy * _REACH_PT), (end[0] + ux * _REACH_PT, end[1] + uy * _REACH_PT)]
    )


def _outward(sheet: Sheet, index: int) -> list[tuple[Point, Point]]:
    start, end = _ends(sheet, index)
    length = math.dist(start, end)
    unit = ((end[0] - start[0]) / length, (end[1] - start[1]) / length)
    return [(end, unit), (start, (-unit[0], -unit[1]))]


def _bucket(place: Point, size: float) -> tuple[int, int]:
    return int(place[0] // size), int(place[1] // size)


def _gap_facing(place: Point, unit: Point, there: Point, facing: Point, gap_pt: float) -> float | None:
    gap = math.dist(place, there)
    along = math.cos(math.radians(_IN_LINE_DEGREES))
    if not sheet_probe.MERGE_PT < gap <= gap_pt or unit[0] * facing[0] + unit[1] * facing[1] > -along:
        return None
    ahead = ((there[0] - place[0]) * unit[0] + (there[1] - place[1]) * unit[1]) / gap
    aside = abs((there[0] - place[0]) * unit[1] - (there[1] - place[1]) * unit[0])
    return gap if ahead >= along and aside <= _IN_LINE_OFFSET_PT else None


def _facing_end(
    ends: Sequence[tuple[Point, Point]], buckets: dict[tuple[int, int], list[int]], number: int, gap_pt: float
) -> int | None:
    place, unit = ends[number]
    column, row = _bucket(place, gap_pt)
    nearby = (other for dx in (-1, 0, 1) for dy in (-1, 0, 1) for other in buckets.get((column + dx, row + dy), ()))
    gaps = ((_gap_facing(place, unit, *ends[other], gap_pt), other) for other in nearby)
    found = [(gap, other) for gap, other in gaps if gap is not None]
    return min(found)[1] if found else None


def _openings(sheet: Sheet, barriers: Sequence[int], gap_pt: float) -> list[LineString]:
    ends = [end for index in barriers for end in _outward(sheet, index)]
    buckets: dict[tuple[int, int], list[int]] = {}
    for number, (place, _) in enumerate(ends):
        buckets.setdefault(_bucket(place, gap_pt), []).append(number)
    pairs = ((number, _facing_end(ends, buckets, number, gap_pt)) for number in range(len(ends)))
    bridges = {(min(first, second), max(first, second)) for first, second in pairs if second is not None}
    return [LineString([ends[first][0], ends[second][0]]) for first, second in sorted(bridges)]


def _face(sheet: Sheet, barriers: Sequence[int], point: Point, gap_pt: float) -> Polygon | None:
    lines = [_reached(*_ends(sheet, index)) for index in barriers]
    noded = shapely.unary_union([*lines, *_openings(sheet, barriers, gap_pt)])
    here = ShapelyPoint(point)
    return next(
        (face for face in shapely.get_parts(shapely.polygonize(shapely.get_parts(noded))) if face.contains(here)), None
    )


_REACHES_OUT = "reaches_out"


def _reaches(face: Polygon, window: tuple[float, float, float, float], margin: float) -> bool:
    x0, y0, x1, y1 = face.bounds
    return x0 <= window[0] + margin or y0 <= window[1] + margin or x1 >= window[2] - margin or y1 >= window[3] - margin


def _by_weight(
    sheet: Sheet, barriers: Sequence[int], point: Point, window: tuple[float, float, float, float], gap_pt: float
) -> tuple[Polygon, float, int] | str | None:
    page_area = sheet.width_pt * sheet.height_pt
    metres = MAX_OPENING_M / gap_pt
    weights = sorted({_weight(sheet, index) for index in barriers}, reverse=True)[:MAX_WEIGHTS_TRIED]
    for weight in weights:
        face = _face(sheet, [index for index in barriers if _weight(sheet, index) >= weight], point, gap_pt)
        if face is None:
            continue
        if _reaches(face, window, gap_pt):
            return _REACHES_OUT
        filled = Polygon(face.exterior)
        if MIN_ROOM_M2 <= filled.area * metres**2 and filled.area <= MAX_ROOM_SHARE_OF_PAGE * page_area:
            return filled, (weight if weight != _FILLED else 0.0), len(face.interiors)
    return None


def outline_at(sheet: Sheet, point: Point, metres_per_point: float) -> Outline | None:
    gap_pt = MAX_OPENING_M / metres_per_point
    for half_m in WINDOW_HALF_M:
        half = half_m / metres_per_point
        window = (point[0] - half, point[1] - half, point[0] + half, point[1] + half)
        near = sheet_probe.index_of(sheet).near_box(*window)
        if len(near) > MAX_SEGMENTS_IN_WINDOW:
            return None
        found = _by_weight(sheet, _barriers(sheet, sorted(near)), point, window, gap_pt)
        if found != _REACHES_OUT:
            return None if found is None else Outline(*found)
    return None


def _points(polygon: Polygon) -> tuple[list[Point], float]:
    for tolerance in _SIMPLIFY_PT:
        simple = polygon.simplify(tolerance, preserve_topology=True)
        ring = list(simple.exterior.coords)[:-1]
        if len(ring) <= MAX_ROOM_POINTS and Polygon(ring).is_valid:
            return [(float(x), float(y)) for x, y in ring], tolerance
    ring = list(polygon.minimum_rotated_rectangle.exterior.coords)[:-1]
    return [(float(x), float(y)) for x, y in ring], float("inf")


@dataclass(frozen=True)
class Stamp:
    lines: tuple[str, ...]
    area_text: str | None
    area_m2: float | None
    resolution: float
    place: Point


def stamp_in(sheet: Sheet, polygon: Polygon, point: Point) -> Stamp | None:
    found: list[tuple[float, Stamp]] = []
    for block in room_stamps(sheet.figures):
        figures = [sheet.figures[index] for index in block]
        if not any(polygon.contains(ShapelyPoint(figure.centre)) for figure in figures):
            continue
        area = next((figure for figure in figures if _AREA.search(figure.text)), None)
        parsed = _AREA.search(area.text) if area is not None else None
        lines = tuple(inert(figure.text) for figure in figures if figure is not area)
        stamp = Stamp(
            lines,
            inert(area.text) if area is not None else None,
            float(f"{parsed.group(1)}.{parsed.group(2)}") if parsed else None,
            10.0 ** -len(parsed.group(2)) if parsed else 0.0,
            figures[0].centre,
        )
        found.append((math.dist(figures[0].centre, point), stamp))
    return min(found, key=lambda pair: pair[0])[1] if found else None


def _printed_area(sheet: Sheet, stamp: Stamp | None, value: float, tolerance: float) -> PrintedOnSpan | None:
    if stamp is None or stamp.area_text is None:
        return None
    agrees = None if stamp.area_m2 is None else abs(stamp.area_m2 - value) <= max(tolerance, stamp.resolution / 2)
    return PrintedOnSpan(stamp.area_text, stamp.area_m2, sheet.share(stamp.place), agrees)


def _no_room(request: Request, why: str = "") -> NoNumber:
    return NoNumber(f"no closed room was found around the point{why}", NO_ROOM_REMEDY, request.page, cause="no_room")


def room(sheet: Sheet, share: Sequence[float], request: Request) -> Answer:
    if len(share) != 2 or not (0 <= share[0] <= 1 and 0 <= share[1] <= 1):
        return off_page(request)
    if sheet.scan:
        return NoNumber(
            "the page is a scan: it has no linework to find a room in", "read it with look", request.page, cause="scan"
        )
    point = sheet.point(share)
    scale = scale_at(sheet, point, request.calibrations)
    if scale.metres_per_point is None:
        return unscaled(sheet, [point], scale, request, span=False)
    outline = outline_at(sheet, point, scale.metres_per_point)
    if outline is None:
        return _no_room(request)
    points, simplified = _points(outline.polygon)
    scale = one_scale(sheet, points, request, closed=True)
    if isinstance(scale, NoNumber):
        return scale
    if scale.metres_per_point is None:
        return unscaled(sheet, points, scale, request, span=False)
    metres = scale.metres_per_point
    drawn = Polygon(points)
    value = drawn.area * metres * metres
    perimeter = drawn.length * metres
    edge = (max(outline.weight_pt, sheet_probe.MERGE_PT) + min(simplified, 4.0)) * metres
    tolerance = min(max(2 * scale.relative_error * value, perimeter * edge), value)
    stamp = stamp_in(sheet, drawn, point)
    notes = [
        "The room's outline as drawn, on the faces of its walls: an opening up to "
        f"{MAX_OPENING_M:g} m wide is closed along the wall's line. No rule for what counts as floor area is applied."
    ]
    if outline.islands:
        notes.append(f"{outline.islands} closed outline(s) inside (columns, shafts or furniture) are counted in.")
    answer = Measurement(
        "area",
        value,
        "m2",
        (value - tolerance, value + tolerance),
        provenance_of(scale),
        request.page,
        tuple(sheet.share(place) for place in points),
        scale,
        printed=_printed_area(sheet, stamp, value, tolerance),
        notes=tuple(notes),
        perimeter=perimeter,
        room=stamp.lines if stamp is not None else (),
    )
    floor = VERDICT_FLOOR_M * perimeter
    outcome = decide(
        answer, request.threshold_min, request.threshold_max, crop_attached=request.crop_attached, floor=floor
    )
    return replace(answer, outcome=outcome)
