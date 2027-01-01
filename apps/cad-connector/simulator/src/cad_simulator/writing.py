import math
from collections.abc import Sequence
from dataclasses import replace
from uuid import uuid4

from cad_simulator import composites, properties
from cad_simulator.archicad import BAD_PARAMETERS, Archicad, CommandError, WallTool
from cad_simulator.attributes import (
    ATTRIBUTES,
    BRICK,
    LAYERS,
    OPENING_LAYER,
    PROFILE_SIZE,
    WALL_LAYER,
    attribute_guid,
)
from cad_simulator.building import (
    STORIES,
    Element,
    Story,
    offset_from_outside,
    opening_details,
    wall_details,
)
from cad_simulator.properties import NOT_AVAILABLE, UNDEFINED
from cad_simulator.reading import element_ids, given_guids, property_for

SUCCESS = {"success": True}
ANCHOR_OFF_CENTRE = {"x": 0.2, "y": -0.1}
READ_ONLY = -2130312312
WALL_FIELDS = ("begCoordinate", "endCoordinate", "height", "bottomOffset", "offset", "compositeId")
WALL_STRUCTURES = (
    ("Composite", "compositeId", "Composite"),
    ("Profile", "profileId", "Profile"),
    ("Basic", "buildingMaterialId", "BuildingMaterial"),
)
WALL_FAVORITES = {"Innenwand 12": WallTool("Basic", BRICK, 0.12, 2.75)}
ZONE_FIELDS = ("name", "numberStr", "categoryAttributeId", "height")
IN_THE_DETAILS = {
    "Zone_ZoneName": "name",
    "Zone_ZoneNumber": "numberStr",
    "WindowDoor_SillHeightFromAnchor": "sillHeight",
}


def _attempt(change, archicad: Archicad, given: dict) -> dict:
    try:
        return change(archicad, given)
    except CommandError as error:
        return {"success": False, **error.as_item()}


def _item(create, archicad: Archicad, given: dict) -> dict:
    try:
        return create(archicad, given)
    except CommandError as error:
        return error.as_item()


def set_property_values(archicad: Archicad, given: dict) -> dict:
    if given.get("dryRun"):
        return {
            "dryRun": True,
            "executionResults": [_attempt(_would_set, archicad, one) for one in given["elementPropertyValues"]],
        }
    before = archicad.elements
    results = [_attempt(_set_value, archicad, one) for one in given["elementPropertyValues"]]
    archicad.undoable("SetPropertyValuesOfElementsCommand", before)
    return {"executionResults": results}


def _would_set(archicad: Archicad, given: dict) -> dict:
    """Measured on Archicad 30, Tapir 3 (2026-12): `oldValue` is the value after the batch's earlier steps, as text."""
    element = archicad.element(given["elementId"]["guid"])
    prop = _writable(element, given)
    if given.get("valueStatus", "Value") != "Value":
        return SUCCESS
    try:
        value = properties.parse_text(prop, given["propertyValue"]["value"])
    except ValueError as error:
        raise CommandError(f"Failed to set property value for element: {error}") from error
    shown = {
        "oldValue": properties.display_text(prop, prop.read(element)),
        "newValue": properties.display_text(prop, value),
    }
    return {"success": True, "wouldChange": shown}


def _writable(element: Element, given: dict) -> properties.Property:
    prop = property_for(given["propertyId"]["guid"])
    if not prop.editable or prop.read(element) is NOT_AVAILABLE:
        raise CommandError("Property value is read-only for element", READ_ONLY)
    return prop


def _set_value(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    prop = _writable(element, given)
    if given.get("valueStatus", "Value") == "Default":
        archicad.put(element.without_value(prop.guid))
        return SUCCESS
    if given.get("valueStatus") == "UserUndefined":
        archicad.put(element.with_value(prop.guid, UNDEFINED))
        return SUCCESS
    try:
        value = properties.parse_text(prop, given["propertyValue"]["value"])
    except ValueError as error:
        raise CommandError(f"Failed to set property value for element: {error}") from error
    if prop.built_in in IN_THE_DETAILS:
        archicad.put(element.with_details(**{IN_THE_DETAILS[prop.built_in]: value}))
        return SUCCESS
    is_name = prop.built_in == "General_ElementID"
    archicad.put(_renamed(element, value) if is_name else element.with_value(prop.guid, value))
    return SUCCESS


def _renamed(element: Element, name: str) -> Element:
    return replace(element, element_id=name, stamp=element.stamp + 1)


def move_elements(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_move, archicad, one) for one in given["elementsWithMoveVectors"]]
    archicad.undoable("Move Elements", before)
    return {"executionResults": results}


def _move(archicad: Archicad, given: dict) -> dict:
    guid = given["elementId"]["guid"].upper()
    if not (given.get("copy") or archicad.suspends_groups):
        for other in {one for group in archicad.groups if guid in group for one in group} - {guid}:
            _move_alone(archicad, {**given, "elementId": {"guid": other}})
    return _move_alone(archicad, given)


def _move_alone(archicad: Archicad, given: dict) -> dict:
    element = archicad.element_here(given["elementId"]["guid"])
    vector = given["moveVector"]
    if element.hidden:
        raise CommandError("The element cannot be edited: its layer is hidden.")
    moved: dict = {}
    for name in ("begCoordinate", "endCoordinate", "stampPosition", "origin"):
        if name in element.details:
            moved[name] = _shifted(element.details[name], vector)
    for name in {"polygonOutline", "coordinates"} & element.details.keys():
        moved[name] = [_shifted(one, vector) for one in element.details[name]]
    if "zCoordinate" in element.details:
        moved["zCoordinate"] = element.details["zCoordinate"] + vector["z"]
    if "centerOffset" in element.details:
        moved["centerOffset"] = element.details["centerOffset"] + vector["x"]
    changed = element.with_details(**moved)
    archicad.put(replace(changed, guid=str(uuid4()).upper(), stamp=1) if given.get("copy") else changed)
    return SUCCESS


def rotate_elements(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_rotate, archicad, one) for one in given["elementsWithRotations"]]
    archicad.undoable("Rotate Elements", before)
    return {"executionResults": results}


def _rotate(archicad: Archicad, given: dict) -> dict:
    element, turn = archicad.element(given["elementId"]["guid"]), given["rotation"]
    origin = turn["origin"]
    begin, end = (
        math.atan2(turn[name]["y"] - origin["y"], turn[name]["x"] - origin["x"]) for name in ("beginPoint", "endPoint")
    )
    cos, sin = math.cos(end - begin), math.sin(end - begin)

    def turned(point: dict) -> dict:
        x, y = point["x"] - origin["x"], point["y"] - origin["y"]
        return {"x": origin["x"] + x * cos - y * sin, "y": origin["y"] + x * sin + y * cos}

    names = [name for name in ("begCoordinate", "endCoordinate", "stampPosition") if name in element.details]
    archicad.put(element.with_details(**{name: turned(element.details[name]) for name in names}))
    return SUCCESS


def _shifted(point: dict, vector: dict) -> dict:
    return {"x": point["x"] + vector["x"], "y": point["y"] + vector["y"]}


def delete_elements(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    guids = given_guids(given["elements"])
    results = [_attempt(_check_deletable, archicad, {"guid": guid}) for guid in guids]
    if given.get("dryRun"):
        would = [{**one, "wouldDelete": True} if one["success"] else one for one in results]
        return {"dryRun": True, "executionResults": would}
    gone = {guid for guid, result in zip(guids, results, strict=True) if result["success"]}
    dependent = {
        one.guid for one in before.values() if one.details.get("ownerElementId", {}).get("guid") in gone
    } - gone
    archicad.remove_all(gone | dependent)
    archicad.undoable("Delete Elements", before)
    answer: dict = {"executionResults": results}
    if dependent:
        answer["deletedDependentElements"] = element_ids(sorted(dependent))
    return answer


def _check_deletable(archicad: Archicad, given: dict) -> dict:
    if archicad.element(given["guid"]).hidden:
        raise CommandError("The element cannot be deleted: its layer is hidden.")
    return SUCCESS


def create_walls(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    created = [_item(_create_wall, archicad, one) for one in given["wallsData"]]
    archicad.undoable("Create Walls", before)
    return {"elements": created}


def _home_story(given: dict) -> Story:
    below = [one for one in STORIES if one.level <= given.get("zCoordinate", 0.0)]
    by_height = below[-1] if below else STORIES[0]
    return next((one for one in STORIES if one.index == given.get("floorIndex")), by_height)


def _wall_structure(archicad: Archicad, given: dict) -> tuple[str, str]:
    """The attribute a new wall is built from: the one named, or the tool's."""
    for structure, field, _ in WALL_STRUCTURES:
        if field in given:
            return structure, given[field]["guid"].upper()
    tool = _wall_settings(archicad, given)
    structure = given.get("structureType", tool.structure)
    kind = next(kind for one, _, kind in WALL_STRUCTURES if one == structure)
    return structure, attribute_guid(kind, tool.attribute)


def _wall_size(archicad: Archicad, given: dict) -> tuple[float, float]:
    tool = _wall_settings(archicad, given)
    structure, guid = _wall_structure(archicad, given)
    if structure == "Profile":
        thickness, height = PROFILE_SIZE[_attribute_index("Profile", guid)]
        return height, thickness
    height = given.get("height", tool.height)
    if structure == "Composite":
        return height, composites.of(archicad, guid)["totalThickness"]
    return height, given.get("thickness", tool.thickness)


def _wall_settings(archicad: Archicad, given: dict) -> WallTool:
    name = given.get("favoriteName")
    if name is None:
        return archicad.wall_tool
    if name not in WALL_FAVORITES:
        raise CommandError(f"There is no favorite {name}.")
    return WALL_FAVORITES[name]


def _built(details: dict, archicad: Archicad, given: dict) -> dict:
    structure, guid = _wall_structure(archicad, given)
    field, kind = next((field, kind) for one, field, kind in WALL_STRUCTURES if one == structure)
    if structure != "Composite":
        _attribute_index(kind, guid)
    del details["buildingMaterialId"]
    profile = {"profileType": "Poly"} if structure == "Profile" else {}
    return details | profile | {"structureType": structure, field: {"guid": guid}}


def _create_wall(archicad: Archicad, given: dict) -> dict:
    if "begCoordinate" not in given or "endCoordinate" not in given:
        return CommandError("begCoordinate and endCoordinate are needed.", BAD_PARAMETERS).as_item()
    begin, end = given["begCoordinate"], given["endCoordinate"]
    if begin == end:
        return CommandError("The wall has no length.").as_item()
    story = _home_story(given)
    line = (begin["x"], begin["y"], end["x"], end["y"])
    level = given.get("zCoordinate", story.level)
    details = _built(wall_details(line, level, *_wall_size(archicad, given)), archicad, given)
    number = sum(one.kind == "Wall" for one in archicad.elements.values()) + 1
    wall = Element(
        str(uuid4()).upper(),
        "Wall",
        given.get("id", f"W-{number:03d}"),
        story.index,
        given.get("layerIndex", WALL_LAYER),
        details,
        _composite_named(archicad, details),
    )
    archicad.put(wall)
    return {"elementId": {"guid": wall.guid}}


def _composite_named(archicad: Archicad, details: dict) -> dict:
    if "compositeId" not in details:
        return {}
    return {properties.MADE_NAME: composites.of(archicad, details["compositeId"]["guid"])["name"]}


def modify_walls(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_modify_wall, archicad, one) for one in given["wallsWithDetails"]]
    archicad.undoable("Modify Walls", before)
    return {"executionResults": results}


def _modify_wall(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    if element.kind != "Wall":
        raise CommandError("The element is not a wall.")
    changes = {name: given[name] for name in WALL_FIELDS if name in given}
    skins: Sequence[tuple[bool, float]] = ()
    thickness = given.get("thickness")
    if "compositeId" in given:
        skins = composites.skins_of(archicad, given["compositeId"]["guid"])
        thickness = round(sum(one for _, one in skins), 6)
    if thickness is not None:
        outside = offset_from_outside(element.details["referenceLineLocation"], thickness, skins)
        changes |= {"begThickness": thickness, "endThickness": thickness, "offsetFromOutside": outside}
    archicad.put(_restructured(archicad, element, given).with_details(**changes))
    return SUCCESS


def _attribute_index(kind: str, guid: str) -> int:
    for index in ATTRIBUTES[kind]:
        if attribute_guid(kind, index) == guid:
            return index
    raise CommandError(f"The {kind} does not exist.")


def _restructured(archicad: Archicad, element: Element, given: dict) -> Element:
    if "compositeId" not in given:
        return element
    details = {key: value for key, value in element.details.items() if key != "buildingMaterialId"}
    details |= {"structureType": "Composite", "compositeId": given["compositeId"]}
    return replace(element, details=details, values={**element.values, **_composite_named(archicad, details)})


def modify_slabs(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_modify_slab, archicad, one) for one in given["slabsWithDetails"]]
    archicad.undoable("Modify Slabs", before)
    return {"executionResults": results}


def _modify_slab(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    changes = {name: given[name] for name in ("thickness", "polygonOutline") if name in given}
    archicad.put(_restructured(archicad, element, given).with_details(**changes))
    return SUCCESS


def modify_zones(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_modify_zone, archicad, one) for one in given["zonesWithDetails"]]
    archicad.undoable("Modify Zones", before)
    return {"executionResults": results}


def _modify_zone(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    if element.kind != "Zone":
        raise CommandError("The element is not a zone.")
    changes = {name: given[name] for name in ZONE_FIELDS if name in given}
    if geometry := given.get("geometry"):
        if element.details.get("isManual") is False:
            raise CommandError("The polygon of an automatic zone is computed from its boundaries.")
        archicad.areas_kept.setdefault(element.guid, element.area)
        changes |= {"polygonOutline": geometry["polygonCoordinates"], "holes": geometry.get("holes", [])}
    archicad.put(element.with_details(**changes))
    return SUCCESS


def set_details(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_set_details, archicad, one) for one in given["elementsWithDetails"]]
    archicad.undoable("SetDetailsOfElementsCommand", before)
    return {"executionResults": results}


def _set_details(archicad: Archicad, given: dict) -> dict:
    element, details = archicad.element(given["elementId"]["guid"]), given["details"]
    layer = details.get("layerIndex", element.layer)
    if layer not in LAYERS:
        raise CommandError("The layer does not exist.")
    changed = replace(
        element,
        layer=layer,
        story=details.get("floorIndex", element.story),
        element_id=details.get("id", element.element_id),
    )
    archicad.put(changed.with_details(**details.get("typeSpecificDetails", {})))
    shift_off_centre(archicad, element.guid)
    return SUCCESS


def shift_off_centre(archicad: Archicad, guid: str) -> None:
    """The add-on reads the centre of a column and writes it back as its anchor point."""
    column = archicad.element(guid)
    if column.kind == "Column" and column.details["coreAnchor"] != "Center":
        archicad.put(column.with_details(origin=_shifted(column.details["origin"], ANCHOR_OFF_CENTRE)))


def create_doors(archicad: Archicad, given: dict) -> dict:
    return _create_openings(archicad, given["doorsData"], "Door", "Tür 29")


def create_windows(archicad: Archicad, given: dict) -> dict:
    return _create_openings(archicad, given["windowsData"], "Window", "Fenster 29")


def _create_openings(archicad: Archicad, items: list[dict], kind: str, part: str) -> dict:
    before, created = archicad.elements, []
    for given in items:
        owner = archicad.element(given["ownerWallId"]["guid"])
        size = (given.get("width", 0.9), given.get("height", 2.1), given.get("sillHeight", 0.0))
        details = opening_details(owner.guid, given["centerOffset"], *size, part)
        guid = str(uuid4()).upper()
        name = given.get("id", f"{kind[0]}-neu")
        archicad.put(Element(guid, kind, name, owner.story, OPENING_LAYER, details))
        created.append({"elementId": {"guid": guid}})
    archicad.undoable(f"Create {kind}s", before)
    return {"elements": created}


def create_hatches(archicad: Archicad, given: dict) -> dict:
    before, created = archicad.elements, []
    for one in given["hatchesData"]:
        guid = str(uuid4()).upper()
        details = {"error": "Not yet supported element type"}
        archicad.put(Element(guid, "Hatch", one.get("id", ""), one.get("floorInd", 0), WALL_LAYER, details))
        created.append({"elementId": {"guid": guid}})
    archicad.undoable("Create Hatches", before)
    return {"elements": created}
