import pytest

from cad_simulator.archicad import Interruption
from cad_simulator.building import FIRST_DOOR
from cad_simulator.drawing import draw_ground_floor
from change_requests import RATED, change, fire_of, rehearsed, setting
from drawing_requests import placing, renaming, rewriting

pytestmark = pytest.mark.e2e


@pytest.mark.parametrize("moment", ["before", "after"])
def test_archicad_quitting_during_an_apply_leaves_it_unknown(office, moment):
    wanted = rehearsed(office, change(setting()))
    office.archicad.interruption = Interruption("ExecuteCommands", "quit", after_running=moment == "after")
    error = office.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("unavailable", "unknown")
    assert office.archicad.commands_run.count("ExecuteCommands") == 3


def test_archicad_quitting_during_a_rehearsal_changed_nothing(office):
    office.archicad.interruption = Interruption("GetTypedPropertyValuesOfElements", "quit", after_running=False)
    error = office.workspace.error("rehearse", change(setting()))
    assert (error["code"], error["changed"]) == ("unavailable", "none")


def test_an_apply_that_was_sent_and_not_answered_in_time_is_unknown(office):
    wanted = rehearsed(office, change(setting()))
    office.archicad.interruption = Interruption("ExecuteCommands", "dialog", after_running=True)
    error = office.workspace.error("apply", wanted, seconds=8)
    assert (error["code"], error["changed"]) == ("timeout", "unknown")
    office.archicad.close_dialog()
    assert fire_of(office) == RATED
    assert office.archicad.commands_run.count("ExecuteCommands") == 3


@pytest.mark.parametrize("kind", ["overview", "rehearse", "apply"])
def test_an_open_dialog_is_unavailable_and_passes(office, kind):
    asked = {"overview": {}, "rehearse": change(setting()), "apply": rehearsed(office, change(setting()))}[kind]
    office.archicad.open_dialog()
    error = office.workspace.error(kind, asked)
    assert (error["code"], error["changed"]) == ("unavailable", "none")
    assert "dialog" in error["message"]
    seen = office.workspace.wait_for(lambda request: request.problems)
    assert seen.request.problems[0].reason == "not_answering"
    assert seen.request.problems[0].instance_id == seen.request.instances[0].instance_id
    office.archicad.close_dialog()
    office.workspace.wait_for(lambda request: not request.problems)
    assert office.workspace.ask(kind, asked)["outcome"] == "completed"


def test_a_call_past_its_deadline_runs_nothing(office):
    ran = office.archicad.commands_run.count("ExecuteCommands")
    error = office.workspace.error("apply", {**change(setting()), "basis": "0" * 64}, seconds=1)
    assert (error["code"], error["changed"]) == ("timeout", "none")
    assert office.archicad.commands_run.count("ExecuteCommands") == ran


def _drawing_change(archicad, command: str) -> dict:
    if command == "ModifyLabels":
        return rewriting((draw_ground_floor(archicad)["typed label"], "EI2 60-C"))
    if command == "CreateLabels":
        return placing(FIRST_DOOR, text="T")
    return renaming(*((guid, {"newName": f"E-{at}"}) for at, guid in enumerate(archicad.layouts)))


@pytest.mark.parametrize("moment", ["before", "after"])
@pytest.mark.parametrize("command", ["ModifyLabels", "CreateLabels", "RenameNavigatorItem"])
def test_archicad_quitting_during_a_drawing_change_leaves_it_unknown(office, command, moment):
    wanted = rehearsed(office, _drawing_change(office.archicad, command))
    office.archicad.interruption = Interruption(command, "quit", after_running=moment == "after")
    error = office.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("unavailable", "unknown")
    assert office.archicad.commands_run.count(command) == 1


def test_a_drawing_change_that_was_sent_and_not_answered_in_time_is_unknown(office):
    label = draw_ground_floor(office.archicad)["typed label"]
    wanted = rehearsed(office, rewriting((label, "EI2 60-C")))
    office.archicad.interruption = Interruption("ModifyLabels", "dialog", after_running=True)
    error = office.workspace.error("apply", wanted, seconds=8)
    assert (error["code"], error["changed"]) == ("timeout", "unknown")
    office.archicad.close_dialog()
    assert office.archicad.elements[label].details["rawText"] == "EI2 60-C"
    assert office.archicad.commands_run.count("ModifyLabels") == 1
