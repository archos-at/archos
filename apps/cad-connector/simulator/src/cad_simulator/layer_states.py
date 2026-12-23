from typing import Any

from cad_simulator.attributes import LAYERS, attribute_guid

SHOWN = {"isHidden": False, "isLocked": False, "isWireframe": False, "intersectionGroupNr": 1}
SUCCESS = {"success": True}


def shown_layers() -> dict[int, dict]:
    return {index: dict(SHOWN) for index in LAYERS}


def read_layers(archicad: Any, given: dict) -> dict:
    found = []
    for one in given["attributeIds"]:
        index = _index_of(one["attributeId"]["guid"])
        found.append({"layerAttribute": {**one, "name": LAYERS[index], **archicad.layer_states[index]}})
    return {"attributes": found}


def modify_layers(archicad: Any, given: dict) -> dict:
    for one in given["layers"]:
        archicad.layer_states[_index_of(one["attributeId"]["guid"])] |= {
            name: value for name, value in one.items() if name in SHOWN
        }
    return {"executionResults": [SUCCESS for _ in given["layers"]]}


def _index_of(guid: str) -> int:
    return next(index for index in LAYERS if attribute_guid("Layer", index) == guid.upper())
