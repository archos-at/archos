from uuid import uuid4

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.attributes import (
    COMPOSITE_SKINS,
    COMPOSITE_THICKNESS,
    COMPOSITES,
    CORE_MATERIALS,
    attribute_guid,
)

ALREADY_THERE = -2130312307
FIRST_MADE = 101


def known(archicad: Archicad) -> dict[str, dict]:
    return {attribute_guid("Composite", index): _described(index) for index in COMPOSITES} | archicad.made_composites


def listed(archicad: Archicad) -> dict[str, tuple[int, str]]:
    made = enumerate(archicad.made_composites.items(), start=FIRST_MADE)
    return {attribute_guid("Composite", index): (index, name) for index, name in COMPOSITES.items()} | {
        guid: (index, one["name"]) for index, (guid, one) in made
    }


def of(archicad: Archicad, guid: str) -> dict:
    found = known(archicad).get(guid.upper())
    if found is None:
        raise CommandError("The Composite does not exist.")
    return found


def skins_of(archicad: Archicad, guid: str) -> list[tuple[bool, float]]:
    skins = (one["compositeSkin"] for one in of(archicad, guid)["compositeSkins"])
    return [(one["isCore"], one["thickness"]) for one in skins]


def composite_attributes(archicad: Archicad, given: dict) -> dict:
    composites = known(archicad)
    wanted = [composites.get(one["attributeId"]["guid"].upper()) for one in given["attributeIds"]]
    missing = CommandError("The attribute does not exist.").as_item()
    return {"attributes": [{"compositeAttribute": one} if one else missing for one in wanted]}


def create_composites(archicad: Archicad, given: dict) -> dict:
    return {"attributeIds": [_create(archicad, one) for one in given["compositeDataArray"]]}


def _create(archicad: Archicad, given: dict) -> dict:
    if any(one["name"] == given["name"] for one in known(archicad).values()):
        return CommandError("Already exists.", ALREADY_THERE).as_item()
    if len(given["separators"]) != len(given["skins"]) + 1:
        return CommandError("The number of separators must be the number of skins plus one.").as_item()
    guid = str(uuid4()).upper()
    archicad.made_composites[guid] = {
        "attributeId": {"guid": guid},
        "name": given["name"],
        "totalThickness": round(sum(one["thickness"] for one in given["skins"]), 6),
        "useWith": given["useWith"],
        "compositeSkins": [
            {
                "compositeSkin": {
                    "buildingMaterialId": one["buildingMaterialId"],
                    "framePenIndex": one["framePen"],
                    "thickness": one["thickness"],
                    "isCore": one["type"] == "Core",
                    "isFinish": one["type"] == "Finish",
                }
            }
            for one in given["skins"]
        ],
        "compositeLines": [
            {"compositeLine": {"lineId": one["lineTypeId"], "linePenIndex": one["linePen"]}}
            for one in given["separators"]
        ],
    }
    return {"attributeId": {"guid": guid}}


def delete_attributes(archicad: Archicad, given: dict) -> dict:
    guids = [one["attributeId"]["attributeId"]["guid"].upper() for one in given["attributesToDelete"]]
    return {"executionResults": [_delete(archicad, guid) for guid in guids]}


def _delete(archicad: Archicad, guid: str) -> dict:
    if archicad.made_composites.pop(guid, None) is None:
        return {"success": False, **CommandError("Attribute not found.").as_item()}
    return {"success": True}


def _described(index: int) -> dict:
    line = {"compositeLine": {"lineId": {"attributeId": {"guid": attribute_guid("Line", 1)}}, "linePenIndex": 1}}
    skins = [
        {
            "compositeSkin": {
                "buildingMaterialId": {"attributeId": {"guid": attribute_guid("BuildingMaterial", material)}},
                "framePenIndex": 1,
                "thickness": thickness,
                "isCore": material in CORE_MATERIALS,
                "isFinish": False,
            }
        }
        for material, thickness in COMPOSITE_SKINS[index]
    ]
    return {
        "attributeId": {"guid": attribute_guid("Composite", index)},
        "name": COMPOSITES[index],
        "totalThickness": COMPOSITE_THICKNESS[index],
        "useWith": ["Wall"],
        "compositeSkins": skins,
        "compositeLines": [line] * (len(skins) + 1),
    }
