import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import psutil
import pytest

from cad_connector.credentials import SERVICE
from cad_simulator.archicad import Archicad
from cad_simulator.building import FIRST_DOOR
from cad_simulator.schema_check import PINS
from cad_simulator.server import start_server
from change_requests import RATED, change, fire_of, rehearsed, setting
from conftest import Office
from fake_workspace import OFFICE, PERSON, TOKEN
from running_connector import RunningConnector, run_cli

BUILD = os.environ.get("CAD_CONNECTOR_BUILD")
pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(BUILD is None, reason="CAD_CONNECTOR_BUILD names no folder built by PyInstaller"),
]
NAME = "cad-connector.exe" if sys.platform == "win32" else "cad-connector"


@pytest.fixture(scope="module")
def program(tmp_path_factory) -> tuple[str, ...]:
    copy = tmp_path_factory.mktemp("installed") / "cad-connector"
    shutil.copytree(BUILD, copy, symlinks=True)
    shutil.copy(Path(__file__).parent / "file_keyring.py", copy / "_internal")
    return (str(copy / NAME),)


@pytest.mark.parametrize("version", [25, 30])
def test_the_frozen_program_reads_changes_and_publishes(tmp_path, workspace, program, version):
    archicad = Archicad(version=version)
    server = start_server(archicad)
    connector = RunningConnector(tmp_path, workspace, program)
    office = Office(archicad, server, workspace, connector)
    try:
        connector.enroll()
        assert workspace.result("overview")["elementCounts"]["Door"] == 16
        assert workspace.result("commands", {"keywords": ["stairs"]})["commands"]
        preview = {"elementId": {"guid": FIRST_DOOR}, "imageType": "3D", "width": 2000, "height": 1500}
        seen = workspace.result("call", {"name": "elements_get_element_preview_image", "params": preview})
        assert seen["answer"]["images"][0]["base64"]
        assert workspace.result("apply", rehearsed(office, change(setting())))["verified"] == 1
        assert fire_of(office) == RATED
        assert workspace.result("publish", {"fileName": "x.ifc"})["bytes"] > 1000
        children = [psutil.Process(one) for one in connector.children()]
        assert [name for one in children if (name := Path(one.exe()).name) != "conhost.exe"] == [NAME]
        connector.process.stdin.close()
        assert connector.process.wait(10) == 0
        assert psutil.wait_procs(children, 5)[1] == []
    finally:
        connector.stop()
        server.stop()


def test_the_frozen_command_line_connects_and_leaves(tmp_path, workspace, program):
    code = next(iter(workspace.codes))
    connected = run_cli(tmp_path, "connect", code, "--yes", "--workspace", workspace.url, program=program)
    assert f"Connected with {PERSON}, {OFFICE}" in connected.stdout, connected.stderr
    assert TOKEN in (tmp_path / "keyring.json").read_text()
    assert "Connected with" in run_cli(tmp_path, "status", program=program).stdout
    assert run_cli(tmp_path, "disconnect", program=program).stdout == "Disconnected.\n"
    assert workspace.tokens == set()


def in_keychain(origin: str) -> bool:
    search = ["security", "find-generic-password", "-s", SERVICE, "-a", origin]
    return subprocess.run(search, capture_output=True).returncode == 0


@pytest.mark.skipif(sys.platform != "darwin", reason="the Keychain is on macOS")
def test_the_frozen_program_keeps_its_credential_in_the_keychain(tmp_path, workspace, program):
    code = next(iter(workspace.codes))
    connected = run_cli(
        tmp_path, "connect", code, "--yes", "--workspace", workspace.url, program=program, own_store=True
    )
    assert f"Connected with {PERSON}, {OFFICE}" in connected.stdout, connected.stderr
    assert in_keychain(workspace.url)
    assert not (tmp_path / "keyring.json").exists()
    assert "Connected with" in run_cli(tmp_path, "status", program=program, own_store=True).stdout
    assert run_cli(tmp_path, "disconnect", program=program, own_store=True).stdout == "Disconnected.\n"
    assert not in_keychain(workspace.url)


def test_what_the_licences_of_others_ask_for_comes_with_the_program():
    folder = Path(BUILD)
    assert "GNU Lesser General Public License" in (folder / "NOTICE.txt").read_text(encoding="utf-8")
    assert "Version 2.1" in (folder / "licenses" / "LICENSE_GEOS").read_text(encoding="utf-8")
    pinned = json.loads(PINS.read_text(encoding="utf-8"))["geos"]
    source = folder / "licenses" / f"geos-{pinned['version']}.tar.bz2"
    assert hashlib.sha256(source.read_bytes()).hexdigest() == pinned["sha256"]
    without = [
        one.name for one in folder.glob("_internal/*.dist-info") if not any(map(tells_its_licence, one.rglob("*")))
    ]
    assert [one for one in without if not one.startswith("cad_connector-")] == []


def tells_its_licence(file: Path) -> bool:
    return file.is_file() and any(word in str(file).lower() for word in ("license", "licence", "copying"))
