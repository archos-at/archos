import threading
import time

import pytest

from cad_simulator import commands
from cad_simulator.building import PROPERTY
from change_requests import FIRE, change, rehearsed, setting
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


def test_a_short_input_is_waited_for_without_a_word(office):
    wanted = rehearsed(office, CHANGES["values"](office))
    office.archicad.person_draws()
    threading.Timer(1.5, office.archicad.person_finishes_drawing).start()
    seen = len(office.workspace.syncs)
    assert office.workspace.result("apply", wanted)["unverified"] == 0
    assert not [one for one in office.workspace.syncs[seen:] if is_drawing(one.request)]


def test_a_person_who_draws_until_the_end_is_told_so_and_nothing_was_changed(office):
    wanted, before = rehearsed(office, CHANGES["values"](office)), office.archicad.elements
    office.archicad.person_draws()
    call = office.workspace.place("apply", wanted, seconds=9)
    assert call.done.wait(20)
    error = call.outcome["error"]
    assert (error["code"], error["changed"]) == ("drawing", "none")
    assert "program status" not in error["message"]
    assert office.archicad.elements is before


@pytest.mark.parametrize("kind", ["rehearse", "elements", "show"])
def test_reading_and_showing_wait_too(office, kind):
    given = {
        "rehearse": CHANGES["values"](office),
        "elements": {"types": ["Wall"]},
        "show": {"groups": [{"color": "#FF0000", "guids": walls(office, 0)[:1]}]},
    }[kind]
    office.archicad.person_draws()
    call = office.workspace.place(kind, given, seconds=30)
    assert not call.done.wait(2)
    office.archicad.person_finishes_drawing()
    assert call.done.wait(20)
    assert call.outcome["outcome"] == "completed", call.outcome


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


def test_the_open_project_stays_the_same_while_the_person_draws(office):
    known = office.workspace.syncs[-1].request.instances[0]
    office.archicad.person_draws()
    seen = len(office.workspace.syncs)
    time.sleep(12)
    office.archicad.person_finishes_drawing()
    office.workspace.result("elements", {"types": ["Wall"]})
    later = [one.request.instances for one in office.workspace.syncs[seen:]]
    assert later and all([one.instance_id for one in some] == [known.instance_id] for some in later)
    assert {(one.project_name, one.waiting) for some in later for one in some} == {(known.project_name, None)}
