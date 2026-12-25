import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from cad_simulator.alone import SUCCESS, each_of
from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.attributes import WHITE_PLASTER

WIDTH, FRAME, ANGLE = "A", "gs_frame_thk", "gs_open_angle"
FRAME_SURFACE, LAST_CHANGED = "gs_frame_mat", "gs_GLOB_MODPAR_NAME"


@dataclass(frozen=True)
class Setting:
    kind: str
    title: str
    value: Any


OF_A_DOOR = {
    WIDTH: Setting("Length", "Nominalbreite", 0.8),
    FRAME: Setting("Length", "Rahmenstärke", 0.05),
    ANGLE: Setting("Angle", "Öffnungswinkel", math.pi / 2),
    FRAME_SURFACE: Setting("Material", "Türrahmen Oberflächenmaterial außen", WHITE_PLASTER),
    LAST_CHANGED: Setting("String", "", ""),
}


def read_parameters(archicad: Archicad, given: dict) -> dict:
    wanted = {one.casefold() for one in given.get("parameterNames", OF_A_DOOR)}
    return {
        "gdlParametersOfElements": [_listed(archicad, one["elementId"]["guid"], wanted) for one in given["elements"]]
    }


def _listed(archicad: Archicad, guid: str, wanted: set[str]) -> dict:
    try:
        now = _values(archicad, guid)
    except CommandError as error:
        return error.as_item()
    return {
        "parameters": [
            {
                **_described(name, value),
                "displayName": OF_A_DOOR[name].title,
                "isLocked": False,
                "flags": [] if OF_A_DOOR[name].title else ["Hidden"],
            }
            for name, value in now.items()
            if name.casefold() in wanted
        ]
    }


def set_parameters(archicad: Archicad, given: dict) -> dict:
    if given.get("dryRun"):
        results = [_would_change(archicad, one) for one in given["elementsWithGDLParameters"]]
        return {"dryRun": True, "executionResults": results}
    return each_of(archicad, "Set GDL Parameters", given["elementsWithGDLParameters"], _set)


def _values(archicad: Archicad, guid: str) -> dict[str, Any]:
    element = archicad.element(guid)
    usual = {name: one.value for name, one in OF_A_DOOR.items()}
    return usual | {WIDTH: element.details["width"]} | dict(archicad.gdl_parameters.get(element.guid, {}))


def _would_change(archicad: Archicad, given: dict) -> dict:
    try:
        now, new = _before_and_after(archicad, given)
    except CommandError as error:
        return {"success": False, **error.as_item()}
    changing = [name for name, value in new.items() if now[name] != value]
    old, wanted = ([_described(name, values[name]) for name in changing] for values in (now, new))
    return {"success": True, "wouldChange": {"oldValue": old, "newValue": wanted}}


def _before_and_after(archicad: Archicad, given: dict) -> tuple[Mapping[str, Any], Mapping[str, Any]]:
    now = _values(archicad, given["elementId"]["guid"])
    wanted = {one["name"]: one["value"] for one in given["gdlParameters"]}
    if unknown := wanted.keys() - now.keys():
        raise CommandError(f"The element has no parameter {min(unknown)}.")
    return now, now | wanted | {LAST_CHANGED: list(wanted)[-1]}


def _described(name: str, value: Any) -> dict:
    return {"name": name, "index": list(OF_A_DOOR).index(name), "type": OF_A_DOOR[name].kind, "value": value}


def _set(archicad: Archicad, given: dict) -> dict:
    element, (_, new) = archicad.element(given["elementId"]["guid"]), _before_and_after(archicad, given)
    archicad.gdl_parameters[element.guid] = new
    archicad.put(element.with_details(width=new[WIDTH]))
    for one in archicad.elements.values():
        if one.kind == "Object" and one.details.get("ownerElementId", {}).get("guid") == element.guid:
            archicad.put(one.with_details())
    return SUCCESS
