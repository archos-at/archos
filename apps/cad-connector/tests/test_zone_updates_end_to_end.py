import time

import pytest

from cad_simulator import zones
from cad_simulator.archicad import CommandError
from cad_simulator.attributes import COMPOSITES
from cad_simulator.commands import TAPIR
from cad_simulator.zones import outline_between_walls
from change_requests import NOWHERE, change, moving, rehearsed, setting

pytestmark = pytest.mark.e2e
COMPOSITE = "Construction_CompositeName"
THICK, THIN = COMPOSITES[2], COMPOSITES[6]
STORY = 1
NO_WAIT_SECONDS = 2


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


def timed(office, rooms) -> tuple[dict, float]:
    started = time.monotonic()
    return office.workspace.result("zones", {"zones": list(rooms)}), time.monotonic() - started


def left_alone(office) -> str:
    """A room Archicad never works out anew, whatever is asked."""
    room = of_kind(office, "Zone", 2)[0]
    office.archicad.put(room.with_details(isManual=True))
    return room.guid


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


def test_a_wall_put_elsewhere_brings_the_rooms_on_both_its_sides_along(office):
    before = outlines(office)
    between = next(one for one in of_kind(office, "Wall") if one.details["begThickness"] <= 0.2)
    found = applied(office, change(steps=[moving(between.guid, 0.3)]))
    now = outlines(office)
    moved = {guid for guid in now if now[guid] != before[guid]}
    assert len(moved) > 1
    assert (guids(found["updatedZones"]), found["outdatedZones"]) == (moved, [])


def areas(office) -> dict[str, float]:
    return {one.guid: one.area for one in of_kind(office, "Zone")}


@pytest.mark.parametrize("wanted", ["moved", "rebuilt"])
def test_each_room_says_its_area_before_and_after_and_the_update_measures_it(office, wanted):
    between = next(one for one in of_kind(office, "Wall") if one.details["begThickness"] <= 0.2)
    asked = change(steps=[moving(between.guid, 0.3)]) if wanted == "moved" else rebuilt(office)
    was = areas(office)
    preview = office.workspace.result("rehearse", asked)
    told = {one["guid"]: one["area"] for one in preview["outdatedZones"]}
    found = followed(office, office.workspace.result("apply", {**asked, "basis": preview["basis"]}))
    now = areas(office)
    assert told and {guid: one["before"] for guid, one in told.items()} == pytest.approx(
        {guid: was[guid] for guid in told}
    )
    assert {guid: one["after"] for guid, one in told.items()} == pytest.approx({guid: now[guid] for guid in told})
    assert {one["guid"]: one["area"]["after"] for one in found["updatedZones"]} == pytest.approx(
        {guid: now[guid] for guid in told}
    )
    assert any(one["before"] != pytest.approx(one["after"]) for one in told.values())


def test_a_wall_that_goes_leaves_the_rooms_beside_it_out_of_date(office):
    south = rebuilt(office)["properties"][0]["guid"]
    removal = {"command": "elements_delete_elements", "params": {"elements": [{"elementId": {"guid": south}}]}}
    preview = office.workspace.result("rehearse", change(steps=[removal]))
    assert guids(preview["outdatedZones"]) == rooms_beside_it(office)
    assert {one["area"]["after"] for one in preview["outdatedZones"]} == {None}


def test_taking_the_change_back_takes_the_rooms_back_too(office):
    applied(office, rebuilt(office, THIN))
    before, rooms = outlines(office), rooms_beside_it(office)
    applied(office, rebuilt(office))
    assert outlines(office) != before
    found = applied(office, rebuilt(office, THIN))
    assert (guids(found["updatedZones"]), found["outdatedZones"]) == (rooms, [])
    assert outlines(office) == before


def test_a_room_that_cannot_be_edited_stays_named_and_the_others_are_updated(office):
    locked, *others = rooms_beside_it(office)
    office.archicad.person_hides(locked)
    found = applied(office, rebuilt(office))
    assert (guids(found["updatedZones"]), guids(found["outdatedZones"])) == (set(others), {locked})
    assert [set(one) for one in office.archicad.zone_updates] == [set(others)]


@pytest.mark.parametrize("fails", ["refused", "nothing happens"])
def test_rooms_that_were_not_updated_never_make_the_change_look_failed(office, monkeypatch, fails):
    def refuse(archicad, given):
        raise CommandError("Failed to update zones.")

    monkeypatch.setitem(TAPIR, "UpdateZones", refuse if fails == "refused" else lambda *_: zones.SUCCESS)
    rooms = rooms_beside_it(office)
    found = applied(office, rebuilt(office), zone_seconds=13)
    assert (found["verified"], found["unverified"]) == (1, 0)
    assert (guids(found["outdatedZones"]), found["updatedZones"]) == (rooms, [])


def test_a_room_that_never_changes_does_not_hold_up_the_others(office):
    office.workspace.result("apply", rehearsed(office, rebuilt(office)))
    rooms, never = rooms_beside_it(office), left_alone(office)
    found, seconds = timed(office, [*rooms, never])
    assert (guids(found["updatedZones"]), guids(found["outdatedZones"])) == (rooms, {never})
    assert seconds < NO_WAIT_SECONDS


def test_a_room_that_never_changes_alone_is_told_once_archicad_is_done(office):
    never = left_alone(office)
    found, seconds = timed(office, [never])
    assert (found["updatedZones"], guids(found["outdatedZones"])) == ([], {never})
    assert seconds < NO_WAIT_SECONDS


def test_the_person_is_back_in_the_3d_window_once_the_rooms_are_done(office):
    office.archicad.window = "3DModel"
    found = applied(office, rebuilt(office))
    assert guids(found["updatedZones"]) == rooms_beside_it(office)
    assert office.archicad.window == "3DModel"


def test_rooms_deleted_meanwhile_are_not_asked_for(office):
    found = office.workspace.result("zones", {"zones": [NOWHERE]})
    assert (found, office.archicad.zone_updates) == ({"updatedZones": [], "outdatedZones": []}, [])


def test_zones_are_never_updated_without_naming_them(office):
    office.archicad.commands_run.clear()
    applied(office, change(setting("EI2 90-C")))
    west_of_nothing = change(setting(THICK, COMPOSITE, of_kind(office, "Wall", 2)[0].guid))
    for one in of_kind(office, "Zone", 2):
        office.archicad.put(one.with_details(isManual=True))
    found = applied(office, west_of_nothing)
    assert (found["outdatedZones"], "zonesFollow" in found) == ([], False)
    assert "UpdateZones" not in office.archicad.commands_run


def test_the_agent_cannot_update_zones_itself(office):
    step = {"command": "elements_update_zones", "params": {"zones": []}}
    assert office.workspace.error("rehearse", change(steps=(step,)))["code"] == "refused"
