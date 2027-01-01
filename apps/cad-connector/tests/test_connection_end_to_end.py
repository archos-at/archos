import os
import signal
import time
from pathlib import Path

import pytest

from cad_simulator.building import FIRST_DOOR
from cad_simulator.schema_check import TAPIR_VERSION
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


def test_a_sync_reports_the_open_project(office):
    office.workspace.wait_for(lambda request: request.instances and request.instances[0].model_revision)
    seen = office.workspace.instance()
    assert (seen.project_name, seen.project_kind) == ("Wohnhaus Lindengasse", "solo")
    assert (seen.archicad_version, seen.tapir_version, seen.warning) == ("30", TAPIR_VERSION, None)
    assert len(seen.project_key) == 64
    assert (seen.selection.count, seen.selection.guids) == (0, [])


def test_a_workspace_that_wants_another_protocol_is_an_outdated_connector(office):
    office.workspace.refusals = [("/sync", 422)] * 2
    office.archicad.person_selects(FIRST_DOOR)
    assert office.connector.reaches("problem")["reason"] == "connector_outdated"
    assert office.connector.reaches("connected")["reason"] is None


@pytest.mark.parametrize("status", [200, 302, 401, 403])
def test_a_network_that_answers_in_place_of_the_workspace_is_no_outdated_connector_and_no_ended_connection(
    office, status
):
    office.workspace.answers_in_between = [status] * 2
    office.archicad.person_selects(FIRST_DOOR)
    line = office.connector.reaches("offline")
    assert line["reason"] is None
    assert office.connector.reaches("connected")["personName"] == PERSON


@pytest.mark.parametrize("status", [500, 503, 429])
def test_a_result_is_sent_again_until_it_is_taken_and_the_change_runs_once(office, status):
    wanted = rehearsed(office, change(setting()))
    office.workspace.refusals = [("/result", status), ("/result", status)]
    assert office.workspace.result("apply", wanted)["verified"] == 1
    assert fire_of(office) == RATED
    assert len(office.archicad.undo_steps) == 1


def test_it_recovers_when_the_workspace_was_away(office):
    office.workspace.refusals = [("/sync", 503)] * 2
    office.archicad.person_selects(FIRST_DOOR)
    line = office.connector.reaches("offline")
    assert "503" in line["message"]
    office.connector.reaches("connected")
    assert "stories" in office.workspace.result("overview")


def end(office) -> None:
    with office.workspace.changed:
        office.workspace.tokens.clear()
        office.workspace.calls = [one for one in office.workspace.calls if one.delivered]
        office.workspace.changed.notify_all()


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
