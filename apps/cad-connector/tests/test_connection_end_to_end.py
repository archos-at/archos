import os
import signal
import threading
import time
from pathlib import Path

import pytest

from cad_simulator.archicad import Interruption, Project
from cad_simulator.building import FIRST_DOOR
from change_requests import RATED, change, fire_of, rehearsed, setting
from fake_workspace import CODE, OFFICE, PERSON, TOKEN
from running_connector import RunningConnector, run_cli

pytestmark = pytest.mark.e2e


def wait_until(holds, seconds: float = 15) -> None:
    ends = time.monotonic() + seconds
    while not holds():
        assert time.monotonic() < ends, "It did not happen in time"
        time.sleep(0.02)


def is_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def wait_for_a_quiet_long_poll(office) -> None:
    wait_until(lambda: any(one.request.wait_seconds == 25 for one in office.workspace.syncs))
    office.workspace.wait_for(lambda request: request.instances[0].model_revision)


def test_a_sync_reports_the_open_project(office):
    office.workspace.wait_for(lambda request: request.instances and request.instances[0].model_revision)
    seen = office.workspace.instance()
    assert (seen.project_name, seen.project_kind) == ("Wohnhaus Lindengasse", "solo")
    assert (seen.archicad_version, seen.tapir_version, seen.warning) == ("30", "3.0.0", None)
    assert len(seen.project_key) == 64
    assert (seen.selection.count, seen.selection.guids) == (0, [])


def test_a_changed_selection_leaves_within_a_second(office):
    wait_for_a_quiet_long_poll(office)
    time.sleep(1)
    started = time.monotonic()
    office.archicad.person_selects(FIRST_DOOR)
    seen = office.workspace.wait_for(lambda request: request.instances[0].selection.count == 1)
    assert seen.at - started < 1.0
    assert seen.request.instances[0].selection.guids == [FIRST_DOOR]
    assert seen.request.instances[0].selection.types == {"Door": 1}


def test_a_call_on_its_way_survives_a_changed_selection(office):
    wait_for_a_quiet_long_poll(office)

    def select_and_be_heard() -> None:
        office.archicad.person_selects(FIRST_DOOR)
        office.workspace.wait_for(lambda request: request.instances[0].selection.count == 1)

    office.workspace.before_delivery = select_and_be_heard
    assert "stories" in office.workspace.result("overview")


def test_the_revision_moves_when_the_model_does(office):
    revision = office.workspace.wait_for(lambda request: request.instances[0].model_revision)
    before = revision.request.instances[0].model_revision
    office.archicad.person_edits(FIRST_DOOR, height=2.4)
    office.workspace.wait_for(lambda request: request.instances[0].model_revision not in (None, before))


def test_another_project_is_another_instance(office):
    before = office.workspace.instance()
    office.archicad.person_opens(Project("Schule", "C:\\Projekte\\Schule.pln"))
    error = office.workspace.error("overview", instance=before.instance_id)
    assert error["code"] == "unavailable"
    seen = office.workspace.wait_for(lambda now: now.instances and now.instances[0].project_name == "Schule")
    after = seen.request.instances[0]
    assert after.instance_id != before.instance_id
    assert after.project_key != before.project_key
    assert office.workspace.result("overview", instance=after.instance_id)["projectName"] == "Schule"


def test_a_closed_archicad_is_no_longer_reported(office):
    gone = office.workspace.instance().instance_id
    office.archicad.quit()
    office.server.stop()
    office.workspace.wait_for(lambda request: not request.instances)
    assert office.workspace.error("overview", instance=gone)["code"] == "unavailable"


def test_closing_archicad_is_told_at_once(office):
    office.workspace.instance()
    office.connector.say(type="quit")
    assert office.workspace.wait_for(lambda request: not request.instances, 5).request.busy


def test_a_workspace_that_wants_another_protocol_is_an_outdated_connector(office):
    office.workspace.refusals = [("/sync", 422)] * 2
    office.archicad.person_selects(FIRST_DOOR)
    assert office.connector.reaches("problem")["reason"] == "connector_outdated"
    assert office.connector.reaches("connected")["reason"] is None


def test_the_bound_project_is_named_to_the_add_on(office):
    key = office.workspace.instance().project_key
    office.workspace.bindings = [{"projectKey": key, "projectId": "7", "projectName": "Lindengasse 12"}]
    office.archicad.person_selects(FIRST_DOOR)
    office.workspace.place("overview")
    line = office.connector.hears(lambda line: line.get("projectName"))
    assert (line["state"], line["projectName"], line["personName"]) == ("connected", "Lindengasse 12", PERSON)


@pytest.mark.parametrize("status", [500, 503, 429])
def test_a_result_is_sent_again_until_it_is_taken_and_the_change_runs_once(office, status):
    wanted = rehearsed(office, change(setting()))
    office.workspace.refusals = [("/result", status), ("/result", status)]
    assert office.workspace.result("apply", wanted)["verified"] == 1
    assert fire_of(office) == RATED
    assert len(office.archicad.undo_steps) == 1


def test_a_file_is_sent_again_until_it_is_taken(office):
    office.workspace.refusals = [("/file", 503), ("/file", 502)]
    call = office.workspace.place("publish", {"fileName": "x.ifc", "translator": None})
    assert call.done.wait(30)
    assert call.outcome["result"]["bytes"] == len(call.file)


def test_a_file_on_its_way_does_not_hold_up_the_next_call(office):
    arriving = threading.Event()
    office.workspace.before_file = arriving.wait
    call = office.workspace.place("publish", {"fileName": "x.ifc", "translator": None})
    try:
        office.workspace.wait_for(lambda request: request.working_on and not request.busy)
        assert "stories" in office.workspace.result("overview")
        assert not call.done.is_set()
    finally:
        arriving.set()
    assert call.done.wait(30)
    assert call.outcome["outcome"] == "completed"


def test_a_file_the_workspace_refuses_is_a_fault_of_the_connector(office):
    office.workspace.refusals = [("/file", 413)]
    error = office.workspace.error("publish", {"fileName": "x.ifc", "translator": None})
    assert (error["code"], error["changed"]) == ("internal", "none")
    assert "413" in error["message"]


@pytest.mark.parametrize("status", [404, 409])
def test_a_call_the_workspace_settled_is_let_go(office, status):
    office.workspace.refusals = [("/result", status)]
    call = office.workspace.place("overview")
    assert call.done.wait(10)
    assert "stories" in office.workspace.result("overview")


def test_syncs_say_busy_while_a_call_runs(office):
    office.archicad.interruption = Interruption("IFCFileOperation", "dialog", after_running=True)
    call = office.workspace.place("publish", {"fileName": "x.ifc", "translator": None})
    first = office.workspace.wait_for(lambda request: request.busy)
    assert first.request.wait_seconds == 0
    wait_until(lambda: not office.archicad.no_dialog.is_set())
    office.archicad.close_dialog()
    assert call.done.wait(30)
    office.workspace.wait_for(lambda request: not request.busy)


def test_it_recovers_when_the_workspace_was_away(office):
    office.workspace.refusals = [("/sync", 503)] * 2
    office.archicad.person_selects(FIRST_DOOR)
    line = office.connector.reaches("offline")
    assert "503" in line["message"]
    office.connector.reaches("connected")
    assert "stories" in office.workspace.result("overview")


def test_an_ended_connection_is_forgotten(office):
    office.workspace.tokens.clear()
    office.connector.reaches("not-connected")
    wait_until(lambda: TOKEN not in (office.connector.folder / "keyring.json").read_text())
    syncs = len(office.workspace.syncs)
    time.sleep(3)
    assert len(office.workspace.syncs) == syncs


def end(office) -> None:
    with office.workspace.changed:
        office.workspace.tokens.clear()
        office.workspace.calls = [one for one in office.workspace.calls if one.delivered]
        office.workspace.changed.notify_all()


def test_a_connection_ended_while_it_waits_is_over_with_that_request(office):
    wait_for_a_quiet_long_poll(office)
    polls = office.workspace.polls
    end(office)
    office.connector.reaches("not-connected")
    assert office.workspace.polls == polls


@pytest.mark.parametrize("held_up_by", ["the way to it", "the person drawing"])
def test_a_change_on_its_way_is_not_written_once_the_connection_ended(office, held_up_by):
    wanted = rehearsed(office, change(setting()))
    before = fire_of(office)
    if held_up_by == "the person drawing":
        office.archicad.person_draws()
        call = office.workspace.place("apply", wanted)
        wait_until(lambda: call.delivered)
        end(office)
        time.sleep(1)
        office.archicad.person_finishes_drawing()
    else:
        office.workspace.before_delivery = lambda: end(office)
        call = office.workspace.place("apply", wanted)
    office.connector.reaches("not-connected")
    wait_until(lambda: "The answer to call" in office.connector.log())
    assert fire_of(office) == before
    assert office.archicad.undo_steps == []
    assert call.outcome is None


def test_the_rooms_after_a_change_are_not_updated_once_the_connection_ended(office):
    rooms = [one.guid for one in office.archicad.elements.values() if one.kind == "Zone"]
    office.workspace.before_delivery = lambda: end(office)
    office.workspace.place("zones", {"zones": rooms})
    office.connector.reaches("not-connected")
    wait_until(lambda: "The answer to call" in office.connector.log())
    assert office.archicad.commands_run.count("UpdateZones") == 0


def test_an_ended_computer_comes_back_only_with_a_new_code(office):
    end(office)
    office.connector.reaches("not-connected")
    office.connector.say(type="enroll", code=CODE)
    office.connector.hears(lambda line: line["type"] == "status" and line.get("message"))
    assert office.workspace.tokens == set()
    office.workspace.codes.add("made-afterwards")
    office.connector.say(type="enroll", code="made-afterwards")
    office.connector.hears(lambda line: line["type"] == "confirm")
    office.connector.say(type="confirmed", yes=True)
    office.connector.reaches("connected")
    assert "stories" in office.workspace.result("overview")


def test_leaving_tells_the_workspace(office):
    office.connector.say(type="leave")
    office.connector.reaches("not-connected")
    wait_until(lambda: office.workspace.tokens == set())
    assert ("DELETE", "/api/cad/connector/enroll") in office.workspace.requests


@pytest.mark.parametrize("ending", ["end of the pipe", "quit", "killed"])
def test_no_child_outlives_the_connector(office, ending):
    process, children = office.connector.process, office.connector.children()
    assert len(children) == 1
    if ending == "killed":
        process.send_signal(signal.SIGKILL)
    elif ending == "quit":
        office.connector.say(type="quit")
    else:
        process.stdin.close()
    process.wait(10)
    wait_until(lambda: not any(map(is_alive, children)), 5)
    shown = run_cli(office.connector.folder, "status", "--workspace", office.workspace.url)
    assert "The connector is not running." in shown.stdout
    assert process.returncode == (-signal.SIGKILL if ending == "killed" else 0)


def test_a_dead_bridge_is_started_again(office):
    before = office.connector.children()
    os.kill(before[0], signal.SIGKILL)
    wait_until(lambda: office.connector.children() not in ([], before))
    office.workspace.wait_for(lambda request: request.instances)
    wait_until(lambda: office.workspace.ask("overview")["outcome"] == "completed")


def test_secrets_and_model_content_stay_out_of_logs_and_the_pipe(office):
    wanted = rehearsed(office, change(setting()))
    office.workspace.result("apply", wanted)
    office.workspace.error("elements", {"columns": ["Geheimes Feld"]})
    process = Path(f"/proc/{office.connector.process.pid}")
    said = str(office.connector.seen) + office.connector.log()
    said += (process / "cmdline").read_text() + (process / "environ").read_text()
    for secret in (TOKEN, CODE, RATED, "Geheimes", "Türen EG", "Lindengasse"):
        assert secret not in said
    assert "Call " in office.connector.log()


def test_a_second_connector_follows_and_takes_over(office, workspace, tmp_path):
    second = RunningConnector(tmp_path, workspace)
    try:
        assert second.reaches("connected")["organizationName"] == OFFICE
        assert second.children() == []
        office.connector.stop()
        wait_until(lambda: len(second.children()) == 1)
        second.reaches("connected")
        assert "stories" in workspace.result("overview")
    finally:
        second.stop()
