import json
import os
import signal
import subprocess
import time
from datetime import timedelta

import pytest

from cad_simulator.archicad import Archicad, Project
from cad_simulator.server import start_server
from fake_workspace import CODE, OFFICE, PERSON, TOKEN, FakeWorkspace
from running_connector import PROGRAM, RunningConnector, environment, run_cli

pytestmark = pytest.mark.e2e


@pytest.fixture
def archicad():
    opened = Archicad()
    server = start_server(opened)
    yield opened
    server.stop()


@pytest.fixture
def connector(tmp_path, workspace):
    running = RunningConnector(tmp_path, workspace)
    yield running
    running.stop()


def test_nothing_leaves_before_the_person_confirmed(archicad, connector, workspace):
    connector.reaches("not-connected")
    connector.say(type="enroll", code=CODE)
    line = connector.hears(lambda line: line["type"] == "confirm")
    assert line == {"type": "confirm", "personName": PERSON, "organizationName": OFFICE}
    time.sleep(3)
    assert workspace.requests == [("POST", "/api/cad/connector/enroll")]
    assert not (connector.folder / "keyring.json").exists()
    connector.say(type="confirmed", yes=True)
    connector.reaches("connected")
    assert workspace.instance().project_name == "Wohnhaus Lindengasse"


def test_a_person_who_says_no_stays_unconnected(connector, workspace):
    connector.reaches("not-connected")
    connector.say(type="enroll", code=CODE)
    connector.hears(lambda line: line["type"] == "confirm")
    connector.say(type="confirmed", yes=False)
    connector.reaches("not-connected")
    assert workspace.tokens == set()
    assert workspace.syncs == []


def test_a_spent_code_and_a_strange_line_are_survived(connector, workspace):
    connector.reaches("not-connected")
    connector.say(type="dance")
    connector.say(type="enroll", code="spent")
    line = connector.hears(lambda line: line.get("message"))
    assert (line["state"], "Create a new one" in line["message"]) == ("not-connected", True)
    connector.say(type="enroll", code=CODE)
    connector.hears(lambda line: line["type"] == "confirm")


def test_without_tapir_the_reason_is_reported(tmp_path, workspace, archicad):
    archicad.tapir_version = None
    running = RunningConnector(tmp_path, workspace)
    try:
        running.enroll()
        seen = workspace.wait_for(lambda request: request.problems).request
        assert (seen.instances, seen.problems[0].reason) == ([], "missing_tapir")
    finally:
        running.stop()


def test_an_old_tapir_is_named_beside_the_model_it_belongs_to(tmp_path, workspace, archicad):
    archicad.tapir_version = "2.9.1"
    running = RunningConnector(tmp_path, workspace)
    try:
        running.enroll()
        seen = workspace.wait_for(lambda request: request.problems).request
        assert seen.problems[0].reason == "outdated_tapir"
        assert seen.problems[0].instance_id == seen.instances[0].instance_id
    finally:
        running.stop()


@pytest.mark.parametrize(
    ("version", "said"), [(24, "Tapir Add-On is not installed"), (31, "Archicad 31 is not supported.")]
)
def test_an_archicad_that_is_not_supported_is_named(tmp_path, workspace, version, said):
    server = start_server(Archicad(version=version))
    running = RunningConnector(tmp_path, workspace)
    try:
        running.enroll()
        seen = workspace.wait_for(lambda request: request.problems).request
        assert seen.instances == []
        assert said in seen.problems[0].message
        assert seen.problems[0].message.endswith("Archicad 25 to 30 are supported.")
    finally:
        running.stop()
        server.stop()


def test_a_wrong_clock_on_the_machine_does_not_shorten_a_call(tmp_path, archicad):
    workspace = FakeWorkspace(clock_shift=timedelta(hours=-2))
    running = RunningConnector(tmp_path, workspace)
    try:
        running.enroll()
        assert "stories" in workspace.result("overview", seconds=20)
    finally:
        running.stop()
        workspace.close()


def test_the_command_line_connects_runs_and_leaves(tmp_path, workspace, archicad):
    refused = run_cli(tmp_path, "connect", CODE, "--workspace", workspace.url, input="n\n")
    assert (refused.returncode, workspace.tokens) == (1, set())
    workspace.codes.add("second")
    connected = run_cli(tmp_path, "connect", "second", "--workspace", workspace.url, input="y\n")
    assert f"Connected with {PERSON}, {OFFICE}" in connected.stdout, connected.stderr
    assert "not running" in run_cli(tmp_path, "status").stdout
    program = [*PROGRAM, "run"]
    with subprocess.Popen(program, env=environment(tmp_path), stdout=subprocess.PIPE, text=True) as running:
        assert "stories" in workspace.result("overview")
        assert "running: connected" in run_cli(tmp_path, "status").stdout
        running.send_signal(signal.SIGTERM)
        shown = running.communicate(timeout=10)[0]
    assert running.returncode == 0
    assert f"connected as {PERSON}, {OFFICE}" in shown
    assert run_cli(tmp_path, "disconnect").stdout == "Disconnected.\n"
    assert workspace.tokens == set()
    assert "Not connected" in run_cli(tmp_path, "status").stdout
    assert TOKEN not in shown + connected.stdout + connected.stderr


def test_a_dialog_in_one_archicad_does_not_hold_up_the_other(tmp_path, workspace, archicad):
    other = Archicad(version=27, project=Project("Schule", "C:\\Projekte\\Schule.pln"))
    server = start_server(other)
    running = RunningConnector(tmp_path, workspace)
    try:
        running.enroll()
        seen = workspace.wait_for(lambda request: len(request.instances) == 2).request
        by_name = {one.project_name: one.instance_id for one in seen.instances}
        archicad.open_dialog()
        assert workspace.error("overview", instance=by_name["Wohnhaus Lindengasse"])["code"] == "unavailable"
        for _ in range(20):
            assert workspace.result("overview", instance=by_name["Schule"])["projectName"] == "Schule"
            time.sleep(0.3)
    finally:
        archicad.close_dialog()
        running.stop()
        server.stop()


@pytest.mark.parametrize("address", ["http://app.example.com", "ftp://localhost"])
def test_an_insecure_workspace_is_refused(tmp_path, address):
    ran = run_cli(tmp_path, "run", "--parent", "addon", "--workspace", address)
    assert ran.returncode == 1
    assert "https://" in ran.stderr
    assert ran.stdout == ""


def test_the_simulator_s_switches_work_from_the_command_line(tmp_path):
    program = [PROGRAM[0], "-m", "cad_simulator.cli"]
    options = {"env": os.environ | {"TMPDIR": str(tmp_path)}, "stdout": subprocess.PIPE, "text": True}
    with subprocess.Popen([*program, "run", "--archicad", "27", "--port", "19741"], **options) as running:
        assert "Archicad 27 with 88 elements on port 19741" in running.stdout.readline()
        turned = subprocess.run([*program, "turn", "--port", "19741", "select", "T-21"], check=True, **options)
        assert len(json.loads(turned.stdout)["selection"]) == 1
        running.terminate()
