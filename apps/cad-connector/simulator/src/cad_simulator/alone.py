from collections.abc import Callable
from dataclasses import replace
from uuid import uuid4

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.reading import element_ids, given_guids

SUCCESS = {"success": True}
DOOR_FIELDS = ("width", "height", "sillHeight", "centerOffset", "reveal", "revealDepthOffset")
FRAME, ANGLE = "gs_frame_thk", "gs_open_angle"
GDL_DEFAULTS = {FRAME: 0.05, ANGLE: 90.0}
WIDTH = "A"


def modify_doors(archicad: Archicad, given: dict) -> dict:
    return _each(archicad, "Modify Doors", given["doorsWithDetails"], _modify_door)


def _each(archicad: Archicad, name: str, items: list[dict], change: Callable[[Archicad, dict], dict]) -> dict:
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


def set_gdl_parameters(archicad: Archicad, given: dict) -> dict:
    if given.get("dryRun"):
        results = [_would_change(archicad, one) for one in given["elementsWithGDLParameters"]]
        return {"dryRun": True, "executionResults": results}
    return _each(archicad, "Set GDL Parameters", given["elementsWithGDLParameters"], _set_parameters)


def _parameters(archicad: Archicad, guid: str) -> dict[str, float]:
    element = archicad.element(guid)
    return GDL_DEFAULTS | {WIDTH: element.details["width"]} | dict(archicad.gdl_parameters.get(element.guid, {}))


def _would_change(archicad: Archicad, given: dict) -> dict:
    guid, wanted = given["elementId"]["guid"], {one["name"]: one["value"] for one in given["gdlParameters"]}
    try:
        now = _parameters(archicad, guid)
    except CommandError as error:
        return {"success": False, **error.as_item()}
    if unknown := wanted.keys() - now.keys():
        return {"success": False, **CommandError(f"The element has no parameter {min(unknown)}.").as_item()}
    changing = [name for name, value in wanted.items() if now[name] != value]
    old, new = ([_described(name, values[name]) for name in changing] for values in (now, wanted))
    return {"success": True, "wouldChange": {"oldValue": old, "newValue": new}}


def _described(name: str, value: float) -> dict:
    return {"name": name, "index": "", "type": "Length", "value": value}


def _set_parameters(archicad: Archicad, given: dict) -> dict:
    element, now = archicad.element(given["elementId"]["guid"]), _parameters(archicad, given["elementId"]["guid"])
    wanted = {one["name"]: one["value"] for one in given["gdlParameters"]}
    archicad.gdl_parameters[element.guid] = now | wanted
    archicad.put(element.with_details(**({"width": wanted[WIDTH]} if WIDTH in wanted else {})))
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
    return {"navigatorItemId": {"guid": guid}}


def activate_layers(archicad: Archicad, given: dict) -> dict:
    archicad.layer_combination = given["attributeId"]["guid"]
    return SUCCESS
