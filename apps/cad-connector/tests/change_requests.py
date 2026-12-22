from cad_simulator.attributes import BRICK, attribute_guid
from cad_simulator.building import FIRST_DOOR, PROPERTY

FIRE, ANGLE = "Brandschutz/Feuerwiderstand", "Türen/Öffnungswinkel"
RATED = "EI2 30-C"
BRICK_WALL = {
    "structureType": "Basic",
    "buildingMaterialId": {"guid": attribute_guid("BuildingMaterial", BRICK)},
    "thickness": 0.12,
    "height": 2.75,
}
NOWHERE = "FFFFFFFF-0000-4000-8000-000000000001"
MOVE = "elements_move_elements"


def setting(value=RATED, prop: str = FIRE, guid: str = FIRST_DOOR) -> dict:
    return {"guid": guid, "property": prop, "value": value}


def moving(guid: str = FIRST_DOOR, x: float = 0.1) -> dict:
    vector = {"x": x, "y": 0, "z": 0}
    return {
        "command": MOVE,
        "params": {"elementsWithMoveVectors": [{"elementId": {"guid": guid}, "moveVector": vector}]},
    }


def change(*properties: dict, steps: tuple[dict, ...] = ()) -> dict:
    return {"title": "Türen EG", "properties": list(properties), "steps": list(steps)}


def rehearsed(office, wanted: dict) -> dict:
    return {**wanted, "basis": office.workspace.result("rehearse", wanted)["basis"]}


def fire_of(office) -> str | None:
    return office.archicad.elements[FIRST_DOOR].values.get(PROPERTY[FIRE])
