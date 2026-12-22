from uuid import uuid4

from cad_simulator import properties
from cad_simulator.archicad import BAD_PARAMETERS, Archicad, CommandError
from cad_simulator.building import STORIES, WALL_LAYER, Element, wall_details
from cad_simulator.properties import NOT_AVAILABLE, UNDEFINED
from cad_simulator.reading import element_ids, given_guids, property_for

SUCCESS = {"success": True}
READ_ONLY = -2130312312
WALL_FIELDS = ("begCoordinate", "endCoordinate", "height", "bottomOffset", "offset", "compositeId")
ZONE_FIELDS = ("name", "numberStr", "categoryAttributeId", "height")
IN_THE_DETAILS = {"Zone_ZoneName": "name", "Zone_ZoneNumber": "numberStr"}


def _attempt(change, archicad: Archicad, given: dict) -> dict:
    try:
        return change(archicad, given)
    except CommandError as error:
        return {"success": False, **error.as_item()}


def set_property_values(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_set_value, archicad, one) for one in given["elementPropertyValues"]]
    archicad.undoable("SetPropertyValuesOfElementsCommand", before)
    return {"executionResults": results}


def _set_value(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    prop = property_for(given["propertyId"]["guid"])
    if not prop.editable or prop.read(element) is NOT_AVAILABLE:
        raise CommandError("Property value is read-only for element", READ_ONLY)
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
    return Element(
        element.guid,
        element.kind,
        name,
        element.story,
        element.layer,
        element.details,
        element.values,
        element.stamp + 1,
        element.hidden,
    )


def move_elements(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    results = [_attempt(_move, archicad, one) for one in given["elementsWithMoveVectors"]]
    archicad.undoable("Move Elements", before)
    return {"executionResults": results}


def _move(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    vector = given["moveVector"]
    if element.hidden:
        raise CommandError("The element cannot be edited: its layer is hidden.")
    moved: dict = {}
    for name in ("begCoordinate", "endCoordinate", "stampPosition"):
        if name in element.details:
            moved[name] = _shifted(element.details[name], vector)
    if "polygonOutline" in element.details:
        moved["polygonOutline"] = [_shifted(one, vector) for one in element.details["polygonOutline"]]
    if "zCoordinate" in element.details:
        moved["zCoordinate"] = element.details["zCoordinate"] + vector["z"]
    if "centerOffset" in element.details:
        moved["centerOffset"] = element.details["centerOffset"] + vector["x"]
    archicad.put(element.with_details(**moved))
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
    created = [_create_wall(archicad, one) for one in given["wallsData"]]
    archicad.undoable("Create Walls", before)
    return {"elements": created}


def _create_wall(archicad: Archicad, given: dict) -> dict:
    if "begCoordinate" not in given or "endCoordinate" not in given:
        return CommandError("begCoordinate and endCoordinate are needed.", BAD_PARAMETERS).as_item()
    begin, end = given["begCoordinate"], given["endCoordinate"]
    if begin == end:
        return CommandError("The wall has no length.").as_item()
    story = next((one for one in STORIES if one.index == given.get("floorIndex", 0)), STORIES[1])
    line = (begin["x"], begin["y"], end["x"], end["y"])
    level = given.get("zCoordinate", story.level)
    details = wall_details(line, level, given.get("height", 2.75), given.get("thickness", 0.3))
    number = sum(one.kind == "Wall" for one in archicad.elements.values()) + 1
    wall = Element(
        str(uuid4()).upper(),
        "Wall",
        given.get("id", f"W-{number:03d}"),
        story.index,
        given.get("layerIndex", WALL_LAYER),
        details,
    )
    archicad.put(wall)
    return {"elementId": {"guid": wall.guid}}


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
    if "thickness" in given:
        changes |= {"begThickness": given["thickness"], "endThickness": given["thickness"]}
    archicad.put(element.with_details(**changes))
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
    archicad.put(element.with_details(**{name: given[name] for name in ZONE_FIELDS if name in given}))
    return SUCCESS
