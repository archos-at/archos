from __future__ import annotations

import math
from array import array
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

Point = tuple[float, float]
Box = tuple[float, float, float, float]


def contains(box: Box, point: Point) -> bool:
    return box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3]


def centre_of(box: Box) -> Point:
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def longer_side(box: Box) -> float:
    return max(box[2] - box[0], box[3] - box[1])


def overlap_area(first: Box, second: Box) -> float:
    width = min(first[2], second[2]) - max(first[0], second[0])
    height = min(first[3], second[3]) - max(first[1], second[1])
    return width * height if width > 0 and height > 0 else 0.0


def distance_to_box(point: Point, box: Box) -> float:
    dx = max(box[0] - point[0], 0.0, point[0] - box[2])
    dy = max(box[1] - point[1], 0.0, point[1] - box[3])
    return math.hypot(dx, dy)


def distance_to_segment(point: Point, start: Point, end: Point) -> float:
    (ax, ay), (bx, by) = start, end
    length_squared = (bx - ax) ** 2 + (by - ay) ** 2
    share = 0.0 if length_squared == 0 else ((point[0] - ax) * (bx - ax) + (point[1] - ay) * (by - ay)) / length_squared
    share = min(max(share, 0.0), 1.0)
    return math.dist((ax + share * (bx - ax), ay + share * (by - ay)), point)


def mapped(box: Box, move: Callable[[Point], Point]) -> Box:
    """The box around the four corners of `box` after each is moved."""
    corners = [move(point) for point in ((box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3]))]
    xs, ys = [point[0] for point in corners], [point[1] for point in corners]
    return min(xs), min(ys), max(xs), max(ys)


DASHED = 1
FILL_EDGE = 2


@dataclass(frozen=True)
class Segment:
    x0: float
    y0: float
    x1: float
    y1: float
    width: float
    dashed: bool
    fill_edge: bool
    colour: int


@dataclass(frozen=True)
class Figure:
    text: str
    raised: str
    box: Box
    centre: Point
    angle: int
    direction: Point
    height: float


@dataclass(frozen=True)
class StoredRegion:
    box: Box
    name: str
    subtype: str
    ratio: str
    x: tuple[tuple[str, float], ...]
    y: tuple[tuple[str, float], ...] | None
    cyx: float | None


class SegmentTable:
    def __init__(self, coords: array, widths: array, flags: array, colours: array) -> None:
        self.coords, self.widths, self.flags, self.colours = coords, widths, flags, colours

    def __len__(self) -> int:
        return len(self.widths)

    def ends(self, index: int) -> tuple[float, float, float, float]:
        base = 4 * index
        return self.coords[base], self.coords[base + 1], self.coords[base + 2], self.coords[base + 3]

    def segment(self, index: int) -> Segment:
        flags = self.flags[index]
        return Segment(
            *self.ends(index), self.widths[index], bool(flags & DASHED), bool(flags & FILL_EDGE), self.colours[index]
        )

    @classmethod
    def of(cls, segments: Sequence[Segment]) -> SegmentTable:
        coords = array("d", (value for s in segments for value in (s.x0, s.y0, s.x1, s.y1)))
        flags = array("B", ((DASHED if s.dashed else 0) | (FILL_EDGE if s.fill_edge else 0) for s in segments))
        return cls(coords, array("f", (s.width for s in segments)), flags, array("L", (s.colour for s in segments)))


@dataclass(frozen=True)
class Sheet:
    width_pt: float
    height_pt: float
    width_mm: float
    height_mm: float
    format: str | None
    rotation: int
    user_unit: float
    segments: SegmentTable
    figures: tuple[Figure, ...]
    regions: tuple[StoredRegion, ...]
    scan: bool
    overstruck: tuple[Box, ...] = ()
    memo: dict[str, Any] = field(default_factory=dict, compare=False, repr=False)

    def point(self, share: Sequence[float]) -> Point:
        return share[0] * self.width_pt, share[1] * self.height_pt

    def share(self, point: Point) -> tuple[float, float]:
        return round(point[0] / self.width_pt, 5), round(point[1] / self.height_pt, 5)

    def share_box(self, box: Box) -> tuple[float, float, float, float]:
        x0, y0 = self.share((box[0], box[1]))
        x1, y1 = self.share((box[2], box[3]))
        return x0, y0, round(x1 - x0, 5), round(y1 - y0, 5)


def page_box(sheet: Sheet) -> Box:
    return 0.0, 0.0, sheet.width_pt, sheet.height_pt


def _figure(plain: Mapping[str, Any]) -> Figure:
    return Figure(
        text=plain["text"],
        raised=plain["raised"],
        box=tuple(plain["box"]),
        centre=tuple(plain["centre"]),
        angle=int(plain["angle"]),
        direction=tuple(plain["direction"]),
        height=float(plain["height"]),
    )


MAX_LABEL_CHARS = 60
_LABEL_UNSAFE = str.maketrans({"<": "(", ">": ")", '"': "'", "`": "'"})


def inert(text: str, limit: int = MAX_LABEL_CHARS) -> str:
    line = " ".join("".join(char for char in text if char.isprintable() or char.isspace()).split())
    line = line.translate(_LABEL_UNSAFE)
    return line if len(line) <= limit else line[: limit - 1] + "…"


def _formats(pairs: Sequence[tuple[str, float]]) -> tuple[tuple[str, float], ...]:
    return tuple((inert(unit, 12), float(factor)) for unit, factor in pairs)


def _region(plain: Mapping[str, Any]) -> StoredRegion:
    return StoredRegion(
        box=tuple(plain["box"]),
        name=inert(plain["name"]),
        subtype=inert(plain["subtype"], 12),
        ratio=inert(plain["ratio"]),
        x=_formats(plain["x"]),
        y=None if plain["y"] is None else _formats(plain["y"]),
        cyx=plain["cyx"],
    )


def sheet_from_plain(
    plain: Mapping[str, Any], figures: Sequence[Mapping[str, Any]], overstruck: Sequence[Box] = ()
) -> Sheet:
    page, segments = plain["page"], plain["segments"]
    return Sheet(
        width_pt=page["width_pt"],
        height_pt=page["height_pt"],
        width_mm=page["width_mm"],
        height_mm=page["height_mm"],
        format=page["format"],
        rotation=page["rotation"],
        user_unit=page["user_unit"],
        segments=SegmentTable(segments["coords"], segments["width"], segments["flags"], segments["colour"]),
        figures=tuple(_figure(figure) for figure in figures),
        regions=tuple(_region(region) for region in plain["regions"]),
        scan=bool(plain["scan"]),
        overstruck=tuple(tuple(box) for box in overstruck),
    )
