import pytest

from cad_simulator import zones
from cad_simulator.attributes import COMPOSITES
from cad_simulator.zones import outline_between_walls
from change_requests import change, rehearsed, setting

pytestmark = pytest.mark.e2e
COMPOSITE = "Construction_CompositeName"
THICK, THIN = COMPOSITES[2], COMPOSITES[6]
STORY = 1


@pytest.fixture
def office(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements
    archicad.window, archicad.active_story = "FloorPlan", 0
    archicad.zone_updates, archicad.undo_steps = [], []
    archicad.elements = {
        guid: one.with_details(isManual=False, boundaryMethod="InnerEdge") if one.kind == "Zone" else one
        for guid, one in archicad.elements.items()
    }
    for one in of_kind(shared_office, "Zone"):
        archicad.put(one.with_details(polygonOutline=outline_between_walls(archicad, one)))
    yield shared_office
    archicad.elements, archicad.selection, archicad.undo_steps = before, (), []
    archicad.window = "3DModel"


def of_kind(office, kind: str, story: int = STORY) -> list:
    return [one for one in office.archicad.elements.values() if (one.kind, one.story) == (kind, story)]


def rebuilt(office, name: str = THICK) -> dict:
    south = next(one for one in of_kind(office, "Wall") if one.details["begThickness"] > 0.2)
    return change(setting(name, COMPOSITE, south.guid))


def rooms_beside_it(office) -> set[str]:
    return {one.guid for one in of_kind(office, "Zone") if min(at["y"] for at in one.details["polygonOutline"]) < 1}


def outlines(office) -> dict[str, list[dict]]:
    return {one.guid: one.details["polygonOutline"] for one in of_kind(office, "Zone")}


def applied(office, wanted: dict, zone_seconds: float = 60) -> dict:
    return followed(office, office.workspace.result("apply", rehearsed(office, wanted)), zone_seconds)


def followed(office, found: dict, seconds: float = 60) -> dict:
    """The workspace asks for the rooms once the change itself was answered."""
    if not found.get("zonesFollow"):
        return found
    rooms = [one["guid"] for one in found["outdatedZones"]]
    return found | office.workspace.result("zones", {"zones": rooms}, seconds=seconds)


def guids(listed: list[dict]) -> set[str]:
    return {one["guid"] for one in listed}


@pytest.mark.parametrize("here", [0, STORY])
def test_the_rooms_beside_a_moved_wall_face_are_brought_up_to_date_with_the_change(office, here):
    rooms, before = rooms_beside_it(office), outlines(office)
    office.archicad.active_story = here
    office.archicad.person_selects(next(iter(of_kind(office, "Door", here))).guid)
    selected = office.archicad.selection
    preview = office.workspace.result("rehearse", rebuilt(office))
    assert (guids(preview["outdatedZones"]), office.archicad.zone_updates) == (rooms, [])
    answer = office.workspace.result("apply", {**rebuilt(office), "basis": preview["basis"]})
    assert (answer["zonesFollow"], guids(answer["outdatedZones"])) == (True, rooms)
    assert (office.archicad.zone_updates, office.archicad.window) == ([], "FloorPlan")
    found = followed(office, answer)
    assert (guids(found["updatedZones"]), found["outdatedZones"]) == (rooms, [])
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (1, 0, [])
    assert [set(one) for one in office.archicad.zone_updates] == [rooms]
    now = outlines(office)
    assert {guid for guid in now if now[guid] != before[guid]} == rooms
    assert {min(at["y"] for at in now[guid]) for guid in rooms} == {0.52}
    assert [one.name for one in office.archicad.undo_steps] == [found["undoName"], zones.UPDATE_NAME]
    assert (office.archicad.active_story, office.archicad.selection) == (here, selected)


def test_taking_the_change_back_takes_the_rooms_back_too(office):
    applied(office, rebuilt(office, THIN))
    before, rooms = outlines(office), rooms_beside_it(office)
    applied(office, rebuilt(office))
    assert outlines(office) != before
    found = applied(office, rebuilt(office, THIN))
    assert (guids(found["updatedZones"]), found["outdatedZones"]) == (rooms, [])
    assert outlines(office) == before


def test_zones_are_never_updated_without_naming_them(office):
    office.archicad.commands_run.clear()
    applied(office, change(setting("EI2 90-C")))
    west_of_nothing = change(setting(THICK, COMPOSITE, of_kind(office, "Wall", 2)[0].guid))
    for one in of_kind(office, "Zone", 2):
        office.archicad.put(one.with_details(isManual=True))
    found = applied(office, west_of_nothing)
    assert (found["outdatedZones"], "zonesFollow" in found) == ([], False)
    assert "UpdateZones" not in office.archicad.commands_run


def updating(*guids: str, **more) -> dict:
    named = [{"elementId": {"guid": one}} for one in guids]
    params = {"zones": named, **more}
    return change(steps=[{"command": "elements_update_zones", "params": params, "note": "Räume im EG aktualisieren."}])


def out_of_date(office) -> set[str]:
    """The person moved a wall face themselves and left the rooms beside it as they were."""
    before = outlines(office)
    applied(office, rebuilt(office, THIN))
    now = outlines(office)
    rooms = {guid for guid in now if now[guid] != before[guid]}
    for guid in rooms:
        office.archicad.put(office.archicad.element(guid).with_details(polygonOutline=before[guid]))
    office.archicad.zone_updates, office.archicad.undo_steps = [], []
    return rooms


@pytest.mark.parametrize("params", [{}, {"zones": []}, {"zones": None}])
def test_rooms_to_update_have_to_be_named(office, params):
    step = {"command": "elements_update_zones", "params": params, "note": "Räume aktualisieren."}
    assert office.workspace.error("rehearse", change(steps=(step,)))["code"] == "invalid"
    assert office.archicad.zone_updates == []


@pytest.mark.parametrize("here", [0, STORY])
def test_rooms_the_person_left_out_of_date_are_updated_as_a_change_and_taken_back(office, here):
    rooms = out_of_date(office)
    before = outlines(office)
    office.archicad.active_story = here
    office.archicad.person_selects(next(iter(of_kind(office, "Door", here))).guid)
    chosen = office.archicad.selection
    wanted = updating(*sorted(rooms))
    preview = office.workspace.result("rehearse", wanted)
    assert (preview["rehearsed"], preview["takeBack"], office.archicad.zone_updates) == (False, "whole", [])
    found = office.workspace.result("apply", {**wanted, "basis": preview["basis"]})
    now = outlines(office)
    assert {guid for guid in now if now[guid] != before[guid]} == rooms
    assert [set(one) for one in office.archicad.zone_updates] == [rooms]
    assert (found["unverified"], found.get("missed")) == (0, None)
    assert {one["guid"] for one in found["changes"]} == rooms
    assert (office.archicad.active_story, office.archicad.selection) == (here, chosen)
    assert office.workspace.result("undo", {"trail": found["trail"]})["takenBack"]
    assert outlines(office) == before


def test_a_room_archicad_will_not_update_is_told_and_the_others_are_updated(office):
    rooms = sorted(out_of_date(office))
    hidden = next(one.guid for one in of_kind(office, "Zone") if one.guid not in rooms)
    office.archicad.person_hides(hidden)
    wall = of_kind(office, "Wall")[0].guid
    found = office.workspace.result("apply", rehearsed(office, updating(*rooms, hidden, wall)))
    assert {one["guid"] for one in found["missed"]} == {hidden, wall}
    assert [set(one) for one in office.archicad.zone_updates] == [set(rooms)]


def test_a_room_drawn_by_hand_takes_a_new_outline_and_loses_what_is_cut_out(office):
    room = of_kind(office, "Zone")[0].with_details(isManual=True)
    office.archicad.put(room)
    square = [{"x": x, "y": y} for x, y in ((0, 0), (4, 0), (4, 3), (0, 3))]
    column = [{"x": x, "y": y} for x, y in ((1, 1), (1, 1.5), (1.5, 1.5), (1.5, 1))]
    geometry = {"polygonCoordinates": square, "holes": [{"polygonOutline": column}]}
    params = {"zonesWithDetails": [{"elementId": {"guid": room.guid}, "geometry": geometry}]}
    step = {"command": "elements_modify_zones", "params": params, "note": "follow the walls"}
    wanted = change(steps=[step])
    preview = office.workspace.result("rehearse", wanted)
    assert [one["area"] for one in preview["outdatedZones"]] == [{"before": round(room.area, 4), "after": 11.75}]
    answer = office.workspace.result("apply", {**wanted, "basis": preview["basis"]})
    assert (answer["zonesFollow"], area_archicad_says(office, room.guid)) == (True, room.area)
    found = followed(office, answer)
    assert (guids(found["updatedZones"]), found["outdatedZones"]) == ({room.guid}, [])
    now = office.archicad.element(room.guid)
    assert (area_archicad_says(office, room.guid), now.details["numberStr"]) == (11.75, room.details["numberStr"])


def area_archicad_says(office, guid: str) -> float:
    params = {"elements": [{"elementId": {"guid": guid}}]}
    found = office.workspace.result("call", {"name": "elements_get_quantities_of_elements", "params": params})
    return found["answer"]["quantitiesOfElements"][0]["quantities"]["netArea"]
