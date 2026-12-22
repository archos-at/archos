import json
import math
from collections import defaultdict
from pathlib import Path

from cad_simulator.attributes import DRAWING_LAYER, INDEX_OF, attribute_guid
from cad_simulator.building import STORIES, Element, opening_details, wall_details, zone_details
from cad_simulator.layouts import Layout
from cad_simulator.properties import PROPERTIES

KINDS = ("Wall", "Door", "Zone")
RADIUS, HALF, HALF_ROOM = 10.0, 0.05, 1.0
STORED = {one.built_in or f"{one.group}/{one.name}": one.guid for one in PROPERTIES if one.derive is None}
LEVEL = {one.index: one.level for one in STORIES}


def recorded_building(path: Path) -> dict[str, Element]:
    """A recorded model: only the names, the classes and the order round the story count, the shapes are made up."""
    recorded = _of_type(path, *KINDS)
    walls = defaultdict(list)
    for one in recorded:
        if one["type"] == "Wall":
            walls[one["story"]].append(one)
    owners = {}
    for story, holding in walls.items():
        doors = [one for one in recorded if one["type"] == "Door" and one["story"] == story]
        owners |= {door["guid"]: wall for door, wall in zip(doors, holding, strict=False)}
    placed = {wall["guid"]: door_place for door_place, wall in _places_of_owners(recorded, owners)}
    built = {one["guid"]: _element(one, owners, placed) for one in recorded}
    return built | {one["guid"]: _dimension(one) for one in _of_type(path, "Dimension")}


def recorded_layouts(path: Path) -> dict[str, Layout]:
    layouts = [(one["guid"], one["values"]) for one in _of_type(path, "Layout")]
    return {guid: Layout("Pläne", one["layoutNumber"], one["layoutName"]) for guid, one in layouts}


def _of_type(path: Path, *types: str) -> list[dict]:
    return [one for one in json.loads(path.read_text(encoding="utf-8"))["elements"] if one["type"] in types]


def _dimension(one: dict) -> Element:
    measured, shown = one["values"]["measured"], one["values"]["dimensionText"]
    typed = None if shown == measured else shown
    points = [
        {"coordinate": {"x": x, "y": 0.0}, "base": None, "offset": None, "customText": text}
        for x, text in ((0.0, None), (measured, typed))
    ]
    details = {"direction": {"x": 1.0, "y": 0.0}, "points": points}
    return Element(one["guid"], "Dimension", "", one["story"], DRAWING_LAYER, details)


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
        layer=INDEX_OF["Layer"][values["ModelView_LayerName"]],
        details=_details(one, owners, (RADIUS * math.sin(angle), RADIUS * math.cos(angle))),
        values={STORED[key]: value for key, value in values.items() if key in STORED},
    )


def _details(one: dict, owners: dict[str, dict], middle: tuple[float, float]) -> dict:
    (x, y), values, level = middle, one["values"], LEVEL[one["story"]]
    if one["type"] == "Door":
        return opening_details(owners[one["guid"]]["guid"], HALF, 0.9, 2.1, 0.0, "Tür 29")
    if one["type"] == "Zone":
        category = _attribute("ZoneCategory", values["Zone_ZoneCategoryName"])
        corners = ((-HALF_ROOM, -HALF_ROOM), (HALF_ROOM, -HALF_ROOM), (HALF_ROOM, HALF_ROOM), (-HALF_ROOM, HALF_ROOM))
        outline = [{"x": x + right, "y": y + up} for right, up in corners]
        room = zone_details(values["Zone_ZoneName"], values["Zone_ZoneNumber"], outline, level)
        return room | {"categoryAttributeId": category}
    composite = values.get("Construction_CompositeName")
    wall = wall_details((x - HALF, y, x + HALF, y), level, 2.75, values.get("General_Thickness", 0.38))
    if composite is None:
        return wall
    del wall["buildingMaterialId"]
    return wall | {"structureType": "Composite", "compositeId": _attribute("Composite", composite)}


def _attribute(kind: str, name: str) -> dict:
    return {"guid": attribute_guid(kind, INDEX_OF[kind][name])}
