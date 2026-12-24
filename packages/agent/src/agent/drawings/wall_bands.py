"""Bands between two parallel face lines of one pen, a wall's thickness apart, kept when they are a wall's."""

from __future__ import annotations

import functools
import math
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from shapely.geometry import LineString
from shapely.geometry import Point
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from agent.drawings.wall_types import EPS
from agent.drawings.wall_types import MAX_FILLED_T
from agent.drawings.wall_types import MAX_T
from agent.drawings.wall_types import MIN_OVERLAP
from agent.drawings.wall_types import MIN_T
from agent.drawings.wall_types import Linework
from agent.drawings.wall_types import Wall
from agent.drawings.wall_types import at_least
from agent.drawings.wall_types import degrees_apart
from agent.drawings.wall_types import footprint
from agent.drawings.wall_types import same_pen
from agent.drawings.wall_types import union_length

MIN_FACE = 0.1
PARALLEL_DEGREES = 2.0
ROOM_GAP = 0.7
LAYER_COVER = 0.7
PATTERN_BEAT = 0.15
HATCH_DEGREES = 10.0
WIDE_BOUNDS = 0.3

Side = tuple[int, int, tuple[float, float]]
Row = tuple[float, float, float, int]  # a parallel face: how far off, from where to where along this one, which
Stretch = tuple[float, float, float]


@dataclass(frozen=True, eq=False)
class Band:
    wall: Wall
    pen: float
    sides: tuple[Side, Side]  # (face line, which side of it, the stretch of it the band takes) for both faces
    wide: bool  # wider than a wall and not drawn cut: a wall only where nothing else is bounded by its faces


class _Faces:
    def __init__(self, ends: np.ndarray, pens: np.ndarray) -> None:
        self.p0, self.p1, self.pens = ends[:, :2], ends[:, 2:], pens
        self.length = np.linalg.norm(self.p1 - self.p0, axis=1)
        self.u = (self.p1 - self.p0) / self.length[:, None]
        self.angles = np.degrees(np.arctan2(self.u[:, 1], self.u[:, 0])) % 180
        self.lines = [LineString([a, b]) for a, b in zip(self.p0, self.p1, strict=True)]
        self.tree = STRtree(self.lines)

    def normal(self, index: int) -> np.ndarray:
        return np.array([-self.u[index][1], self.u[index][0]])


def bands(work: Linework) -> list[Band]:
    metres = work.metres
    keep = np.hypot(work.every[:, 2] - work.every[:, 0], work.every[:, 3] - work.every[:, 1]) * metres >= MIN_FACE
    if not keep.any():
        return []
    faces = _Faces(work.every[keep], work.pens[keep])
    found = [band for index in range(len(faces.lines)) for band in _bands_of(work, faces, index)]
    return _not_inside(_free(found, faces), metres)


def _bands_of(work: Linework, faces: _Faces, i: int) -> list[Band]:
    rows = _parallel(faces, i, MAX_FILLED_T / work.metres)

    @functools.cache
    def as_heavy_as(pen: float) -> list[Stretch]:
        return [(round(offset, 6), a, b) for offset, a, b, j in rows if at_least(faces.pens[j], pen)]

    return [band for row in rows for band in _bands_with(work, faces, i, row, as_heavy_as)]


def _bands_with(
    work: Linework,
    faces: _Faces,
    i: int,
    row: Row,
    as_heavy_as: Callable[[float], list[Stretch]],
) -> list[Band]:
    metres = work.metres
    s_j, a_j, b_j, j = row
    if j <= i or not MIN_T <= abs(s_j) * metres <= MAX_FILLED_T or not same_pen(faces.pens[i], faces.pens[j]):
        return []
    lo, hi = max(0.0, a_j), min(float(faces.length[i]), b_j)
    if (hi - lo) * metres < MIN_OVERLAP:
        return []
    own = float(min(faces.pens[i], faces.pens[j]))
    pieces = _pieces(as_heavy_as(own), s_j, lo, hi, metres)
    found = [_band(work, faces, (i, j, s_j), piece, own) for piece in pieces]
    return [band for band in found if band is not None]


def _parallel(faces: _Faces, i: int, reach: float) -> list[Row]:
    ui, ni, origin = faces.u[i], faces.normal(i), faces.p0[i]
    near = faces.tree.query(faces.lines[i].buffer(reach, cap_style="flat"))
    apart = np.abs(faces.angles[near] - faces.angles[i])
    near = near[np.minimum(apart, 180 - apart) <= PARALLEL_DEGREES]
    p0, p1 = faces.p0[near], faces.p1[near]
    offsets = np.vecdot((p0 + p1) / 2 - origin, ni)
    starts, stops = np.vecdot(p0 - origin, ui), np.vecdot(p1 - origin, ui)
    a, b = np.minimum(starts, stops), np.maximum(starts, stops)
    return list(zip(offsets.tolist(), a.tolist(), b.tolist(), near.tolist(), strict=True))


def _pieces(blocking: list[Stretch], s_j: float, lo: float, hi: float, metres: float) -> list[tuple[float, float]]:
    breaks = sorted({lo, hi} | {x for _, a, b in blocking for x in (a, b) if lo < x < hi})
    near, far = sorted((0.0, round(s_j, 6)))
    between = [(a - 1e-6, b + 1e-6) for offset, a, b in blocking if near < offset < far]
    pieces: list[tuple[float, float]] = []
    for t0, t1 in zip(breaks, breaks[1:], strict=False):
        station = (t0 + t1) / 2
        if any(a <= station <= b for a, b in between) or not _a_wall_at(station, blocking, s_j, metres):
            continue
        if pieces and abs(pieces[-1][1] - t0) < 1e-6:
            pieces[-1] = (pieces[-1][0], t1)
        else:
            pieces.append((t0, t1))
    return [(t0, t1) for t0, t1 in pieces if (t1 - t0) * metres >= MIN_OVERLAP]


def _a_wall_at(station: float, blocking: list[Stretch], s_j: float, metres: float) -> bool:
    cut = sorted({offset for offset, a, b in blocking if a - 1e-6 <= station <= b + 1e-6} | {0.0})
    if round(s_j, 6) not in cut:
        return False
    k0 = cut.index(min(0.0, round(s_j, 6)))
    gaps = np.diff(cut) * metres
    left = right = k0
    while left > 0 and gaps[left - 1] < ROOM_GAP:
        left -= 1
    while right < len(gaps) - 1 and gaps[right + 1] < ROOM_GAP:
        right += 1
    span = (cut[right + 1] - cut[left]) * metres
    if span > MAX_T and k0 not in (left, right) and abs(s_j) * metres <= MAX_T:
        return False
    if span > MAX_T and right - left >= 2:
        beat = float(np.median(gaps[left : right + 1]))
        if abs(gaps[k0] - beat) <= PATTERN_BEAT * beat:
            return False  # the last step of the pattern, not a wall beside it
    return True


def _band(
    work: Linework, faces: _Faces, pair: tuple[int, int, float], piece: tuple[float, float], own: float
) -> Band | None:
    i, j, s_j = pair
    metres = work.metres
    ui, ni = faces.u[i], faces.normal(i)
    c0, c1 = faces.p0[i] + ui * piece[0], faces.p0[i] + ui * piece[1]
    strip = footprint([c0, c1, c1 + ni * s_j, c0 + ni * s_j])
    thickness, length = abs(s_j) * metres, (piece[1] - piece[0]) * metres
    wide = thickness > MAX_T and hatch_count(work, strip, own, float(faces.angles[i])) < max(3, 2 * length)
    if wide and length < 2 * thickness:
        return None  # wider than a wall, not drawn cut, and not long enough to be a wall drawn bare
    turn = _sign_pointing_one_way(ui, float(faces.angles[i]))
    centre = float(np.dot(faces.p0[i], ni * turn)) + turn * s_j / 2
    start = float(np.dot(faces.p0[i], ui))
    along = sorted((turn * (start + piece[0]), turn * (start + piece[1])))
    axis = (round(float(faces.angles[i]), 2) % 180, round(centre * metres, 2), round(thickness, 2))
    wall = Wall(strip, thickness, length, axis, (along[0], along[1]), _pair(ui * turn), _pair(ni * turn))
    side_j = 1 if np.dot((faces.p0[i] + faces.p1[i]) / 2 - faces.p0[j], faces.normal(j)) > 0 else -1
    on_j = sorted((float(np.dot(c0 - faces.p0[j], faces.u[j])), float(np.dot(c1 - faces.p0[j], faces.u[j]))))
    return Band(wall, own, ((i, 1 if s_j > 0 else -1, piece), (j, side_j, (on_j[0], on_j[1]))), wide)


def _sign_pointing_one_way(u: np.ndarray, angle: float) -> float:
    way = math.radians(round(angle) % 180)
    return 1.0 if u[0] * math.cos(way) + u[1] * math.sin(way) >= 0 else -1.0


def _pair(vector: np.ndarray) -> tuple[float, float]:
    return float(vector[0]), float(vector[1])


def hatch_count(work: Linework, strip: Polygon, pen: float, angle: float) -> int:
    corners = list(strip.exterior.coords)
    face_a, face_b = LineString([corners[0], corners[1]]), LineString([corners[2], corners[3]])
    reach = max(2 * EPS / work.metres, 0.5)
    grown = strip.buffer(reach)
    count = 0
    for index in work.tree.query(strip):
        if degrees_apart(work.angles[index], angle) <= HATCH_DEGREES or at_least(work.pens[index], pen):
            continue
        line = work.lines[index]
        if not strip.contains(line.interpolate(0.5, normalized=True)):
            continue
        if line.distance(face_a) > reach or line.distance(face_b) > reach:
            continue
        if not _through(line, grown, face_a, face_b):
            count += 1
    return count


def _through(line: LineString, grown: Polygon, face_a: LineString, face_b: LineString) -> bool:
    """A line running on past both faces is a hatch of the floor the band crosses, not of a wall."""
    ends = [Point(line.coords[0]), Point(line.coords[-1])]
    if any(grown.contains(end) for end in ends):
        return False
    nearer_a = [end.distance(face_a) < end.distance(face_b) for end in ends]
    return nearer_a[0] != nearer_a[1]


def _free(found: list[Band], faces: _Faces) -> list[Band]:
    cover: dict[tuple[int, int], list[tuple[float, float]]] = {}
    for band in found:
        for face, side, span in band.sides:
            cover.setdefault((face, side), []).append(span)
    share = {key: union_length(spans) / faces.length[key[0]] for key, spans in cover.items()}
    single = {key: max(b - a for a, b in spans) / faces.length[key[0]] for key, spans in cover.items()}
    kept = []
    for band in found:
        taken = any(
            share.get((face, -side), 0.0) > share.get((face, side), 0.0) and single.get((face, side), 0.0) < LAYER_COVER
            for face, side, _ in band.sides
        )
        corridor = band.wide and any(share.get((face, -side), 0.0) >= WIDE_BOUNDS for face, side, _ in band.sides)
        if not taken and not corridor:
            kept.append(band)
    return kept


def _not_inside(kept: list[Band], metres: float) -> list[Band]:
    tree = STRtree([band.wall.strip for band in kept])
    return [
        band
        for band in kept
        if not any(_swallows(kept[int(index)], band, metres) for index in tree.query(band.wall.strip))
    ]


def _swallows(other: Band, band: Band, metres: float) -> bool:
    wall = band.wall
    heavier = _heavier_known_pen(other.pen, band.pen)
    if not heavier and other.wall.strip.area <= wall.strip.area:
        return False  # a smaller wall of the same pen never swallows a larger one: the jamb stubs at a door
    shared = other.wall.strip.buffer(EPS / metres).intersection(wall.strip).area
    seam = (2 * EPS / metres) * (wall.thickness_m / metres)
    return shared >= 0.8 * wall.strip.area or (heavier and shared > seam)


def _heavier_known_pen(pen: float, than: float) -> bool:
    return pen > than + 1e-9 and not math.isinf(pen)
