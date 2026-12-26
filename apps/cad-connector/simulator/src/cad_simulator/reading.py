from collections import Counter
from collections.abc import Callable, Iterable

from cad_simulator import composites, properties
from cad_simulator.archicad import FLOOR_PLAN, MODEL_3D, Archicad, ArchicadQuit, CommandError
from cad_simulator.attributes import (
    ATTRIBUTES,
    LAYERS,
    attribute_guid,
)
from cad_simulator.building import STORIES, Element
from cad_simulator.properties import (
    CALCULATION_UNITS,
    NOT_AVAILABLE,
    NOT_EVALUATED,
    NUMERIC,
    PROPERTIES,
    UNDEFINED,
    WITHOUT_VALUE,
    Property,
)

BY_GUID = {one.guid: one for one in PROPERTIES}
STORY_NAMES = {one.index: one.name for one in STORIES}
CANNOT_EVALUATE = -2130312908
COMPARISONS: dict[str, Callable] = {
    "equals": lambda actual, expected: actual == expected,
    "notEquals": lambda actual, expected: actual != expected,
    "contains": lambda actual, expected: str(expected) in str(actual),
    "greaterThan": lambda actual, expected: actual > expected,
    "lessThan": lambda actual, expected: actual < expected,
    "greaterOrEqual": lambda actual, expected: actual >= expected,
    "lessOrEqual": lambda actual, expected: actual <= expected,
}
FIELDS: dict[str, Callable[[Element], str]] = {
    "ElementID": lambda one: one.element_id,
    "ElementType": lambda one: one.kind,
    "Layer": lambda one: LAYERS[one.layer],
    "Story": lambda one: STORY_NAMES.get(one.story, str(one.story)),
    "RenovationStatus": lambda one: "New",
}
STATES: dict[str, Callable[[object], bool]] = {
    "hasValue": lambda value: value not in WITHOUT_VALUE,
    "hasAnyValue": lambda value: value not in WITHOUT_VALUE,
    "isUndefined": lambda value: value is UNDEFINED,
    "isUserUndefined": lambda value: value is UNDEFINED,
    "isNotAvailable": lambda value: value is NOT_AVAILABLE,
}


def element_ids(guids: Iterable[str]) -> list[dict]:
    return [{"elementId": {"guid": guid}} for guid in guids]


def given_guids(items: list[dict]) -> list[str]:
    return [one["elementId"]["guid"].upper() for one in items]


def property_for(guid: str) -> Property:
    found = BY_GUID.get(guid.upper())
    if found is None:
        raise CommandError("The property does not exist.")
    return found


def _criterion(given: dict) -> Callable[[Element], bool]:
    prop = property_for(given["propertyId"]["guid"])
    operator = given.get("operator", "equals")
    if operator in STATES:
        return lambda one: STATES[operator](prop.read(one))
    compare = COMPARISONS[operator]
    if prop.kind in NUMERIC and operator != "contains":
        expected = round(float(given["value"]), 6)
        return lambda one: _has_value(prop, one) and compare(round(prop.read(one), 6), expected)
    if operator not in ("equals", "notEquals", "contains"):
        raise CommandError(f"operator '{operator}' needs a number, integer, length, area, volume or angle property.")
    text = given["value"].lower()
    return lambda one: _has_value(prop, one) and compare(properties.display_text(prop, prop.read(one)).lower(), text)


def _has_value(prop: Property, element: Element) -> bool:
    return STATES["hasValue"](prop.read(element))


def _is_listed(databases: list[dict] | None) -> bool:
    return databases is None or databases[0]["databaseId"]["guid"].upper() in (FLOOR_PLAN, MODEL_3D)


def _listed(archicad: Archicad, given: dict) -> list[Element]:
    if "elements" in given:
        guids = given_guids(given["elements"])
        found = [archicad.elements[guid] for guid in guids if guid in archicad.elements]
    else:
        listed = _is_listed(given.get("databases"))
        on_plan = [one for one in archicad.elements.values() if one.window not in archicad.windows]
        found = [one for one in on_plan if listed and not one.former]
    chosen = given.get("filter", {})
    if types := chosen.get("types"):
        found = [one for one in found if one.kind in types]
    if stories := chosen.get("floorIndices"):
        found = [one for one in found if one.story in stories]
    if layers := chosen.get("layerIndices"):
        found = [one for one in found if one.layer in layers]
    for test in [_criterion(one) for one in given.get("propertyCriteria", [])]:
        found = [one for one in found if test(one)]
    return found


def element_table(archicad: Archicad, given: dict) -> dict:
    header, cells = ["guid"], [lambda one: one.guid]
    for column in given["columns"]:
        name, cell = _column(column)
        header.append(name)
        cells.append(cell)
    found = _listed(archicad, given)
    offset, limit = given.get("offset", 0), given.get("limit", 500)
    page = found[offset : offset + limit]
    answer = {
        "columns": header,
        "rows": [[cell(one) for cell in cells] for one in page],
        "totalRowCount": len(found),
    }
    if offset + len(page) < len(found):
        answer["nextOffset"] = offset + len(page)
    if "databases" in given and "elements" not in given:
        answer["executionResultForDatabases"] = [{"success": True} for _ in given["databases"]]
    return answer


def _column(column: dict) -> tuple[str, Callable[[Element], str]]:
    if "field" in column:
        return column["field"], FIELDS[column["field"]]
    prop = property_for(column["propertyId"]["guid"])
    return prop.name, lambda one: properties.display_text(prop, prop.read(one))


NO_LAYER = "00000000-0000-0000-0000-000000000000"


def model_summary(archicad: Archicad, given: dict) -> dict:
    found = _listed(archicad, given)
    types, stories = Counter(one.kind for one in found), Counter(one.story for one in found)
    layers = Counter(one.layer for one in found)
    return {
        "elementCount": len(found),
        "byType": [{"elementType": kind, "count": count} for kind, count in types.items()],
        "byStory": [
            {"floorIndex": index, "storyName": STORY_NAMES[index], "count": count} for index, count in stories.items()
        ],
        "byLayer": [
            {"attributeId": {"guid": attribute_guid("Layer", one)}, "name": LAYERS[one], "count": count}
            for one, count in layers.items()
        ]
        + [{"attributeId": {"guid": NO_LAYER}, "count": 3}],
        "byRenovationStatus": [{"renovationStatus": "New", "count": len(found)}] if found else [],
    }


def typed_property_values(archicad: Archicad, given: dict) -> dict:
    wanted = [BY_GUID.get(one["propertyId"]["guid"].upper()) for one in given["properties"]]
    answers = []
    for guid in given_guids(given["elements"]):
        if guid not in archicad.elements:
            answers.append(CommandError("The element does not exist in the project.").as_item())
            continue
        element = archicad.elements[guid]
        answers.append({"propertyValues": [_typed(element, prop) for prop in wanted]})
    return {"propertyValuesForElements": answers}


def _typed(element: Element, prop: Property | None) -> dict:
    if prop is None:
        return CommandError("The property is not found.").as_item()
    if prop.read(element) is NOT_EVALUATED:
        return CommandError("The property could not be evaluated for the element.", CANNOT_EVALUATE).as_item()
    return {"propertyValue": properties.typed_value(prop, prop.read(element)), "isDefault": prop.is_default(element)}


def details_of_elements(archicad: Archicad, given: dict) -> dict:
    guids = given_guids(given["elements"]) if "elements" in given else [one.guid for one in _listed(archicad, given)]
    fields = given.get("fields")
    return {"detailsOfElements": [_details(archicad, guid, fields) for guid in guids]}


def _details(archicad: Archicad, guid: str, fields: list[str] | None) -> dict:
    try:
        element = archicad.element(guid)
    except CommandError as error:
        return error.as_item()
    everything = {
        "elementId": {"guid": element.guid},
        "type": element.kind,
        "id": element.element_id,
        "floorIndex": element.story,
        "layerIndex": element.layer,
        "drawIndex": 7,
        "details": dict(element.details),
    }
    if element.former and (fields is None or "details" in fields):
        archicad.quit()
        raise ArchicadQuit("GetDetailsOfElements")
    if fields is None:
        return everything
    return {key: value for key, value in everything.items() if key in fields}


def bounding_boxes(archicad: Archicad, given: dict) -> dict:
    return {"boundingBoxes2D": [_box(archicad, guid) for guid in given_guids(given["elements"])]}


def _box(archicad: Archicad, guid: str) -> dict:
    try:
        element = archicad.element(guid)
    except CommandError as error:
        return error.as_item()
    corners = element.corners if element.kind not in ("Door", "Window") else [place_in_wall(archicad, element)]
    across, up = [one["x"] for one in corners], [one["y"] for one in corners]
    return {"boundingBox2D": {"xMin": min(across), "xMax": max(across), "yMin": min(up), "yMax": max(up)}}


def solid_boxes(archicad: Archicad, given: dict) -> dict:
    return {"boundingBoxes3D": [_solid_box(archicad, guid) for guid in given_guids(given["elements"])]}


def _solid_box(archicad: Archicad, guid: str) -> dict:
    flat = _box(archicad, guid)
    if "boundingBox2D" not in flat:
        return flat
    floor = next(one.level for one in STORIES if one.index == archicad.element(guid).story)
    return {"boundingBox3D": {**flat["boundingBox2D"], "zMin": floor, "zMax": floor + 2.5}}


def place_in_wall(archicad: Archicad, opening: Element) -> dict:
    wall = archicad.element(opening.details["ownerElementId"]["guid"])
    begin, end = wall.corners
    share = opening.details["centerOffset"] / wall.length
    return {axis: begin[axis] + (end[axis] - begin[axis]) * share for axis in ("x", "y")}


def elements_by_type(archicad: Archicad, given: dict) -> dict:
    found = _listed(archicad, {"filter": {"types": [given["elementType"]]}})
    return {"elements": element_ids(one.guid for one in found)}


def elements_by_criteria(archicad: Archicad, given: dict) -> dict:
    found = [one for one in _listed(archicad, {"filter": {"types": given["types"]}}) if not one.hidden]
    return {"count": len(found), "elements": element_ids(one.guid for one in found[: given.get("limit")])}


def elements_by_ifc_ids(archicad: Archicad, given: dict) -> dict:
    by_ifc_id = {one.ifc_global_id: one.guid for one in archicad.elements.values()}
    return {
        "elementsByIFCIds": [
            {"ifcId": one, "elements": element_ids([by_ifc_id[one]] if one in by_ifc_id else [])}
            for one in given["ifcIds"]
        ]
    }


def attributes_by_type(archicad: Archicad, given: dict) -> dict:
    kind = given["attributeType"]
    return {
        "attributes": [
            {
                "attributeId": {"guid": guid},
                "index": index,
                "name": name,
                "folderPath": [],
                "modificationTime": 1746691197,
            }
            for guid, (index, name) in _attributes(archicad, kind).items()
        ]
    }


def _attributes(archicad: Archicad, kind: str) -> dict[str, tuple[int, str]]:
    if kind == "Composite":
        return composites.listed(archicad)
    return {attribute_guid(kind, index): (index, name) for index, name in ATTRIBUTES.get(kind, {}).items()}


def connected_elements(archicad: Archicad, given: dict) -> dict:
    kind = given["connectedElementType"]
    hosted: dict[str, list[str]] = {guid: [] for guid in given_guids(given["elements"])}
    for one in archicad.elements.values():
        host = one.details.get("ownerElementId", {}).get("guid")
        if one.kind == kind and host in hosted:
            hosted[host].append(one.guid)
    return {"connectedElements": [{"elements": element_ids(guids)} for guids in hosted.values()]}


def stories(archicad: Archicad, given: dict) -> dict:
    return {
        "firstStory": STORIES[0].index,
        "lastStory": STORIES[-1].index,
        "actStory": archicad.active_story,
        "skipNullFloor": False,
        "stories": [
            {
                "index": one.index,
                "floorId": one.index + 10,
                "dispOnSections": True,
                "level": one.level,
                "height": 3.0,
                "name": one.name,
            }
            for one in STORIES
        ],
    }


def calculation_units(archicad: Archicad, given: dict) -> dict:
    return CALCULATION_UNITS


def project_info(archicad: Archicad, given: dict) -> dict:
    project = archicad.project
    if project.kind == "untitled":
        return {"isUntitled": True, "isTeamwork": False}
    return {
        "isUntitled": False,
        "isTeamwork": project.kind == "teamwork",
        "projectLocation": project.path,
        "projectPath": project.path,
        "projectName": project.name,
    }


def all_properties(archicad: Archicad, given: dict) -> dict:
    wanted = {one["propertyId"]["guid"].upper() for one in given.get("properties", [])}
    return {"properties": [properties.describe(one) for one in PROPERTIES if not wanted or one.guid in wanted]}


def property_ids_of_elements(archicad: Archicad, given: dict) -> dict:
    """The properties each element has, built-in and the office's own, as Archicad's API.GetAllPropertyIdsOfElements."""
    found = []
    for guid in given_guids(given["elements"]):
        if guid not in archicad.elements:
            found.append(CommandError("The element does not exist in the project.").as_item())
            continue
        own = [one for one in PROPERTIES if one.read(archicad.elements[guid]) is not NOT_AVAILABLE]
        ids = [{"propertyId": {"guid": one.guid}} for one in own if _of_type(one, given.get("propertyType"))]
        found.append({"propertyIdsOfElement": {"elementId": {"guid": guid}, "propertyIds": ids}})
    return {"propertyIdsOfElements": found}


def _of_type(prop: Property, wanted: str | None) -> bool:
    return wanted is None or (wanted == "BuiltIn") == (prop.built_in is not None)


def property_names(archicad: Archicad, given: dict) -> dict:
    return {"properties": [_user_id(one) for one in PROPERTIES]}


def _user_id(prop: Property) -> dict:
    if prop.built_in:
        return {"type": "BuiltIn", "nonLocalizedName": prop.built_in}
    return {"type": "UserDefined", "localizedName": [prop.group, prop.name]}


def property_ids(archicad: Archicad, given: dict) -> dict:
    known = {repr(_user_id(one)): one.guid for one in PROPERTIES}
    found = [known.get(repr(_sorted_user_id(one))) for one in given["properties"]]
    missing = CommandError("The property does not exist.").as_item()
    return {"properties": [{"propertyId": {"guid": guid}} if guid else missing for guid in found]}


def _sorted_user_id(given: dict) -> dict:
    name = "nonLocalizedName" if given["type"] == "BuiltIn" else "localizedName"
    return {"type": given["type"], name: given[name]}
