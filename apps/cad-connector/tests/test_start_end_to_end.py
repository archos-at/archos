import signal
import subprocess
import time

import pytest

from cad_simulator.archicad import Archicad, Highlight, Project
from cad_simulator.building import FIRST_DOOR
from cad_simulator.server import start_server
from fake_workspace import CODE, OFFICE, PERSON, TOKEN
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


def test_without_tapir_the_reason_is_reported(tmp_path, workspace, archicad):
    archicad.tapir_version = None
    running = RunningConnector(tmp_path, workspace)
    try:
        running.enroll()
        seen = workspace.wait_for(lambda request: request.problems).request
        assert (seen.instances, seen.problems[0].reason) == ([], "missing_tapir")
    finally:
        running.stop()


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


@pytest.mark.parametrize("address", ["http://app.example.com", "ftp://localhost"])
def test_an_insecure_workspace_is_refused(tmp_path, address):
    ran = run_cli(tmp_path, "run", "--parent", "addon", "--workspace", address)
    assert ran.returncode == 1
    assert "https://" in ran.stderr
    assert ran.stdout == ""


def is_plain(archicad: Archicad, seconds: float = 30) -> bool:
    until = time.monotonic() + seconds
    while archicad.highlight.colors and time.monotonic() < until:
        time.sleep(0.1)
    return not archicad.highlight.colors


def test_a_highlight_from_before_the_start_or_the_last_project_does_not_stay(archicad, connector, workspace):
    archicad.highlight = Highlight({FIRST_DOOR: (217, 45, 32, 255)}, (128, 128, 128, 128))
    connector.enroll()
    assert is_plain(archicad)
    workspace.result("show", {"groups": [{"guids": [FIRST_DOOR]}]})
    time.sleep(1)
    assert FIRST_DOOR in archicad.highlight.colors, "a highlight of its own stays until the person ends it"
    archicad.person_opens(Project("Haus", "C:\\Projekte\\Haus.pln"))
    assert is_plain(archicad)
