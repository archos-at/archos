import time
from functools import partial

import pytest

from cad_simulator.alone import modify_doors
from cad_simulator.building import FIRST_DOOR
from cad_simulator.commands import TAPIR
from change_requests import change, fire_of, moving, setting

pytestmark = pytest.mark.e2e
INFO, NOTE = "project_set_project_info_field", "Der Bauherr steht dann auf jedem Plan."
CLIENT = {"command": INFO, "params": {"projectInfoId": "client", "projectInfoValue": "Berger"}, "note": NOTE}
BACK = {"takenBack": True, "why": None, "elements": []}


@pytest.fixture
def office(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements, archicad.window, archicad.active_story
    archicad.undo_steps = []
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


def test_a_step_that_archicad_names_itself_is_signed(office):
    _, found = applied(office, steps=(widening(1.0),))
    assert names(office) == ["Person", "Modify Doors", found["trail"]["name"]]


def test_the_person_sees_what_they_saw_before_it_was_taken_back(office):
    office.archicad.window, office.archicad.active_story = "FloorPlan", 0
    _, found = applied(office, setting())
    office.archicad.active_story = 2
    assert undone(office, found) == BACK
    assert (office.archicad.window, office.archicad.active_story) == ("FloorPlan", 2)


def test_what_undo_does_not_bring_back_is_named_before_anybody_decides(office):
    preview, found = applied(office, setting(), steps=(CLIENT,))
    for told in (preview, found):
        assert (told["takeBack"], told["stays"]) == ("partly", [NOTE])
    assert undone(office, found) == BACK
    assert (fire_of(office), office.archicad.project_info) == (None, {"client": "Berger"})


def test_steps_of_the_same_name_are_told_apart_across_one_that_leaves_none(office):
    before = office.archicad.elements
    _, found = applied(office, steps=(widening(1.0), CLIENT, widening(1.1)))
    assert (found["takeBack"], len(found["trail"]["steps"])) == ("partly", 3)
    assert undone(office, found) == BACK
    assert office.archicad.elements == before


def test_without_a_step_on_the_undo_list_nothing_is_promised(office):
    preview, found = applied(office, steps=(CLIENT,))
    assert (preview["takeBack"], found["takeBack"], found["stays"]) == ("not", "not", [NOTE])
    assert "trail" not in found


def test_a_step_the_person_did_since_is_never_undone(office):
    _, found = applied(office, setting(), steps=(moving(),))
    office.archicad.person_edits(wall_of_the_door(office), height=2.2)
    standing = office.archicad.elements
    assert undone(office, found) == {"takenBack": False, "why": "not_last", "elements": []}
    office.archicad.person_edits(FIRST_DOOR, height=2.2)
    assert undone(office, found) == {"takenBack": False, "why": "not_last", "elements": [FIRST_DOOR]}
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


def test_a_step_of_the_person_right_after_ours_breaks_the_proof(office, monkeypatch):
    their = partial(office.archicad.person_edits, wall_of_the_door(office), height=2.2)
    monkeypatch.setitem(TAPIR, "ModifyDoors", partial(doors_modified, then=their))
    _, found = applied(office, steps=(moving(), widening(1.0)))
    assert (found["takeBack"], found["stays"]) == ("not", ["Türen EG"])
    assert "trail" not in found


def test_a_step_of_the_person_right_before_ours_stays(office, monkeypatch):
    wall = wall_of_the_door(office)
    monkeypatch.setitem(
        TAPIR, "ModifyDoors", partial(doors_modified, first=partial(office.archicad.person_edits, wall, height=2.2))
    )
    _, found = applied(office, steps=(moving(), widening(1.0)))
    assert undone(office, found)["why"] == "differs"
    assert names(office)[-1] == "Person"
    assert office.archicad.elements[wall].details["height"] == 2.2


def test_an_undo_that_leaves_something_different_says_so(office, monkeypatch):
    _, found = applied(office, setting())
    monkeypatch.setattr(office.archicad, "undo", office.archicad.undo_steps.pop)
    assert undone(office, found) == {"takenBack": False, "why": "differs", "elements": [FIRST_DOOR]}


def test_the_rooms_updated_after_a_change_go_back_with_it(office):
    _, found = applied(office, setting())
    zone = next(one.guid for one in office.archicad.elements.values() if one.kind == "Zone")
    office.archicad.put(office.archicad.elements[zone].with_details(isManual=False, boundaryMethod="InnerEdge"))
    answer = office.workspace.result("zones", {"zones": [zone], "trail": found["trail"]})
    assert answer["trail"]["steps"][0] == found["trail"]["steps"][0]
    assert undone(office, {"trail": answer["trail"]}) == BACK
    assert names(office) == ["Person"]
