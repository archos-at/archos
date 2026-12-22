import math
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from itertools import pairwise

Corner = tuple[float, float]
MILLIMETRE = 0.001
OVERLAP_SHARE = 0.1
LEFT_OF_ANCHOR = {"Left": 0.0, "Middle": 0.5, "Right": 1.0}
BELOW_ANCHOR = {"Bottom": 0.0, "Middle": 0.5, "Top": 1.0}


@dataclass(frozen=True)
class TextBox:
    guid: str
    corners: tuple[Corner, ...]

    @property
    def area(self) -> float:
        return _area(self.corners)

    @property
    def left(self) -> float:
        return min(x for x, _ in self.corners)

    @property
    def right(self) -> float:
        return max(x for x, _ in self.corners)


def text_box(guid: str, details: dict, scale: float) -> TextBox | None:
    style = details.get("style", {})
    anchor = style.get("anchor", "")
    column = next((one for one in LEFT_OF_ANCHOR if anchor.startswith(one)), None)
    row = anchor.removeprefix(column) if column else None
    if row not in BELOW_ANCHOR or not details.get("text", "").strip():
        return None
    on_paper = scale if style["fixedSize"] else 1.0
    width, height = (style[name] * on_paper * MILLIMETRE for name in ("boxWidth", "boxHeight"))
    if width <= 0 or height <= 0:
        return None
    place = details["position"] if "position" in details else _label_place(details)
    left, bottom = -width * LEFT_OF_ANCHOR[column], -height * BELOW_ANCHOR[row]
    offsets = ((left, bottom), (left + width, bottom), (left + width, bottom + height), (left, bottom + height))
    cos, sin = math.cos(style["angle"]), math.sin(style["angle"])
    turned = tuple((place["x"] + x * cos - y * sin, place["y"] + x * sin + y * cos) for x, y in offsets)
    return TextBox(guid, turned)


def _label_place(details: dict) -> dict:
    return details["endCoordinate"] if details["hasLeaderLine"] else details["begCoordinate"]


def overlapping(boxes: Sequence[TextBox]) -> Iterator[tuple[TextBox, TextBox, float]]:
    waiting: list[TextBox] = []
    for box in sorted(boxes, key=lambda one: one.left):
        waiting = [one for one in waiting if one.right > box.left]
        for other in waiting:
            share = _area(_shared(box.corners, other.corners)) / min(box.area, other.area)
            if share >= OVERLAP_SHARE:
                yield other, box, round(share, 2)
        waiting.append(box)


def _area(corners: Sequence[Corner]) -> float:
    closed = [*corners, *corners[:1]]
    return abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in pairwise(closed))) / 2


def _shared(subject: Sequence[Corner], clip: Sequence[Corner]) -> list[Corner]:
    shared = list(subject)
    for start, end in pairwise([*clip, *clip[:1]]):
        shared = list(_left_of(shared, start, end))
    return shared


def _left_of(corners: Sequence[Corner], start: Corner, end: Corner) -> Iterator[Corner]:
    for one, other in pairwise([*corners, *corners[:1]]):
        here, there = _side(one, start, end), _side(other, start, end)
        if here >= 0:
            yield one
        if here * there < 0:
            part = here / (here - there)
            yield one[0] + part * (other[0] - one[0]), one[1] + part * (other[1] - one[1])


def _side(corner: Corner, start: Corner, end: Corner) -> float:
    return (end[0] - start[0]) * (corner[1] - start[1]) - (end[1] - start[1]) * (corner[0] - start[0])


def is_inside(place: Corner, outline: Sequence[Corner]) -> bool:
    inside = False
    for (ax, ay), (bx, by) in pairwise([*outline, *outline[:1]]):
        if (ay > place[1]) != (by > place[1]) and place[0] < (bx - ax) * (place[1] - ay) / (by - ay) + ax:
            inside = not inside
    return inside
