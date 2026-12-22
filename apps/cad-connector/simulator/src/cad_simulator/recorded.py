import json
import math
from collections import defaultdict
from pathlib import Path

from cad_simulator.attributes import LAYERS, attribute_guid
from cad_simulator.building import STORIES, Element, opening_details, wall_details, zone_details
from cad_simulator.properties import PROPERTIES

KINDS = ("Wall", "Door", "Zone")
RADIUS, HALF = 10.0, 0.05
LAYER_INDEX = {name: index for index, name in LAYERS.items()}
STORED = {one.built_in or f"{one.group}/{one.name}": one.guid for one in PROPERTIES if one.derive is None}
LEVEL = {one.index: one.level for one in STORIES}


def recorded_building(path: Path) -> dict[str, Element]:
    """A recorded model: only the names, the classes and the order round the story count, the shapes are made up."""
    recorded = [one for one in json.loads(path.read_text(encoding="utf-8"))["elements"] if one["type"] in KINDS]
    walls = defaultdict(list)
    for one in recorded:
        if one["type"] == "Wall":
            walls[one["story"]].append(one)
    owners = {}
    for story, holding in walls.items():
        doors = [one for one in recorded if one["type"] == "Door" and one["story"] == story]
        owners |= {door["guid"]: wall for door, wall in zip(doors, holding, strict=False)}
    placed = {wall["guid"]: door_place for door_place, wall in _places_of_owners(recorded, owners)}
    return {one["guid"]: _element(one, owners, placed) for one in recorded}


def _places_of_owners(recorded: list[dict], owners: dict[str, dict]) -> list[tuple[int, dict]]:
    return [(_place(one), owners[one["guid"]]) for one in recorded if one["guid"] in owners]


def _place(one: dict) -> int:
    return one["values"]["Place_Clockwise"]


def _element(one: dict, owners: dict[str, dict], placed: dict[str, int]) -> Element:
    values = one["values"]
    angle = math.radians(placed.get(one["guid"], _place(one)))
    return Element(
        guid=one["guid"],
        kind=one["type"],
        element_id=one["elementId"],
        story=one["story"],
        layer=LAYER_INDEX[values["ModelView_LayerName"]],
        details=_details(one, owners, (RADIUS * math.sin(angle), RADIUS * math.cos(angle))),
        values={STORED[key]: value for key, value in values.items() if key in STORED},
    )


def _details(one: dict, owners: dict[str, dict], middle: tuple[float, float]) -> dict:
    (x, y), values, level = middle, one["values"], LEVEL[one["story"]]
    if one["type"] == "Door":
        return opening_details(owners[one["guid"]]["guid"], HALF, 0.9, 2.1, 0.0, "Tür 29")
    if one["type"] == "Zone":
        category = attribute_guid("ZoneCategory", values["Zone_ZoneCategoryName"])
        corners = ((-HALF, -HALF), (HALF, -HALF), (HALF, HALF), (-HALF, HALF))
        outline = [{"x": x + right, "y": y + up} for right, up in corners]
        room = zone_details(values["Zone_ZoneName"], values["Zone_ZoneNumber"], outline, level)
        return room | {"categoryAttributeId": {"guid": category}}
    composite = values.get("Construction_CompositeName")
    wall = wall_details((x - HALF, y, x + HALF, y), level, 2.75, values.get("General_Thickness", 0.38))
    return wall | ({"compositeId": {"guid": attribute_guid("Composite", composite)}} if composite else {})
