import math
from collections import defaultdict
from collections.abc import Mapping, Sequence

from cad_connector.archicad_port import ArchicadPort
from cad_connector.property_catalogue import Property
from cad_connector.wire import ElementRow

PLACE = Property("Place_Clockwise", "", "angle", False, "Place on the story, in degrees clockwise from the top")
Point = tuple[float, float]


async def places_of(
    archicad: ArchicadPort, rows: Sequence[ElementRow], walls: Sequence[ElementRow]
) -> dict[str, int | None]:
    """Where each element lies round the middle of the walls of its story."""
    middles = await _middles(archicad, [*rows, *walls])
    by_story = defaultdict(list)
    for one in walls:
        if one.guid in middles:
            by_story[one.story].append(middles[one.guid])
    centres = {story: _centre(points) for story, points in by_story.items()}
    return {one.guid: _degrees(middles.get(one.guid), centres.get(one.story)) for one in rows}


async def _middles(archicad: ArchicadPort, rows: Sequence[ElementRow]) -> Mapping[str, Point]:
    guids = list(dict.fromkeys(one.guid for one in rows))
    if not guids:
        return {}
    asked = {"elements": [{"elementId": {"guid": guid}} for guid in guids]}
    answer = await archicad.call("elements_get2_d_bounding_boxes", asked)
    boxes = zip(guids, answer["boundingBoxes2D"], strict=True)
    return {guid: _middle(one["boundingBox2D"]) for guid, one in boxes if "boundingBox2D" in one}


def _middle(box: Mapping[str, float]) -> Point:
    return (box["xMin"] + box["xMax"]) / 2, (box["yMin"] + box["yMax"]) / 2


def _centre(points: Sequence[Point]) -> Point:
    across, up = zip(*points, strict=True)
    return (min(across) + max(across)) / 2, (min(up) + max(up)) / 2


def _degrees(point: Point | None, centre: Point | None) -> int | None:
    if point is None or centre is None:
        return None
    return round(math.degrees(math.atan2(point[0] - centre[0], point[1] - centre[1]))) % 360


def in_order(rows: Sequence[ElementRow], places: Mapping[str, int | None]) -> list[ElementRow]:
    placed = [one.model_copy(update={"values": {**one.values, PLACE.key: places[one.guid]}}) for one in rows]
    return sorted(placed, key=lambda one: (one.story is None, one.story or 0, places[one.guid] or 0))
