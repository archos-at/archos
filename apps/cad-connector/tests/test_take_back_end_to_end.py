import time
from functools import partial

import pytest

from cad_simulator.alone import modify_doors
from cad_simulator.building import FIRST_DOOR
from cad_simulator.commands import TAPIR
from cad_simulator.drawing import drawn_details
from change_requests import change, fire_of, moving, setting

pytestmark = pytest.mark.e2e
INFO, NOTE = "project_set_project_info_field", "Der Bauherr steht dann auf jedem Plan."
CLIENT = {"command": INFO, "params": {"projectInfoId": "client", "projectInfoValue": "Berger"}, "note": NOTE}
BACK = {"takenBack": True, "why": None, "elements": []}
NOT_LAST = {"takenBack": False, "why": "not_last", "elements": []}


@pytest.fixture
def office(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements, archicad.window, archicad.active_story
    archicad.undo_steps, archicad.selection = [], ()
    archicad.person_edits(FIRST_DOOR, height=2.05)
    yield shared_office
    (archicad.elements, archicad.window, archicad.active_story), archicad.undo_steps = before, []
    archicad.project_info.clear()


def widening(width: float) -> dict:
    door = {"elementId": {"guid": FIRST_DOOR}, "width": width}
    return {"command": "elements_modify_doors", "params": {"doorsWithDetails": [door]}, "note": "Die Tür wird breiter."}


def deleting(guid: str) -> dict:
    return {"command": "elements_delete_elements", "params": {"elements": [{"elementId": {"guid": guid}}]}}


def wall_of_the_door(office) -> str:
    return office.archicad.elements[FIRST_DOOR].details["ownerElementId"]["guid"]


def applied(office, *properties: dict, steps: tuple[dict, ...] = ()) -> tuple[dict, dict]:
    wanted = change(*properties, steps=steps)
    preview = office.workspace.result("rehearse", wanted)
    return preview, office.workspace.result("apply", {**wanted, "basis": preview["basis"]})


def undone(office, found: dict) -> dict:
    return office.workspace.result("undo", {"trail": found["trail"]})


def names(office) -> list[str]:
    return [one.name for one in office.archicad.undo_steps]


@pytest.mark.parametrize("case", ["values and a move", "a deletion", "steps of their own", "a mixture"])
def test_whatever_archicad_can_undo_is_taken_back_whole(office, case):
    before = office.archicad.elements
    properties, steps = {
        "values and a move": ((setting(),), (moving(),)),
        "a deletion": ((), (deleting(wall_of_the_door(office)),)),
        "steps of their own": ((), (widening(1.0), widening(1.1))),
        "a mixture": ((setting(),), (moving(), widening(1.0), moving(x=0.2))),
    }[case]
    preview, found = applied(office, *properties, steps=steps)
    assert office.archicad.elements != before
    for told in (preview, found):
        assert (told["takeBack"], told["stays"]) == ("whole", [])
    assert undone(office, found) == BACK
    assert office.archicad.elements == before
    assert names(office) == ["Person"]


def test_nothing_is_put_on_the_undo_list_beside_the_change(office):
    applied(office, steps=(widening(1.0),))
    assert names(office) == ["Person", "Modify Doors"]


def test_the_person_sees_what_they_saw_before_it_was_taken_back(office):
    office.archicad.window, office.archicad.active_story = "FloorPlan", 0
    _, found = applied(office, setting())
    office.archicad.active_story = 2
    assert undone(office, found) == BACK
    assert (office.archicad.window, office.archicad.active_story) == ("FloorPlan", 2)


@pytest.mark.parametrize("is_chosen", [False, True])
def test_what_the_person_had_selected_is_selected_while_it_is_read_back_and_after(office, monkeypatch, is_chosen):
    _, found = applied(office, steps=(widening(1.0),))
    office.archicad.selection = chosen = (wall_of_the_door(office),) if is_chosen else ()
    seen_while_reading: list[tuple[str, ...]] = []

    def reading(archicad, given):
        seen_while_reading.append(archicad.selection)
        return drawn_details(archicad, given)

    monkeypatch.setitem(TAPIR, "GetDetailsOfElements", reading)
    assert undone(office, found) == BACK
    assert office.archicad.selection == chosen
    assert len(seen_while_reading) >= 2
    assert set(seen_while_reading) == {chosen}


def test_a_way_back_nobody_knows_is_promised_to_nobody_and_offered_as_far_as_it_is_there(office):
    preview, found = applied(office, setting(), steps=(CLIENT,))
    assert preview["takeBack"] == "not"
    assert (found["takeBack"], found["stays"]) == ("partly", [NOTE])
    assert undone(office, found) == BACK
    assert (fire_of(office), office.archicad.project_info) == (None, {"client": "Berger"})


def test_steps_of_the_same_name_are_told_apart_across_one_that_leaves_none(office):
    before = office.archicad.elements
    _, found = applied(office, steps=(widening(1.0), CLIENT, widening(1.1)))
    assert (found["takeBack"], len(found["trail"]["steps"])) == ("partly", 2)
    assert undone(office, found) == BACK
    assert office.archicad.elements == before


def test_without_a_step_on_the_undo_list_nothing_is_promised(office):
    preview, found = applied(office, steps=(CLIENT,))
    assert (preview["takeBack"], found["takeBack"]) == ("not", "not")
    assert "trail" not in found


def informed(archicad, given) -> dict:
    before = archicad.elements
    archicad.put(archicad.element(FIRST_DOOR).with_details(height=2.1))
    archicad.undoable("Set Project Info", before)
    return {}


@pytest.mark.parametrize("properties", [(), (setting(),)])
def test_a_step_nobody_knows_undo_gives_back_is_not_offered(office, monkeypatch, properties):
    monkeypatch.setitem(TAPIR, "SetProjectInfoField", informed)
    _, found = applied(office, *properties, steps=(CLIENT,))
    assert found["takeBack"] == "not"
    assert "trail" not in found


def test_a_step_the_person_did_since_is_never_undone(office):
    _, found = applied(office, setting(), steps=(moving(),))
    office.archicad.person_edits(wall_of_the_door(office), height=2.2)
    standing = office.archicad.elements
    assert undone(office, found) == NOT_LAST
    office.archicad.person_edits(FIRST_DOOR, height=2.2)
    assert undone(office, found) == NOT_LAST | {"elements": [FIRST_DOOR]}
    assert office.archicad.elements[FIRST_DOOR].details["height"] == 2.2
    assert office.archicad.elements != standing


def test_the_same_change_twice_is_not_mistaken_for_the_other(office):
    _, first = applied(office, steps=(widening(1.0),))
    time.sleep(1)
    _, second = applied(office, steps=(widening(1.1),))
    assert undone(office, first)["why"] == "not_last"
    assert undone(office, second) == undone(office, first) == BACK


def test_a_change_the_person_undid_already_counts_as_taken_back(office):
    _, found = applied(office, setting())
    office.archicad.undo()
    steps = names(office)
    assert undone(office, found) == BACK
    assert names(office) == steps


def doors_modified(archicad, given, first=lambda: None, then=lambda: None) -> dict:
    first()
    answer = modify_doors(archicad, given)
    then()
    return answer


@pytest.mark.parametrize("when", ["first", "then"])
def test_a_step_of_the_person_between_ours_is_never_taken_back(office, monkeypatch, when):
    their = partial(office.archicad.person_edits, wall_of_the_door(office), height=2.2)
    monkeypatch.setitem(TAPIR, "ModifyDoors", partial(doors_modified, **{when: their}))
    _, found = applied(office, steps=(moving(), widening(1.0)))
    elements, steps = office.archicad.elements, names(office)
    assert undone(office, found) == NOT_LAST
    assert (office.archicad.elements, names(office)) == (elements, steps)


def test_of_three_steps_with_one_name_only_the_last_can_be_taken_back(office):
    _, second, third = (applied(office, steps=(widening(width),))[1] for width in (1.0, 1.1, 1.2))
    elements, steps = office.archicad.elements, names(office)
    assert undone(office, second) == NOT_LAST | {"elements": [FIRST_DOOR]}
    assert (office.archicad.elements, names(office)) == (elements, steps)
    assert undone(office, third) == undone(office, second) == BACK


def undone_with_another_height(archicad, undo):
    step = undo()
    archicad.put(archicad.element(FIRST_DOOR).with_details(height=1.9))
    return step


def test_an_undo_that_leaves_something_different_says_so(office, monkeypatch):
    _, found = applied(office, setting())
    monkeypatch.setattr(
        office.archicad, "undo", partial(undone_with_another_height, office.archicad, office.archicad.undo)
    )
    assert undone(office, found) == {"takenBack": False, "why": "differs", "elements": [FIRST_DOOR]}


def test_the_rooms_updated_after_a_change_go_back_with_it(office):
    _, found = applied(office, setting())
    zone = next(one.guid for one in office.archicad.elements.values() if one.kind == "Zone")
    office.archicad.put(office.archicad.elements[zone].with_details(isManual=False, boundaryMethod="InnerEdge"))
    answer = office.workspace.result("zones", {"zones": [zone], "trail": found["trail"]})
    assert answer["trail"]["steps"][0] == found["trail"]["steps"][0]
    assert undone(office, {"trail": answer["trail"]}) == BACK
    assert names(office) == ["Person"]
