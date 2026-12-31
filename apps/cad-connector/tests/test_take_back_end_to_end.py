from functools import partial

import pytest

from cad_connector import change_run, undo_history
from cad_simulator.alone import modify_doors
from cad_simulator.building import FIRST_DOOR
from cad_simulator.commands import TAPIR
from change_requests import change, moving, setting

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


def test_without_a_step_on_the_undo_list_nothing_is_promised(office):
    preview, found = applied(office, steps=(CLIENT,))
    assert (preview["takeBack"], found["takeBack"]) == ("not", "not")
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


def test_changes_are_taken_back_from_the_last_to_the_first_even_within_one_second(office, monkeypatch):
    monkeypatch.setattr(undo_history, "undo_name", "ARCHOS: {} · 10:00:00".format)
    monkeypatch.setattr(change_run, "undo_name", undo_history.undo_name)
    stood, made = [office.archicad.elements], []
    for steps in ((moving(),), (moving(), widening(1.2)), (widening(1.3),), (deleting(wall_of_the_door(office)),)):
        made.append(applied(office, steps=steps)[1])
        stood.append(office.archicad.elements)
    assert [undone(office, one)["why"] for one in made[:-1]] == ["not_last"] * 3
    assert office.archicad.elements == stood.pop()
    for found, before in zip(reversed(made), reversed(stood), strict=True):
        assert undone(office, found) == undone(office, found) == BACK
        assert office.archicad.elements == before
    assert names(office) == ["Person"]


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
