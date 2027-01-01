from collections.abc import Iterator
from dataclasses import replace
from uuid import uuid4

from cad_simulator.archicad import FLOOR_PLAN, Archicad, CommandError
from cad_simulator.building import Element


def recreate_doors(archicad: Archicad, given: dict) -> dict:
    results = []
    for one in given["doors"]:
        try:
            results.append(_previewed(archicad, one) if given.get("dryRun") else _recreated(archicad, one))
        except CommandError as error:
            results.append(error.as_item())
    return {"results": results}


def _door_and_wall(archicad: Archicad, given: dict) -> tuple[Element, Element]:
    door, wall = (archicad.element(given[name]["guid"]) for name in ("elementId", "ownerWallId"))
    if door.kind != "Door":
        raise CommandError("The element is not a door.")
    if wall.kind != "Wall":
        raise CommandError("The new owner is not a wall.")
    if door.hidden or wall.hidden:
        raise CommandError("The door cannot be recreated: a layer is hidden.")
    return door, wall


def _previewed(archicad: Archicad, given: dict) -> dict:
    door, wall = _door_and_wall(archicad, given)
    return {
        "oldElementId": {"guid": door.guid},
        "ownerId": door.details["ownerElementId"],
        "newOwnerId": {"guid": wall.guid},
        "carriedOver": [{"relation": "ElementID", "count": 1}],
        "notCarriedOver": list(_lost(archicad, door)),
        "dimensionsSearchedIn": {"guid": FLOOR_PLAN},
        "notChecked": ["DimensionsOfOtherDatabases", "NewElementAccepted"],
    }


def _recreated(archicad: Archicad, given: dict) -> dict:
    door, wall = _door_and_wall(archicad, given)
    offset = given.get("centerOffset", door.details["centerOffset"])
    if offset > wall.length:
        raise CommandError("The door does not fit in the new wall.")
    before, lost = archicad.elements, list(_lost(archicad, door))
    moved = door.with_details(ownerElementId={"guid": wall.guid}, centerOffset=offset)
    new = replace(moved, guid=str(uuid4()).upper(), story=wall.story, stamp=1)
    archicad.remove_all({door.guid, *(one["elementId"]["guid"] for one in lost)})
    archicad.put(new)
    archicad.undoable("Recreate Doors", before)
    return {"oldElementId": {"guid": door.guid}, "elementId": {"guid": new.guid}, "notCarriedOver": lost}


def _lost(archicad: Archicad, door: Element) -> Iterator[dict]:
    for one in archicad.elements.values():
        if one.kind == "Label" and one.details.get("ownerElementId", {}).get("guid") == door.guid:
            yield {"relation": "Label", "elementId": {"guid": one.guid}}
