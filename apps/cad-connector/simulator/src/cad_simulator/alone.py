from collections.abc import Callable
from dataclasses import replace
from uuid import uuid4

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.reading import element_ids, given_guids
from cad_simulator.writing import shift_off_centre

SUCCESS = {"success": True}
COLUMN_FIELDS = ("origin", "height", "contourPen")
DOOR_FIELDS = ("width", "height", "sillHeight", "centerOffset", "reveal", "revealDepthOffset")


def suspend_groups(archicad: Archicad, given: dict) -> dict:
    archicad.suspends_groups = given["suspendGroups"]
    return {"executionResult": SUCCESS}


def modify_columns(archicad: Archicad, given: dict) -> dict:
    return each_of(archicad, "Modify Columns", given["columnsWithDetails"], _modify_column)


def _modify_column(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    archicad.put(element.with_details(**{name: given[name] for name in COLUMN_FIELDS if name in given}))
    shift_off_centre(archicad, element.guid)
    return SUCCESS


def modify_doors(archicad: Archicad, given: dict) -> dict:
    return each_of(archicad, "Modify Doors", given["doorsWithDetails"], _modify_door)


def each_of(archicad: Archicad, name: str, items: list[dict], change: Callable[[Archicad, dict], dict]) -> dict:
    before, results = archicad.elements, []
    for one in items:
        try:
            results.append(change(archicad, one))
        except CommandError as error:
            results.append({"success": False, **error.as_item()})
    archicad.undoable(name, before)
    return {"executionResults": results}


def _modify_door(archicad: Archicad, given: dict) -> dict:
    element = archicad.element(given["elementId"]["guid"])
    if element.kind != "Door":
        raise CommandError("The element is not a door.")
    if element.hidden:
        raise CommandError("The element cannot be edited: its layer is hidden.")
    archicad.put(element.with_details(**{name: given[name] for name in DOOR_FIELDS if name in given}))
    return SUCCESS


def copy_elements(archicad: Archicad, given: dict) -> dict:
    before, copies = archicad.elements, []
    for guid in given_guids(given["elements"]):
        element = archicad.element(guid)
        made = [replace(element, guid=str(uuid4()).upper(), stamp=1) for _ in range(given.get("count", 1))]
        for one in made:
            archicad.put(one)
        copies.append({"elements": element_ids(one.guid for one in made)})
    archicad.undoable("Copy Elements", before)
    return {"copies": copies}


def split_elements(archicad: Archicad, given: dict) -> dict:
    before, results = archicad.elements, []
    for guid in given_guids(given["elements"]):
        try:
            results.append(_split(archicad, guid, given["line"]))
        except CommandError as error:
            results.append(error.as_item())
    archicad.undoable("Split Elements", before)
    return {"results": results}


def _split(archicad: Archicad, guid: str, line: dict) -> dict:
    element = archicad.element_here(guid)
    begin, end = element.details["begCoordinate"], element.details["endCoordinate"]
    share = _crossing(begin, end, line["begin"], line["end"])
    if share is None:
        return {"notCut": True}
    cut = {axis: begin[axis] + (end[axis] - begin[axis]) * share for axis in "xy"}
    other = replace(element.with_details(begCoordinate=cut), guid=str(uuid4()).upper(), stamp=1)
    openings = [one for one in archicad.elements.values() if one.details.get("ownerElementId") == {"guid": guid}]
    archicad.put(element.with_details(endCoordinate=cut))
    archicad.put(other)
    kept = element.length * share
    for one in (one for one in openings if one.details["centerOffset"] > kept):
        archicad.remove_all({one.guid})
        moved = {"ownerElementId": {"guid": other.guid}, "centerOffset": one.details["centerOffset"] - kept}
        archicad.put(replace(one.with_details(**moved), guid=str(uuid4()).upper(), stamp=1))
    return {"elements": element_ids((guid, other.guid))}


def _crossing(begin: dict, end: dict, first: dict, second: dict) -> float | None:
    """How far along from its begin a line is crossed by the endless line through two points."""
    across, along = (second["y"] - first["y"], first["x"] - second["x"]), (end["x"] - begin["x"], end["y"] - begin["y"])
    slope = across[0] * along[0] + across[1] * along[1]
    away = across[0] * (first["x"] - begin["x"]) + across[1] * (first["y"] - begin["y"])
    return away / slope if slope and 0 < away / slope < 1 else None


def set_project_info(archicad: Archicad, given: dict) -> dict:
    archicad.project_info[given["projectInfoId"]] = given["projectInfoValue"]
    return {}


def save_project(archicad: Archicad, given: dict) -> dict:
    if archicad.project.kind == "untitled":
        return {"success": False, **CommandError("Failed to save the project (APIERR_READONLY).").as_item()}
    archicad.saves.append(given.get("projectPath", archicad.project.path))
    return SUCCESS


def create_view_folder(archicad: Archicad, given: dict) -> dict:
    guid = str(uuid4()).upper()
    archicad.view_folders[guid] = given["folderParameters"]["name"]
    return {"createdFolderNavigatorItemId": {"guid": guid}}


def activate_layers(archicad: Archicad, given: dict) -> dict:
    archicad.layer_combination = given["attributeId"]["guid"]
    return SUCCESS
