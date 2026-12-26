from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from cad_connector.element_details import TOLERANCE
from cad_connector.plan_shapes import ON_THE_FACE, SHARED_LENGTH, Leaves, Spot, Track, faces_of, outline_of

Line = tuple[Spot, Spot]
AREA_DECIMALS = 4
BEYOND_THE_WALL = 0.01


@dataclass(frozen=True)
class FaceMove:
    before: Line
    after: Line


def face_moves(before: Leaves, after: Leaves, section: Mapping[str, float] | None = None) -> list[FaceMove]:
    old, new = Track.of(before), Track.of(after)
    old_faces, new_faces = faces_of(before), _offsets(section, after) or faces_of(after)
    if old is None or new is None or old.bend or new.bend or old_faces is None or new_faces is None:
        return []
    return [
        FaceMove((old.at(0.0, was), old.at(1.0, was)), (new.at(0.0, now), new.at(1.0, now)))
        for was, now in zip(old_faces, new_faces, strict=True)
    ]


def _offsets(section: Mapping[str, float] | None, leaves: Leaves) -> tuple[float, float] | None:
    if not section or "outerFace" not in section or "innerFace" not in section:
        return None
    inward = 1.0 if leaves.get("flipped") else -1.0
    return -section["outerFace"] * inward, section["innerFace"] * inward


def area_change(zone: Leaves, moves: Sequence[FaceMove]) -> dict[str, float | None] | None:
    """None after where the outline runs past a wall it follows, or follows no face whose move is known."""
    outline = outline_of("Zone", zone)
    if outline is None or not outline.closed:
        return None
    after = _followed(outline.points, moves)
    grown = _area(after) if after else None
    return {"before": _area(outline.points), "after": grown or None}


def measured_change(before: Leaves, after: Leaves) -> dict[str, float | None] | None:
    was = _without_holes(before)
    return None if was is None else {"before": was, "after": _without_holes(after)}


def _without_holes(zone: Leaves) -> float | None:
    outline = outline_of("Zone", zone)
    if outline is None or not outline.closed:
        return None
    holes = [outline_of("Zone", one) for one in zone.get("geometry.holes") or zone.get("holes") or ()]
    return round(_area(outline.points) - sum(_area(one.points) for one in holes if one), AREA_DECIMALS)


def _followed(points: Sequence[Spot], moves: Sequence[FaceMove]) -> list[Spot] | None:
    moved, followed = list(points), False
    for move in moves:
        along = _edges_along(moved, move.before)
        if any(_beyond(moved[at], move.before) for at in along):
            return None
        followed = followed or bool(along)
        moved = [
            _slid(one, _side_of(moved, along, at), move.after) if at in along else one for at, one in enumerate(moved)
        ]
    return moved if followed else None


def _edges_along(points: Sequence[Spot], face: Line) -> set[int]:
    on = [_lies_on(one, face) for one in points]
    count = len(points)
    edges = [at for at in range(count) if on[at] and on[(at + 1) % count]]
    return {
        one for at in edges if _shares(points[at], points[(at + 1) % count], face) for one in (at, (at + 1) % count)
    }


def _side_of(points: Sequence[Spot], along: set[int], at: int) -> Spot | None:
    """The neighbour along the edge that leaves the face: the corner slides along that edge."""
    count = len(points)
    return next((points[one] for one in ((at - 1) % count, (at + 1) % count) if one not in along), None)


def _slid(spot: Spot, side: Spot | None, face: Line) -> Spot:
    (qx, qy), (rx, ry) = face
    ex, ey = rx - qx, ry - qy
    dx, dy = (spot[0] - side[0], spot[1] - side[1]) if side else (-ey, ex)
    cross = dx * ey - dy * ex
    if abs(cross) < TOLERANCE:
        dx, dy, cross = -ey, ex, -ey * ey - ex * ex
    share = ((qx - spot[0]) * ey - (qy - spot[1]) * ex) / cross
    return spot[0] + dx * share, spot[1] + dy * share


def _along_and_off(spot: Spot, line: Line) -> tuple[float, float, float]:
    (ax, ay), (bx, by) = line
    length = max(TOLERANCE, ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5)
    ux, uy = (bx - ax) / length, (by - ay) / length
    x, y = spot[0] - ax, spot[1] - ay
    return x * ux + y * uy, y * ux - x * uy, length


def _lies_on(spot: Spot, line: Line) -> bool:
    return abs(_along_and_off(spot, line)[1]) < ON_THE_FACE


def _shares(one: Spot, other: Spot, line: Line) -> bool:
    (first, _, length), (last, _, _) = _along_and_off(one, line), _along_and_off(other, line)
    return min(max(first, last), length) - max(min(first, last), 0.0) > SHARED_LENGTH


def _beyond(spot: Spot, line: Line) -> bool:
    along, _, length = _along_and_off(spot, line)
    return along < -BEYOND_THE_WALL or along > length + BEYOND_THE_WALL


def _area(points: Sequence[Spot]) -> float:
    pairs = zip(points, [*points[1:], points[0]], strict=True)
    return round(abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in pairs)) / 2, AREA_DECIMALS)
