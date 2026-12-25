"""Bands between two parallel face lines of one pen, a wall's thickness apart, kept when they are a wall's."""

from __future__ import annotations

import math
from bisect import bisect_left
from dataclasses import dataclass
from functools import cached_property
from statistics import median
from typing import NamedTuple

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
Beside = tuple[float, float, float, int]  # a face parallel to this one: how far off, from where to where, which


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


class _MakesAWall(NamedTuple):
    thin: bool
    wide: bool


class _Stretches:
    """One face cut where the faces beside it begin and end: along each stretch the same faces stand beside it."""

    def __init__(self, beside: list[Beside], length: float, metres: float) -> None:
        self.metres = metres
        self.beside = sorted((round(offset, 6), a - 1e-6, b + 1e-6) for offset, a, b, _ in beside)
        ends = {end for _, a, b, _ in beside for end in (a, b) if 0.0 < end < length}
        self.breaks = sorted({0.0, length} | ends)

    @cached_property
    def _neighbours_along(self) -> list[dict[float, _MakesAWall]]:
        return [self._neighbours_at((t0 + t1) / 2) for t0, t1 in zip(self.breaks, self.breaks[1:], strict=False)]

    def _neighbours_at(self, station: float) -> dict[float, _MakesAWall]:
        cut = sorted({offset for offset, a, b in self.beside if a <= station <= b} | {0.0})
        here = cut.index(0.0)
        gaps = [(after - before) * self.metres for before, after in zip(cut, cut[1:], strict=False)]
        below = {cut[here - 1]: _across(cut, gaps, here - 1, self.metres)} if here > 0 else {}
        above = {cut[here + 1]: _across(cut, gaps, here, self.metres)} if here < len(gaps) else {}
        return below | above

    def pieces(self, offset: float, lo: float, hi: float) -> list[tuple[float, float]]:
        thin = abs(offset) * self.metres <= MAX_T
        beside = round(offset, 6)
        pieces: list[tuple[float, float]] = []
        for at in range(bisect_left(self.breaks, lo), bisect_left(self.breaks, hi)):
            wall = self._neighbours_along[at].get(beside)
            if wall is None or not (wall.thin if thin else wall.wide):
                continue
            t0, t1 = self.breaks[at], self.breaks[at + 1]
            if pieces and abs(pieces[-1][1] - t0) < 1e-6:
                pieces[-1] = (pieces[-1][0], t1)
            else:
                pieces.append((t0, t1))
        return [(t0, t1) for t0, t1 in pieces if (t1 - t0) * self.metres >= MIN_OVERLAP]


def _across(cut: list[float], gaps: list[float], gap: int, metres: float) -> _MakesAWall:
    left = right = gap
    while left > 0 and gaps[left - 1] < ROOM_GAP:
        left -= 1
    while right < len(gaps) - 1 and gaps[right + 1] < ROOM_GAP:
        right += 1
    if (cut[right + 1] - cut[left]) * metres <= MAX_T:
        return _MakesAWall(thin=True, wide=True)
    if right - left >= 2:
        beat = median(gaps[left : right + 1])
        if abs(gaps[gap] - beat) <= PATTERN_BEAT * beat:
            return _MakesAWall(thin=False, wide=False)  # the last step of the pattern, not a wall beside it
    return _MakesAWall(thin=gap in (left, right), wide=True)


def _bands_of(work: Linework, faces: _Faces, i: int) -> list[Band]:
    rows = _parallel(faces, i, MAX_FILLED_T / work.metres)
    length = float(faces.length[i])
    stretches: dict[float, _Stretches] = {}
    found = []
    for s_j, a_j, b_j, j in rows:
        if j <= i or not MIN_T <= abs(s_j) * work.metres <= MAX_FILLED_T or not same_pen(faces.pens[i], faces.pens[j]):
            continue
        lo, hi = max(0.0, a_j), min(length, b_j)
        if (hi - lo) * work.metres < MIN_OVERLAP:
            continue
        own = float(min(faces.pens[i], faces.pens[j]))
        if own not in stretches:
            as_heavy_as_the_faces = [row for row in rows if at_least(faces.pens[row[3]], own)]
            stretches[own] = _Stretches(as_heavy_as_the_faces, length, work.metres)
        found += [_band(work, faces, (i, j, s_j), piece, own) for piece in stretches[own].pieces(s_j, lo, hi)]
    return [band for band in found if band is not None]


def _parallel(faces: _Faces, i: int, reach: float) -> list[Beside]:
    near = faces.tree.query(faces.lines[i].buffer(reach, cap_style="flat"))
    apart = np.abs(faces.angles[i] - faces.angles[near]) % 180
    near = near[np.minimum(apart, 180 - apart) <= PARALLEL_DEGREES]
    from_start, to_end = faces.p0[near] - faces.p0[i], faces.p1[near] - faces.p0[i]
    middles = (faces.p0[near] + faces.p1[near]) / 2 - faces.p0[i]
    first, last = np.vecdot(from_start, faces.u[i]), np.vecdot(to_end, faces.u[i])
    offsets = np.vecdot(middles, faces.normal(i))
    lo, hi = np.minimum(first, last), np.maximum(first, last)
    return list(zip(offsets.tolist(), lo.tolist(), hi.tolist(), near.tolist(), strict=True))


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
