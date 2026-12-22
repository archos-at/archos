import math
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from cad_connector.archicad_port import ArchicadPort
from cad_connector.property_catalogue import Property
from cad_connector.wire import CallFailed, Direction, ElementRow

PLACE = Property("Place_Clockwise", "", "angle", False, "Place on the story, in degrees clockwise from the top")
BESIDE_THE_START = 0.75
SAME_DOORWAY = 1.25
Point = tuple[float, float]


@dataclass(frozen=True)
class Box:
    left: float
    right: float
    bottom: float
    top: float

    @property
    def middle(self) -> Point:
        return (self.left + self.right) / 2, (self.bottom + self.top) / 2

    def is_beside(self, point: Point) -> bool:
        across = self.left - BESIDE_THE_START <= point[0] <= self.right + BESIDE_THE_START
        return across and self.bottom - BESIDE_THE_START <= point[1] <= self.top + BESIDE_THE_START


@dataclass(frozen=True)
class Places:
    boxes: Mapping[str, Box]
    centres: Mapping[int | None, Point]

    def angle(self, guid: str, story: int | None) -> float | None:
        box, centre = self.boxes.get(guid), self.centres.get(story)
        return None if box is None or centre is None else _angle(box.middle, centre)

    def degrees(self, one: ElementRow) -> int | None:
        angle = self.angle(one.guid, one.story)
        return None if angle is None else round(angle) % 360


async def read_places(
    archicad: ArchicadPort, rows: Sequence[ElementRow], walls: Sequence[ElementRow], starts: Iterable[str] = ()
) -> Places:
    """Where the elements lie round the middle of the walls of their story, or of themselves where it has no walls."""
    guids = list(dict.fromkeys([*(one.guid for one in (*rows, *walls)), *starts]))
    boxes = await _boxes(archicad, guids)
    by_story: dict[int | None, list[Point]] = defaultdict(list)
    with_walls = {one.story for one in walls if one.guid in boxes}
    for one in (*walls, *(one for one in rows if one.story not in with_walls)):
        if one.guid in boxes:
            by_story[one.story].append(boxes[one.guid].middle)
    return Places(boxes, {story: _centre(points) for story, points in by_story.items()})


async def _boxes(archicad: ArchicadPort, guids: Sequence[str]) -> dict[str, Box]:
    if not guids:
        return {}
    asked = {"elements": [{"elementId": {"guid": guid}} for guid in guids]}
    answer = await archicad.call("elements_get2_d_bounding_boxes", asked)
    found = ((guid, one.get("boundingBox2D")) for guid, one in zip(guids, answer["boundingBoxes2D"], strict=True))
    return {guid: Box(one["xMin"], one["xMax"], one["yMin"], one["yMax"]) for guid, one in found if one}


def _centre(points: Sequence[Point]) -> Point:
    across, up = zip(*points, strict=True)
    return (min(across) + max(across)) / 2, (min(up) + max(up)) / 2


def _angle(point: Point, centre: Point) -> float:
    return math.degrees(math.atan2(point[0] - centre[0], point[1] - centre[1])) % 360


def in_order(rows: Sequence[ElementRow], places: Places) -> list[ElementRow]:
    return sorted(rows, key=lambda one: (one.story is None, one.story or 0, places.degrees(one) or 0))


def with_place(rows: Sequence[ElementRow], places: Places) -> list[ElementRow]:
    return [one.model_copy(update={"values": {**one.values, PLACE.key: places.degrees(one)}}) for one in rows]


def walked(
    rows: Sequence[ElementRow], places: Places, starts: Mapping[int | None, str], direction: Direction
) -> list[ElementRow]:
    """Story by story: the start, the doors of that room or the other leaf of that door, then once round."""
    unknown = next((guid for guid in starts.values() if guid not in places.boxes), None)
    if unknown:
        said = f"walk.startAt: no element on the floor plan has the GUID {unknown}."
        raise CallFailed("invalid", f"{said} Copy it again from the row of the element, and send the same call.")
    lost = [one.element_id or one.guid for one in rows if places.angle(one.guid, one.story) is None]
    if lost:
        raise CallFailed("invalid", f"These elements have no place on the floor plan to walk to: {', '.join(lost)}.")
    numbered = {one.guid for one in rows}
    turn = 1 if direction == "clockwise" else -1

    def is_beside_start(start: str, middle: Point) -> bool:
        box = places.boxes[start]
        return math.dist(middle, box.middle) <= SAME_DOORWAY if start in numbered else box.is_beside(middle)

    def step(one: ElementRow) -> tuple:
        start, middle, centre = starts[one.story], places.boxes[one.guid].middle, places.centres[one.story]
        ahead = turn * (_angle(middle, centre) - _angle(places.boxes[start].middle, centre)) % 360
        story = (one.story is None, one.story or 0)
        further = math.dist(middle, centre), one.element_id or "", one.guid
        if one.guid == start:
            return *story, 0, 0.0, *further
        if is_beside_start(start, middle):
            return *story, 1, (ahead + 180) % 360, *further
        return *story, 2, round(ahead, 6), *further

    return sorted(rows, key=step)
