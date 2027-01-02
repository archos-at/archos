import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from cad_connector.element_details import is_number
from cad_connector.instances import Story
from cad_connector.plan_shapes import OPENINGS, Leaves, Outline, Spot

UPRIGHT = ("Wall", "Column")
ANCHORED, SILL, TOP_STORY = "verticalLink", "Sill", "relativeTopStory"
type Box = tuple[float, float, float, float]
SMOOTHED = 0.5
SILHOUETTE_POINTS = 40
SILHOUETTES = 4
UNDER = 0.5
COVERED = 0.7
LEAST_AREA = 10.0


@dataclass(frozen=True)
class Rise:
    base: float
    height: float

    def drawn(self) -> dict[str, float]:
        return {"base": round(self.base, 3) + 0.0, "height": round(self.height, 3)}


def rise_of(kind: str, leaves: Leaves, host: Leaves | None, floor: float) -> Rise | None:
    """Foot and height of an element, in metres above its floor. A sill counts from the foot of the wall."""
    if kind in OPENINGS:
        return _from((host or {}).get("zCoordinate"), leaves.get("sillHeight"), leaves.get("height"), floor)
    if kind == "Slab":
        thickness, to_top = leaves.get("thickness"), leaves.get("offsetFromTop")
        below = to_top - thickness if is_number(to_top) and is_number(thickness) else None
        return _from(leaves.get("zCoordinate"), below, thickness, floor)
    if kind in UPRIGHT:
        return _from(leaves.get("zCoordinate"), 0.0, leaves.get("height"), floor)
    return None


def rise_after(kind: str, before: Leaves, after: Leaves, host: Leaves | None, floor: float) -> Rise | None:
    if kind in OPENINGS and str(before.get(ANCHORED, SILL)).startswith(SILL):
        return rise_of(kind, after, host, floor)
    if kind in UPRIGHT:
        return rise_of(kind, _standing_after(before, after), host, floor)
    return rise_of(kind, after, host, floor) if kind == "Slab" else None


def _standing_after(before: Leaves, after: Leaves) -> Leaves:
    if before.get(TOP_STORY) != after.get(TOP_STORY):
        return {}
    is_linked = bool(after.get(TOP_STORY))
    lifted = 0.0 if _step("zCoordinate", before, after) else _step("bottomOffset", before, after)
    grown = _step("topOffset", before, after) - lifted if is_linked else 0.0
    sizes = {"zCoordinate": lifted, "height": 0.0 if _step("height", before, after) else grown}
    return {**after, **{one: after[one] + by for one, by in sizes.items() if is_number(after.get(one))}}


def _step(name: str, before: Leaves, after: Leaves) -> float:
    was, becomes = before.get(name), after.get(name)
    return becomes - was if is_number(was) and is_number(becomes) else 0.0


def rise_of_box(box: Mapping[str, float], floor: float) -> Rise | None:
    return _from(box["zMin"], 0.0, box["zMax"] - box["zMin"], floor)


def _from(foot: object, above: object, height: object, floor: float) -> Rise | None:
    if not is_number(foot) or not is_number(above) or not is_number(height) or height <= 0:
        return None
    return Rise(foot + above - floor, height)


def storey_height(stories: Sequence[Story], story: Story) -> float | None:
    above = [one.elevation for one in stories if one.elevation > story.elevation]
    return round(min(above) - story.elevation, 3) if above else None


def storeys_under(stories: Sequence[Story], story: Story) -> list[Story]:
    """The storeys to stand on, lowest first. What lies in the ground is left out of a storey above it."""
    lowest = 0 if story.index >= 0 else -math.inf
    return sorted(
        (one for one in stories if one.elevation < story.elevation and one.index >= lowest),
        key=lambda one: one.elevation,
    )


def silhouettes(outlines: Iterable[Outline | None], over: Sequence[Spot]) -> list[list[Spot]]:
    """The largest slabs under what stands `over` them: no street that only passes, and no slab on top of another."""
    ranked = sorted(((_area(one.points), one.points) for one in outlines if one and one.closed), reverse=True)
    kept: list[Box] = []
    found = []
    for area, points in ranked:
        box = _box(points)
        if len(kept) == SILHOUETTES or area < LEAST_AREA:
            break
        if not _belongs(box, _box(over)) or any(_share(box, one) > COVERED for one in kept):
            continue
        smooth = _smoothed(points)
        if 3 <= len(smooth) <= SILHOUETTE_POINTS:
            kept.append(box)
            found.append(smooth)
    return found


def _box(points: Sequence[Spot]) -> Box:
    xs, ys = [x for x, _ in points], [y for _, y in points]
    return min(xs), min(ys), max(xs), max(ys)


def _share(box: Box, other: Box) -> float:
    left, bottom, right, top = box
    wide, deep = min(right, other[2]) - max(left, other[0]), min(top, other[3]) - max(bottom, other[1])
    return max(wide, 0.0) * max(deep, 0.0) / ((right - left) * (top - bottom) or 1.0)


def _belongs(box: Box, over: Box) -> bool:
    return max(_share(box, over), _share(over, box)) > UNDER


def _area(points: Sequence[Spot]) -> float:
    pairs = zip(points, (*points[1:], points[0]), strict=True)
    return abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in pairs)) / 2


def _smoothed(points: Sequence[Spot]) -> list[Spot]:
    far = max(range(len(points)), key=lambda at: math.dist(points[0], points[at]))
    there, back = _thinned(points[: far + 1]), _thinned([*points[far:], points[0]])
    return [(round(x, 2) + 0.0, round(y, 2) + 0.0) for x, y in [*there[:-1], *back[:-1]]]


def _thinned(points: Sequence[Spot]) -> list[Spot]:
    if len(points) < 3:
        return list(points)
    first, last = points[0], points[-1]
    away = [_distance(one, first, last) for one in points[1:-1]]
    furthest = max(range(len(away)), key=away.__getitem__)
    if away[furthest] <= SMOOTHED:
        return [first, last]
    return [*_thinned(points[: furthest + 2])[:-1], *_thinned(points[furthest + 1 :])]


def _distance(spot: Spot, first: Spot, last: Spot) -> float:
    (ax, ay), (bx, by), (x, y) = first, last, spot
    length = math.dist(first, last)
    return math.dist(first, spot) if length == 0 else abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length
