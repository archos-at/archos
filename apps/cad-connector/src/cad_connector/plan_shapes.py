import math
import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass
from typing import Any

from cad_connector.element_details import TOLERANCE, is_number, outer_face_of

SHAPE_POINTS = 500
ARC_STEP = math.radians(10)
ROUND_CORNERS = 16
ON_THE_FACE = 0.01
SHARED_LENGTH = 0.05
LEAST_TO_COMPARE = 3
OUTLINES = (
    ("polygonOutline", "polygonArcs"),
    ("geometry.polygonCoordinates", "geometry.polygonArcs"),
    ("polygonCoordinates", "polygonArcs"),
    ("pivotPolygonOutline", "pivotPolygonArcs"),
    ("coordinates", "arcs"),
    ("witnessPoints", "arcs"),
    ("mainCoordinates", "arcs"),
)
OPEN_TYPES = ("PolyLine", "Line", "Arc", "Spline", "Dimension", "Section")
CENTRES = ("origin", "position", "coordinate", "coordinates")
OPENINGS = ("Door", "Window")
RUNNING_NUMBER = re.compile(r"\d+\s*[a-zA-Z]?$")
Leaves = Mapping[str, Any]
Spot = tuple[float, float]


@dataclass(frozen=True)
class Outline:
    points: tuple[Spot, ...]
    closed: bool


@dataclass(frozen=True)
class Track:
    begin: Spot
    end: Spot
    bend: float = 0.0

    @classmethod
    def of(cls, leaves: Leaves) -> "Track | None":
        begin = _spot(leaves, "begCoordinate") or _spot(leaves, "startCoordinate")
        end = _spot(leaves, "endCoordinate")
        if begin is None or end is None or math.dist(begin, end) < TOLERANCE:
            return None
        bend = leaves.get("arcAngle")
        return cls(begin, end, bend if is_number(bend) and TOLERANCE < abs(bend) < math.tau - TOLERANCE else 0.0)

    @property
    def length(self) -> float:
        chord = math.dist(self.begin, self.end)
        return chord * abs(self.bend) / (2 * math.sin(abs(self.bend) / 2)) if self.bend else chord

    def at(self, share: float, left: float = 0.0) -> Spot:
        """The spot after this share of the way, moved to the left by so many metres."""
        (ax, ay), (bx, by) = self.begin, self.end
        chord = math.dist(self.begin, self.end)
        ux, uy = (bx - ax) / chord, (by - ay) / chord
        if not self.bend:
            return ax + ux * chord * share - uy * left, ay + uy * chord * share + ux * left
        turn = math.copysign(1.0, self.bend)
        radius = chord / (2 * math.sin(abs(self.bend) / 2))
        inward = turn * radius * math.cos(abs(self.bend) / 2)
        cx, cy = (ax + bx) / 2 - uy * inward, (ay + by) / 2 + ux * inward
        angle = math.atan2(ay - cy, ax - cx) + self.bend * share
        reach = radius - turn * left
        return cx + reach * math.cos(angle), cy + reach * math.sin(angle)

    def shares(self, first: float = 0.0, last: float = 1.0) -> list[float]:
        steps = max(1, math.ceil(abs(self.bend) * (last - first) / ARC_STEP))
        return [first + (last - first) * at / steps for at in range(steps + 1)]


def _spot(leaves: Leaves, name: str) -> Spot | None:
    x, y = leaves.get(f"{name}.x"), leaves.get(f"{name}.y")
    return (x, y) if is_number(x) and is_number(y) else None


def outline_of(kind: str, leaves: Leaves, host: Leaves | None = None) -> Outline | None:
    if kind in OPENINGS:
        return _opening(leaves, host or {})
    return _polygon(kind, leaves) or _band(leaves) or _block(leaves)


def outline_of_box(box: Mapping[str, float]) -> Outline | None:
    west, east, south, north = (box[one] for one in ("xMin", "xMax", "yMin", "yMax"))
    return _finished(((west, south), (east, south), (east, north), (west, north)), True)


def faces_of(leaves: Leaves) -> tuple[float, float] | None:
    """How far left of the reference line the outer and the inner face of a wall lie."""
    thickness, outside = leaves.get("begThickness"), outer_face_of(leaves)
    if not is_number(thickness) or outside is None or thickness < TOLERANCE:
        return None
    inward = 1.0 if leaves.get("flipped") else -1.0
    return -outside * inward, (thickness - outside) * inward


def _band(leaves: Leaves, first: float = 0.0, last: float = 1.0) -> Outline | None:
    track = Track.of(leaves)
    if track is None:
        return None
    shares, faces = track.shares(first, last), faces_of(leaves)
    if faces is None:
        return _finished((track.at(one) for one in shares), False)
    begin, end = leaves["begThickness"], leaves.get("endThickness")
    grown = (end - begin) / begin if is_number(end) else 0.0
    outer, inner = ([track.at(one, face * (1 + grown * one)) for one in shares] for face in faces)
    return _finished([*outer, *reversed(inner)], True)


def _opening(leaves: Leaves, host: Leaves) -> Outline | None:
    track, centre, width = Track.of(host), leaves.get("centerOffset"), leaves.get("width")
    if track is None or not is_number(centre) or not is_number(width):
        return None
    first, last = (min(1.0, max(0.0, (centre + side * width / 2) / track.length)) for side in (-1, 1))
    return _band(host, first, last) if last > first else None


def _polygon(kind: str, leaves: Leaves) -> Outline | None:
    for name, arcs in OUTLINES:
        corners = leaves.get(name)
        if isinstance(corners, list) and len(corners) > 1:
            spots = [(one["x"], one["y"]) for one in (one.get("coordinate", one) for one in corners)]
            return _finished(_bent(spots, leaves.get(arcs)), kind not in OPEN_TYPES)
    return None


def _bent(corners: list[Spot], arcs: Any) -> Iterator[Spot]:
    bends = {one["begIndex"]: one["arcAngle"] for one in arcs} if isinstance(arcs, list) else {}
    for at, corner in enumerate(corners):
        yield corner
        after = corners[(at + 1) % len(corners)]
        if bends.get(at) and corner != after:
            track = Track(corner, after, bends[at])
            yield from (track.at(one) for one in track.shares()[1:-1])


def _block(leaves: Leaves) -> Outline | None:
    centre = next((spot for name in CENTRES if (spot := _spot(leaves, name))), None)
    width, depth = leaves.get("width"), leaves.get("depth")
    if centre is None or not is_number(width) or not is_number(depth):
        return None
    turned = next((leaves[one] for one in ("axisRotationAngle", "angle") if is_number(leaves.get(one))), 0.0)
    if leaves.get("circleBased"):
        angles = (math.tau * at / ROUND_CORNERS for at in range(ROUND_CORNERS))
        corners = [(width / 2 * math.cos(one), depth / 2 * math.sin(one)) for one in angles]
    else:
        corners = [(x * width / 2, y * depth / 2) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    cos, sin = math.cos(turned), math.sin(turned)
    return _finished(((centre[0] + x * cos - y * sin, centre[1] + x * sin + y * cos) for x, y in corners), True)


def _finished(spots: Iterable[Spot], closed: bool) -> Outline | None:
    rounded = [(round(x, 3) + 0.0, round(y, 3) + 0.0) for x, y in spots]
    points = [one for at, one in enumerate(rounded) if at == 0 or one != rounded[at - 1]]
    if closed and len(points) > 1 and points[0] == points[-1]:
        points.pop()
    points = points[:: math.ceil(len(points) / SHAPE_POINTS) or 1]
    return Outline(tuple(points), closed) if len(points) > (2 if closed else 1) else None


def odd_ones(elements: Mapping[str, tuple[str, Leaves]]) -> set[str]:
    """The elements that differ from most others of their type in composite, thickness or the letters of their name."""
    alike: dict[str, dict[str, tuple]] = defaultdict(dict)
    for guid, (kind, leaves) in elements.items():
        alike[kind][guid] = _traits(leaves)
    odd: set[str] = set()
    for traits in (one for one in alike.values() if len(one) >= LEAST_TO_COMPARE):
        for values in zip(*traits.values(), strict=True):
            usual, count = Counter(values).most_common(1)[0]
            if count * 2 > len(values):
                odd |= {guid for guid, value in zip(traits, values, strict=True) if value != usual}
    return odd


def _traits(leaves: Leaves) -> tuple[Any, bool, int | None, str]:
    thickness = leaves.get("begThickness", leaves.get("thickness"))
    name = RUNNING_NUMBER.sub("", str(leaves.get("id") or ""))
    composite = leaves.get("compositeId")
    return composite, composite is not None, round(thickness * 1000) if is_number(thickness) else None, name


def lies_on(outline: Outline, wall: Leaves, face: float) -> bool:
    track = Track.of(wall)
    if track is None or track.bend:
        return False
    (ax, ay), length = track.begin, track.length
    ux, uy = (track.end[0] - ax) / length, (track.end[1] - ay) / length
    seen = [((x - ax) * ux + (y - ay) * uy, (y - ay) * ux - (x - ax) * uy) for x, y in outline.points]
    for (along, off), (next_along, next_off) in zip(seen, seen[1:] + seen[:1], strict=True):
        shared = min(max(along, next_along), length) - max(min(along, next_along), 0.0)
        if shared > SHARED_LENGTH and abs(off - face) < ON_THE_FACE and abs(next_off - face) < ON_THE_FACE:
            return True
    return False
