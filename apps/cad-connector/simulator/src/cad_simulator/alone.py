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


def set_project_info(archicad: Archicad, given: dict) -> dict:
    archicad.project_info[given["projectInfoId"]] = given["projectInfoValue"]
    return {}


def create_view_folder(archicad: Archicad, given: dict) -> dict:
    guid = str(uuid4()).upper()
    archicad.view_folders[guid] = given["folderParameters"]["name"]
    return {"createdFolderNavigatorItemId": {"guid": guid}}


def activate_layers(archicad: Archicad, given: dict) -> dict:
    archicad.layer_combination = given["attributeId"]["guid"]
    return SUCCESS
