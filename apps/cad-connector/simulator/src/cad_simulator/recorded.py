import json
from pathlib import Path

from cad_simulator.attributes import LAYERS, attribute_guid
from cad_simulator.building import STORIES, Element, opening_details, wall_details, zone_details
from cad_simulator.properties import PROPERTIES

LINE = (0.0, 0.0, 5.0, 0.0)
OUTLINE = [{"x": 0.0, "y": 0.0}, {"x": 4.0, "y": 0.0}, {"x": 4.0, "y": 3.0}, {"x": 0.0, "y": 3.0}]
KINDS = ("Wall", "Door", "Zone")
LAYER_INDEX = {name: index for index, name in LAYERS.items()}
STORED = {one.built_in: one.guid for one in PROPERTIES if one.built_in and one.derive is None}
LEVEL = {one.index: one.level for one in STORIES}


def recorded_building(path: Path) -> dict[str, Element]:
    """The elements of a recorded model. It holds what they are called and classified as; their shapes are made up."""
    recorded = [one for one in json.loads(path.read_text(encoding="utf-8"))["elements"] if one["type"] in KINDS]
    walls = {one["story"]: one["guid"] for one in reversed(recorded) if one["type"] == "Wall"}
    return {one["guid"]: _element(one, walls) for one in recorded}


def _element(one: dict, walls: dict[int, str]) -> Element:
    values = one["values"]
    return Element(
        guid=one["guid"],
        kind=one["type"],
        element_id=one["elementId"],
        story=one["story"],
        layer=LAYER_INDEX[values["ModelView_LayerName"]],
        details=_details(one, walls),
        values={STORED[key]: value for key, value in values.items() if key in STORED},
    )


def _details(one: dict, walls: dict[int, str]) -> dict:
    values, level = one["values"], LEVEL[one["story"]]
    if one["type"] == "Door":
        return opening_details(walls[one["story"]], 1.0, 0.9, 2.1, 0.0, "Tür 29")
    if one["type"] == "Zone":
        category = attribute_guid("ZoneCategory", values["Zone_ZoneCategoryName"])
        room = zone_details(values["Zone_ZoneName"], values["Zone_ZoneNumber"], OUTLINE, level)
        return room | {"categoryAttributeId": {"guid": category}}
    composite = values.get("Construction_CompositeName")
    wall = wall_details(LINE, level, 2.75, values.get("General_Thickness", 0.38))
    return wall | ({"compositeId": {"guid": attribute_guid("Composite", composite)}} if composite else {})
