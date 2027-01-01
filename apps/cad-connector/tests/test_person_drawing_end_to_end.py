import time

import pytest

from cad_simulator import commands
from cad_simulator.building import FIRST_DOOR, PROPERTY
from change_requests import FIRE, change, moving, rehearsed, setting
from drawing_requests import placing_each

pytestmark = pytest.mark.e2e


@pytest.fixture
def office(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements
    archicad.window, archicad.active_story = "FloorPlan", 0
    yield shared_office
    archicad.person_finishes_drawing()
    archicad.elements, archicad.window = before, "3DModel"


def walls(office, story: int) -> list[str]:
    return [one.guid for one in office.archicad.elements.values() if (one.kind, one.story) == ("Wall", story)]


CHANGES = {
    "values": lambda office: change(setting("EI2 90-C")),
    "labels": lambda office: placing_each(walls(office, 0)[0], walls(office, 2)[0], text="T"),
}


def is_drawing(request) -> bool:
    return bool(request.instances) and request.instances[0].waiting == "drawing"


def draws_before(office, monkeypatch, command: str) -> None:
    """The person begins an input right before Archicad would have run this command."""
    run, waits = commands._answer, [command]

    def answer(archicad, request):
        name = (request.get("parameters") or {}).get("addOnCommandId", {}).get("commandName")
        given = (request.get("parameters") or {}).get("addOnCommandParameters") or {}
        if waits and name == command and not given.get("dryRun"):
            waits.clear()
            archicad.person_draws()
        return run(archicad, request)

    monkeypatch.setattr(commands, "_answer", answer)


@pytest.mark.parametrize("kind", CHANGES)
def test_a_change_waits_for_the_person_to_finish_drawing_and_then_goes_on(office, kind):
    wanted = rehearsed(office, CHANGES[kind](office))
    office.archicad.person_draws()
    began = time.monotonic()
    call = office.workspace.place("apply", wanted, seconds=60)
    told = office.workspace.wait_for(is_drawing)
    assert 3 < told.at - began < 9
    assert (told.request.busy, told.request.problems) == (True, [])
    assert not call.done.is_set()
    office.archicad.person_finishes_drawing()
    assert call.done.wait(30)
    assert call.outcome["outcome"] == "completed", call.outcome
    assert (call.outcome["result"]["verified"] > 0, call.outcome["result"]["unverified"]) == (True, 0)
    office.workspace.wait_for(lambda request: request.instances and request.instances[0].waiting is None)


def test_a_person_who_draws_until_the_end_is_told_so_and_nothing_was_changed(office):
    wanted, before = rehearsed(office, CHANGES["values"](office)), office.archicad.elements
    office.archicad.person_draws()
    call = office.workspace.place("apply", wanted, seconds=9)
    assert call.done.wait(20)
    error = call.outcome["error"]
    assert (error["code"], error["changed"]) == ("drawing", "none")
    assert "program status" not in error["message"]
    assert office.archicad.elements is before


@pytest.mark.parametrize(("kind", "command"), [("values", "ExecuteCommands"), ("labels", "CreateLabels")])
def test_what_the_person_did_meanwhile_is_seen_before_anything_is_written(office, monkeypatch, kind, command):
    wanted, before = rehearsed(office, CHANGES[kind](office)), len(office.archicad.undo_steps)
    draws_before(office, monkeypatch, command)
    call = office.workspace.place("apply", wanted, seconds=60)
    office.workspace.wait_for(is_drawing)
    assert len(office.archicad.undo_steps) == before
    if kind == "values":
        for one in wanted["properties"]:
            office.archicad.person_sets(one["guid"], PROPERTY[FIRE], "EI2 60-C")
    else:
        office.archicad.active_story = 1
    office.archicad.person_finishes_drawing()
    assert call.done.wait(30)
    if kind == "values":
        assert call.outcome["error"]["code"] == "drift"
    else:
        assert (call.outcome["result"]["unverified"], office.archicad.question_open) == (0, False)


def test_a_change_the_person_cut_short_by_drawing_says_what_is_open_and_can_be_taken_back(office, monkeypatch):
    wider = {"elementId": {"guid": FIRST_DOOR}, "width": 1.1}
    steps = (
        moving(),
        {"command": "elements_modify_doors", "params": {"doorsWithDetails": [wider]}, "note": "Die Tür wird breiter."},
    )
    office.archicad.undo_steps = []
    office.archicad.person_edits(FIRST_DOOR, height=2.05)
    wanted, before = rehearsed(office, change(setting(), steps=steps)), office.archicad.elements
    draws_before(office, monkeypatch, "ModifyDoors")
    call = office.workspace.place("apply", wanted, seconds=14)
    assert call.done.wait(30)
    office.archicad.person_finishes_drawing()
    found = call.outcome["result"]
    assert office.archicad.elements != before
    assert (found["verified"], found["unverified"]) == (0, 3)
    assert {one["field"] for one in found["notConfirmed"]} == {"moveVector.x", "width"}
    assert [(one["field"], one["message"]) for one in found["missed"]] == [(FIRE, "This was not carried out.")]
    assert found["takeBack"] == "whole"
    back = office.workspace.result("undo", {"trail": found["trail"]})
    assert (back["takenBack"], office.archicad.elements) == (True, before)
