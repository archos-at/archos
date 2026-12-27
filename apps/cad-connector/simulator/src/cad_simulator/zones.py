import threading
from dataclasses import replace
from uuid import uuid4

from cad_simulator.archicad import Archicad, CommandError
from cad_simulator.building import Element
from cad_simulator.reading import element_ids, given_guids

SUCCESS = {"success": True}
ZONE_FIELDS = ("name", "numberStr", "categoryAttributeId", "stampPosition", "height")
UPDATE_AFTER_SECONDS = 0.3
UPDATE_NAME = "Raumstempel aktualisieren"
SIDES = (("x", -1), ("x", 1), ("y", -1), ("y", 1))


def update_zones(archicad: Archicad, given: dict) -> dict:
    """Selects the zones and answers; Archicad works them out later, on what is selected then."""
    if "zones" in given:
        guids = given_guids(given["zones"])
        if not guids:
            return SUCCESS
        if problems := [problem for guid in guids if (problem := _problem(archicad, guid))]:
            message = f"No Zone was selected or updated. {' '.join(problems)}"
            return {"success": False, **CommandError(message).as_item()}
        archicad.selection = tuple(guids)
    later = threading.Timer(UPDATE_AFTER_SECONDS, _work_out_selected, (archicad,))
    later.daemon = True
    later.start()
    return SUCCESS


def create_zones(archicad: Archicad, given: dict) -> dict:
    before = archicad.elements
    created = [_create_zone(archicad, one) for one in given["zonesData"]]
    archicad.undoable("Create Zones", before)
    return {"elements": element_ids(created)}


def _create_zone(archicad: Archicad, given: dict) -> str:
    """Archicad finds a room by itself with windows of its own open, which answer nothing until the person does."""
    geometry, like = given["geometry"], next(one for one in archicad.elements.values() if one.kind == "Zone")
    outline = geometry.get("polygonCoordinates")
    if outline is None:
        archicad.open_dialog()
        archicad.no_dialog.wait()
        outline = like.details["polygonOutline"]
    named = {name: given[name] for name in ZONE_FIELDS if name in given}
    zone = replace(like, guid=str(uuid4()).upper(), stamp=1, story=int(given.get("floorIndex", like.story)))
    holes = geometry.get("holes", [])
    manual = "polygonCoordinates" in geometry
    archicad.put(zone.with_details(**named, polygonOutline=outline, holes=holes, isManual=manual))
    return zone.guid


def _problem(archicad: Archicad, guid: str) -> str | None:
    element = archicad.elements.get(guid)
    if element is None:
        return f"{guid}: the element does not exist."
    if element.kind != "Zone":
        return f"{guid}: the element is not a Zone."
    return f"{guid}: The element cannot be updated: its layer is hidden." if element.hidden else None


def _work_out_selected(archicad: Archicad) -> None:
    with archicad.main_thread:
        before = archicad.elements
        chosen = [before[guid] for guid in archicad.selection or before]
        zones = [one for one in chosen if one.kind == "Zone"]
        archicad.zone_updates.append(tuple(one.guid for one in zones))
        for one in zones:
            archicad.areas_kept.pop(one.guid, None)
            if one.details["isManual"] is False:
                archicad.put(one.with_details(polygonOutline=outline_between_walls(archicad, one)))
        archicad.selection = ()
        archicad.undoable(UPDATE_NAME, before)


def outline_between_walls(archicad: Archicad, zone: Element) -> list[dict]:
    corners = zone.details["polygonOutline"]
    middle = {axis: sum(one[axis] for one in corners) / len(corners) for axis in ("x", "y")}
    walls = [one for one in archicad.elements.values() if one.kind == "Wall" and one.story == zone.story]
    west, east, south, north = (_nearest_face(walls, middle, axis, side) for axis, side in SIDES)
    return [{"x": x, "y": y} for x, y in ((west, south), (east, south), (east, north), (west, north))]


def _nearest_face(walls: list[Element], middle: dict, axis: str, side: int) -> float:
    along = "y" if axis == "x" else "x"
    faces = []
    for wall in walls:
        begin, end = wall.corners
        passes = min(begin[along], end[along]) <= middle[along] <= max(begin[along], end[along])
        if begin[axis] == end[axis] and passes:
            faces.extend(begin[axis] + off for off in _faces(wall, axis))
    return round(
        min((one for one in faces if (one - middle[axis]) * side > 0), key=lambda at: abs(at - middle[axis])), 6
    )


def _faces(wall: Element, axis: str) -> tuple[float, float]:
    begin, end = wall.corners
    along = "y" if axis == "x" else "x"
    left = (1 if end[along] > begin[along] else -1) * (-1 if axis == "x" else 1)
    inward = left if wall.details["flipped"] else -left
    outside = wall.details["offsetFromOutside"]
    return -outside * inward, (wall.thickness - outside) * inward
