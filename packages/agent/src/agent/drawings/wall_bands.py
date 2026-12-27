"""Bands between two parallel face lines of one pen, a wall's thickness apart, kept when they are a wall's."""

from __future__ import annotations

import math
from bisect import bisect_left
from collections.abc import Iterable
from collections.abc import Iterator
from dataclasses import dataclass
from itertools import pairwise
from statistics import median
from typing import NamedTuple

import numpy as np
import shapely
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
from agent.drawings.wall_types import lightest_as_heavy_as
from agent.drawings.wall_types import of_one_pen
from agent.drawings.wall_types import union_length

MIN_FACE = 0.1
PARALLEL_DEGREES = 2.0
ROOM_GAP = 0.7
LAYER_COVER = 0.7
PATTERN_BEAT = 0.15
HATCH_DEGREES = 10.0
WIDE_BOUNDS = 0.3
PAIRS_AT_ONCE = 300_000

Side = tuple[int, int, tuple[float, float]]


class _ParallelFaces(NamedTuple):
    offsets: np.ndarray
    rounded_offsets: np.ndarray
    starts: np.ndarray
    ends: np.ndarray
    faces: np.ndarray

    def where(self, rows: np.ndarray | slice) -> _ParallelFaces:
        return _ParallelFaces(*(column[rows] for column in self))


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
    along = _parallels(faces, MAX_FILLED_T / metres)
    found = [band for i, beside in along for band in _bands_of(work, faces, i, beside)]
    return _not_inside(_free(found, faces), metres)


class _MakesAWall(NamedTuple):
    thin: bool
    wide: bool


class _Stretches:
    """One face cut where the faces beside it begin and end: along each stretch the same faces stand beside it."""

    def __init__(self, beside: _ParallelFaces, length: float, metres: float) -> None:
        self.metres = metres
        ends = np.concatenate([beside.starts, beside.ends])
        breaks = np.unique(np.concatenate([[0.0, length], ends[(ends > 0.0) & (ends < length)]]))
        middles = (breaks[:-1] + breaks[1:]) / 2
        self.breaks = breaks.tolist()
        first = np.searchsorted(middles, beside.starts - 1e-6, side="left").tolist()
        past = np.searchsorted(middles, beside.ends + 1e-6, side="right").tolist()
        self.rows = sorted(zip(beside.rounded_offsets.tolist(), first, past, strict=True))
        self.below = self._nearest(row for row in self.rows if row[0] < 0.0)
        self.above = self._nearest(row for row in reversed(self.rows) if row[0] > 0.0)
        self.next_to = {*self.below, *self.above}

    def _nearest(self, farthest_first: Iterable[tuple[float, int, int]]) -> list[float]:
        nearest = np.zeros(len(self.breaks) - 1)
        for mark, first, past in farthest_first:
            nearest[first:past] = mark
        return nearest.tolist()

    def pieces(self, mark: float, thin: bool, lo: float, hi: float) -> list[tuple[float, float]]:
        nearest = self.above if mark > 0 else self.below
        beside = [at for at in range(bisect_left(self.breaks, lo), bisect_left(self.breaks, hi)) if nearest[at] == mark]
        if not beside or (self.breaks[beside[-1] + 1] - self.breaks[beside[0]]) * self.metres < MIN_OVERLAP:
            return []
        pieces: list[tuple[float, float]] = []
        for at in beside:
            wall = self._wall_at(at, mark)
            if not (wall.thin if thin else wall.wide):
                continue
            t0, t1 = self.breaks[at], self.breaks[at + 1]
            if pieces and abs(pieces[-1][1] - t0) < 1e-6:
                pieces[-1] = (pieces[-1][0], t1)
            else:
                pieces.append((t0, t1))
        return [(t0, t1) for t0, t1 in pieces if (t1 - t0) * self.metres >= MIN_OVERLAP]

    def _wall_at(self, at: int, mark: float) -> _MakesAWall:
        cut = sorted({other for other, first, past in self.rows if first <= at < past} | {0.0})
        gaps = [(after - before) * self.metres for before, after in zip(cut, cut[1:], strict=False)]
        return _across(cut, gaps, cut.index(min(mark, 0.0)), self.metres)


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


def _bands_of(work: Linework, faces: _Faces, i: int, beside: _ParallelFaces) -> list[Band]:
    length, pen = float(faces.length[i]), float(faces.pens[i])
    pens = faces.pens[beside.faces]
    los, his = np.maximum(beside.starts, 0.0), np.minimum(beside.ends, length)
    apart = np.abs(beside.offsets) * work.metres
    a_wall_apart = (apart >= MIN_T) & (apart <= MAX_FILLED_T) & ((his - los) * work.metres >= MIN_OVERLAP)
    stretches: dict[float, _Stretches] = {}
    found = []
    for row in np.flatnonzero((beside.faces > i) & a_wall_apart & of_one_pen(pens, pen)).tolist():
        own, mark = min(pen, float(pens[row])), float(beside.rounded_offsets[row])
        if own not in stretches:
            stretches[own] = _Stretches(beside.where(pens >= lightest_as_heavy_as(own)), length, work.metres)
        if mark not in stretches[own].next_to:
            continue
        pair = (i, int(beside.faces[row]), float(beside.offsets[row]))
        pieces = stretches[own].pieces(mark, bool(apart[row] <= MAX_T), float(los[row]), float(his[row]))
        found += [_band(work, faces, pair, piece, own) for piece in pieces]
    return [band for band in found if band is not None]


def _parallels(faces: _Faces, reach: float) -> Iterator[tuple[int, _ParallelFaces]]:
    lines = np.array(faces.lines)
    faces_at_once = max(1, PAIRS_AT_ONCE // len(lines))
    for start in range(0, len(lines), faces_at_once):
        strips = shapely.buffer(lines[start : start + faces_at_once], reach, cap_style="flat")
        of, near = faces.tree.query(strips)
        of = of + start
        apart = np.abs(faces.angles[of] - faces.angles[near]) % 180
        parallel = np.minimum(apart, 180 - apart) <= PARALLEL_DEGREES
        of, near = of[parallel], near[parallel]
        along, origin = faces.u[of], faces.p0[of]
        first, last = np.vecdot(faces.p0[near] - origin, along), np.vecdot(faces.p1[near] - origin, along)
        middles = (faces.p0[near] + faces.p1[near]) / 2 - origin
        offsets = np.vecdot(middles, np.stack([-along[:, 1], along[:, 0]], axis=1))
        rounded = np.array([round(offset, 6) for offset in offsets.tolist()])
        beside = _ParallelFaces(offsets, rounded, np.minimum(first, last), np.maximum(first, last), near)
        bounds = np.searchsorted(of, np.arange(start, start + len(strips) + 1)).tolist()
        for at, (begin, end) in enumerate(pairwise(bounds), start):
            yield at, beside.where(slice(begin, end))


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
