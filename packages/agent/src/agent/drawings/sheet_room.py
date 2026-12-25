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
from agent.drawings.sheet_answers import Judgement
from agent.drawings.sheet_answers import Measurement
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_answers import PrintedOnSpan
from agent.drawings.sheet_answers import decide
from agent.drawings.sheet_answers import provenance_of
from agent.drawings.sheet_figures import room_stamps
from agent.drawings.sheet_gaps import openings
from agent.drawings.sheet_lines import barriers
from agent.drawings.sheet_lines import drawn_weight
from agent.drawings.sheet_lines import weight_of
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_measure import off_page
from agent.drawings.sheet_measure import one_scale
from agent.drawings.sheet_measure import unscaled
from agent.drawings.sheet_scale import scale_at
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.wall_types import MAX_OPENING
from agent.drawings.walled_room import WalledRoom
from agent.drawings.walled_room import walled_room

MAX_OPENING_M = 1.2
MAX_ROOM_SHARE_OF_PAGE = 0.2
MIN_ROOM_M2 = 0.5
MAX_ROOM_POINTS = 60
WINDOW_HALF_M = (10.0, 25.0, 60.0)
MAX_WEIGHTS_TRIED = 4
MAX_SEGMENTS_IN_WINDOW = 40_000
_REACH_PT = 0.5
_SIMPLIFY_PT = (0.05, 0.25, 0.5, 1.0, 2.0, 4.0)
AREA_TEXT = re.compile(
    r"(?<!\d)(?<!\d[.,'’])(\d{1,3}(?:[.'’ \u00a0\u202f]\d{3})+|\d{1,5})[.,](\d{1,3})\s?(?:m²|m2|qm)", re.IGNORECASE
)

NO_ROOM_REMEDY = (
    "click inside a room whose walls are drawn closed, or measure its corners with 'area' (an opening wider than "
    f"{MAX_OPENING_M:g} m is not closed)"
)


@dataclass(frozen=True)
class Outline:
    polygon: Polygon
    weight_pt: float
    islands: int
    walls: WalledRoom | None = None  # when read from the walls: its area is the cells', not the polygon's


def _ends(sheet: Sheet, index: int) -> tuple[Point, Point]:
    x0, y0, x1, y1 = sheet.segments.ends(index)
    return (x0, y0), (x1, y1)


def _reached(start: Point, end: Point) -> LineString:
    length = math.dist(start, end)
    ux, uy = (end[0] - start[0]) / length, (end[1] - start[1]) / length
    return LineString(
        [(start[0] - ux * _REACH_PT, start[1] - uy * _REACH_PT), (end[0] + ux * _REACH_PT, end[1] + uy * _REACH_PT)]
    )


def faces(sheet: Sheet, barriers: Sequence[int], gap_pt: float) -> list[Polygon]:
    lines = [_reached(*_ends(sheet, index)) for index in barriers]
    if not lines:
        return []
    noded = shapely.unary_union([*lines, *openings(sheet, barriers, gap_pt)])
    return list(shapely.get_parts(shapely.polygonize(shapely.get_parts(noded))))


def _face(sheet: Sheet, barriers: Sequence[int], point: Point, gap_pt: float) -> Polygon | None:
    here = ShapelyPoint(point)
    return next((face for face in faces(sheet, barriers, gap_pt) if face.contains(here)), None)


_REACHES_OUT = "reaches_out"


def _reaches(face: Polygon, window: tuple[float, float, float, float], margin: float) -> bool:
    x0, y0, x1, y1 = face.bounds
    return x0 <= window[0] + margin or y0 <= window[1] + margin or x1 >= window[2] - margin or y1 >= window[3] - margin


def _by_weight(
    sheet: Sheet, barriers: Sequence[int], point: Point, window: tuple[float, float, float, float], gap_pt: float
) -> tuple[Polygon, float, int] | str | None:
    page_area = sheet.width_pt * sheet.height_pt
    metres = MAX_OPENING_M / gap_pt
    weights = sorted({weight_of(sheet, index) for index in barriers}, reverse=True)[:MAX_WEIGHTS_TRIED]
    for weight in weights:
        face = _face(sheet, [index for index in barriers if weight_of(sheet, index) >= weight], point, gap_pt)
        if face is None:
            continue
        if _reaches(face, window, gap_pt):
            return _REACHES_OUT
        filled = Polygon(face.exterior)
        if MIN_ROOM_M2 <= filled.area * metres**2 and filled.area <= MAX_ROOM_SHARE_OF_PAGE * page_area:
            return filled, drawn_weight(weight), len(face.interiors)
    return None


def outline_at(sheet: Sheet, point: Point, metres_per_point: float) -> Outline | None:
    gap_pt = MAX_OPENING_M / metres_per_point
    for half_m in WINDOW_HALF_M:
        half = half_m / metres_per_point
        window = (point[0] - half, point[1] - half, point[0] + half, point[1] + half)
        near = sheet_probe.index_of(sheet).near_box(*window)
        if len(near) > MAX_SEGMENTS_IN_WINDOW:
            return None
        found = _by_weight(sheet, barriers(sheet, sorted(near)), point, window, gap_pt)
        if found != _REACHES_OUT:
            return None if found is None else Outline(*found)
    return None


def walled_outline(sheet: Sheet, point: Point, metres_per_point: float) -> Outline | None:
    found = walled_room(sheet, point, metres_per_point)
    if found is None:
        return None
    area_m2 = found.area_pt2 * metres_per_point**2
    if area_m2 < MIN_ROOM_M2 or found.polygon.area > MAX_ROOM_SHARE_OF_PAGE * sheet.width_pt * sheet.height_pt:
        return None
    return Outline(found.polygon, 0.0, found.islands, walls=found)


def outline_points(polygon: Polygon) -> tuple[list[Point], float]:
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


def page_stamps(sheet: Sheet) -> list[tuple[Stamp, tuple[Point, ...]]]:
    kept = sheet.memo.get("room_stamps")
    if kept is None:
        kept = sheet.memo["room_stamps"] = [_stamp(sheet, block) for block in room_stamps(sheet.figures)]
    return kept


def _stamp(sheet: Sheet, block: Sequence[int]) -> tuple[Stamp, tuple[Point, ...]]:
    figures = [sheet.figures[index] for index in block]
    area = next((figure for figure in figures if AREA_TEXT.search(figure.text)), None)
    value, resolution = _printed_value(area.text) if area is not None else (None, 0.0)
    stamp = Stamp(
        tuple(inert(figure.text) for figure in figures if figure is not area),
        inert(area.text) if area is not None else None,
        value,
        resolution,
        figures[0].centre,
    )
    return stamp, tuple(figure.centre for figure in figures)


def _printed_value(text: str) -> tuple[float | None, float]:
    """The area a stamp prints and its last digit's worth; no value where the digits can be read two ways."""
    found = AREA_TEXT.search(text)
    if found is None:
        return None, 0.0
    whole, decimals = found.group(1), found.group(2)
    # "1 105,23" and "Büro 1 105,23" may be room 1 or a thousand, and "1.250" a thousand or three decimals
    before = text[: found.start()].rstrip()[-1:]
    spaced = " " in whole and (not before or before.isalnum())
    dotted = len(whole) == 1 and len(decimals) == 3 and found.group(0)[1] == "."
    if spaced or dotted:
        return None, 0.0
    digits = "".join(filter(str.isdigit, whole))
    return float(f"{digits}.{decimals}"), 10.0 ** -len(decimals)


def stamps_in(sheet: Sheet, polygon: Polygon, point: Point) -> list[Stamp]:
    found = [
        stamp
        for stamp, centres in page_stamps(sheet)
        if any(polygon.contains(ShapelyPoint(centre)) for centre in centres)
    ]
    return sorted(found, key=lambda stamp: math.dist(stamp.place, point))


def stamp_in(sheet: Sheet, polygon: Polygon, point: Point) -> Stamp | None:
    found = stamps_in(sheet, polygon, point)
    return found[0] if found else None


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
        return unscaled(sheet, [point], scale, request)
    outline = walled_outline(sheet, point, scale.metres_per_point) or outline_at(sheet, point, scale.metres_per_point)
    if outline is None:
        return _no_room(request)
    points, simplified = outline_points(outline.polygon)
    return measured_outline(sheet, outline, (points, simplified), request, stamp_in(sheet, Polygon(points), point))


def measured_outline(
    sheet: Sheet,
    outline: Outline,
    simple: tuple[Sequence[Point], float],
    request: Request,
    stamp: Stamp | None,
    notes: Sequence[str] = (),
) -> Answer:
    points, simplified = simple
    scale = one_scale(sheet, points, request, closed=True)
    if isinstance(scale, NoNumber):
        return scale
    if scale.metres_per_point is None:
        return unscaled(sheet, points, scale, request)
    metres = scale.metres_per_point
    drawn = Polygon(points)
    value = (drawn.area - _piers_pt2(outline) if outline.walls is None else outline.walls.area_pt2) * metres * metres
    perimeter = drawn.length * metres
    edge = (max(outline.weight_pt, sheet_probe.MERGE_PT) + min(simplified, 4.0)) * metres
    tolerance = min(max(2 * scale.relative_error * value, perimeter * edge), value)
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
        notes=(*_outline_notes(outline), *notes),
        perimeter=perimeter,
        room=stamp.lines if stamp is not None else (),
        judgements=_judgements(outline, metres, value),
    )
    floor = VERDICT_FLOOR_M * perimeter
    outcome = decide(
        answer, request.threshold_min, request.threshold_max, crop_attached=request.crop_attached, floor=floor
    )
    return replace(answer, outcome=outcome)


def _outline_notes(outline: Outline) -> list[str]:
    if outline.walls is not None:
        return [
            "The room's outline on the faces of its walls, each wall read as two parallel lines: a door or window up "
            f"to {MAX_OPENING:g} m wide is closed along the wall's line. No rule for what counts as floor area is "
            "applied."
        ]
    notes = [
        "The room's outline as drawn, on the faces of its walls: an opening up to "
        f"{MAX_OPENING_M:g} m wide is closed along the wall's line. No rule for what counts as floor area is applied."
    ]
    if outline.islands and not outline.polygon.interiors:
        notes.append(f"{outline.islands} closed outline(s) inside (columns, shafts or furniture) are counted in.")
    return notes


def _piers_pt2(outline: Outline) -> float:
    return sum(Polygon(ring).area for ring in outline.polygon.interiors)


def _judgements(outline: Outline, metres: float, area: float) -> tuple[Judgement, ...]:
    """The calls the reading made that the drawing does not settle, each with the area had it gone the other way."""
    walls = outline.walls
    if walls is None:
        piers = len(outline.polygon.interiors)
        return (Judgement("piers", piers, area + _piers_pt2(outline) * metres * metres),) if piers else ()
    out = []
    if walls.annexes:
        out.append(Judgement("annexes", walls.annexes, walls.main_pt2 * metres * metres))
    if walls.islands:
        out.append(Judgement("piers", walls.islands, area + walls.piers_pt2 * metres * metres))
    if walls.wide_m:
        out.append(Judgement("wide_openings", len(walls.wide_m), None, walls.wide_m[0]))
    return tuple(out)
