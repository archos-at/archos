from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.attributes import named_guid
from cad_simulator.reading import given_guids

SYSTEM = named_guid("ClassificationSystem/1")
WALL, DOOR = named_guid("ClassificationItem/1"), named_guid("ClassificationItem/2")
ITEMS = {WALL: ("331", "Tragende Außenwände"), DOOR: ("344", "Innentüren")}
ITEM_OF = {"Wall": WALL, "Door": DOOR}


def systems(archicad: Archicad, given: dict) -> dict:
    system = {
        "classificationSystemId": {"guid": SYSTEM},
        "name": "Kostengruppen",
        "description": "",
        "source": "",
        "version": "2018",
        "date": "2018-12-01",
    }
    return {"classificationSystems": [system]}


def of_elements(archicad: Archicad, given: dict) -> dict:
    asked = [one["classificationSystemId"]["guid"].upper() for one in given["classificationSystemIds"]]
    return {"elementClassifications": [_of(archicad, guid, asked) for guid in given_guids(given["elements"])]}


def _of(archicad: Archicad, guid: str, asked: list[str]) -> dict:
    try:
        item = ITEM_OF.get(archicad.element(guid).kind)
    except CommandError as error:
        return {"classificationIds": [error.as_item() for _ in asked]}
    named = {"classificationItemId": {"guid": item}} if item else {}
    return {"classificationIds": [{"classificationSystemId": {"guid": one}, **named} for one in asked]}


def items(archicad: Archicad, given: dict) -> dict:
    asked = [one["classificationItemId"]["guid"].upper() for one in given["classificationItemIds"]]
    return {"classificationItems": [{"classificationItem": _item(one)} for one in asked]}


def _item(guid: str) -> dict:
    code, name = ITEMS[guid]
    return {"classificationItemId": {"guid": guid}, "id": code, "name": name, "description": ""}
