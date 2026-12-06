from __future__ import annotations

import math
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import LineString
from shapely.geometry import Polygon
from shapely.ops import polylabel
from shapely.strtree import STRtree

from agent.drawings import sheet_lines
from agent.drawings import sheet_reading
from agent.drawings import sheet_room
from agent.drawings.sheet_figures import scale_ratio
from agent.drawings.sheet_room import MAX_OPENING_M
from agent.drawings.sheet_room import MAX_ROOM_SHARE_OF_PAGE
from agent.drawings.sheet_room import MAX_WEIGHTS_TRIED
from agent.drawings.sheet_room import MIN_ROOM_M2
from agent.drawings.sheet_room import Stamp
from agent.drawings.sheet_types import Point
from agent.drawings.sheet_types import Sheet

MIN_CLEAR_WIDTH_M = 0.6
MAX_UNGLAZED_OPENING_M = 2.5
_TOUCH_PT = 0.5
_LABEL_PRECISION_PT = 1.0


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
class Level:
    weight: float
    drawn: list[Polygon]
    faces: list[Polygon]


def _tried_weights(weights: set[float]) -> list[float]:
    ordered = sorted(weights, reverse=True)
    return sorted(set(ordered[: MAX_WEIGHTS_TRIED - 1] + ordered[-1:]), reverse=True)


class Levels:
    def __init__(self, sheet: Sheet, barriers: Sequence[int], metres: float, opening_m: float = MAX_OPENING_M) -> None:
        self.sheet, self.barriers, self.metres, self.opening_m = sheet, barriers, metres, opening_m
        self.weight_of = {index: sheet_lines.weight_of(sheet, index) for index in barriers}
        self.weights = _tried_weights(set(self.weight_of.values()))
        self.built: dict[float, Level] = {}

    def at(self, weight: float) -> Level:
        if weight not in self.built:
            kept = [index for index in self.barriers if self.weight_of[index] >= weight]
            drawn = sheet_room.faces(self.sheet, kept, self.opening_m / self.metres)
            skipped = sheet_furniture(self.sheet, drawn)
            page_area = self.sheet.width_pt * self.sheet.height_pt
            faces = [
                face
                for index, face in enumerate(drawn)
                if index not in skipped and room_sized(Polygon(face.exterior), self.metres, page_area)
            ]
            self.built[weight] = Level(weight, drawn, faces)
        return self.built[weight]

    def __iter__(self) -> Iterator[Level]:
        return (self.at(weight) for weight in self.weights)

    def wider(self) -> Levels:
        kept = self.sheet.memo.setdefault("wider_levels", {})
        key = (tuple(self.barriers), self.metres)
        if key not in kept:
            kept[key] = Levels(self.sheet, self.barriers, self.metres, MAX_UNGLAZED_OPENING_M)
        return kept[key]

    @property
    def lightest(self) -> Level | None:
        return self.at(self.weights[-1]) if self.weights else None


def stamp_centres(sheet: Sheet) -> tuple[np.ndarray, list[int]]:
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


def stamps_inside(sheet: Sheet, polygon: Polygon, anchor: Point) -> tuple[Stamp, ...]:
    centres, owners = stamp_centres(sheet)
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
    stamped = {cluster[number] for number in _holding(tree, stamp_centres(sheet)[0])}
    outside = {cluster[number] for number in seeds} - stamped
    return frames | {kept[number] for number in range(len(kept)) if number in seeds or cluster[number] in outside}


def label_point(face: Polygon) -> tuple[Point, float]:
    label = polylabel(face, _LABEL_PRECISION_PT)
    return (float(label.x), float(label.y)), float(face.boundary.distance(label))


def room_sized(filled: Polygon, metres: float, page_area: float) -> bool:
    return MIN_ROOM_M2 <= filled.area * metres**2 and filled.area <= MAX_ROOM_SHARE_OF_PAGE * page_area
