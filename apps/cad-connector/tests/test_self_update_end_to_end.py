import json
import time
from pathlib import Path

import pytest

from cad_connector.release import TEST_KEYS
from cad_connector.self_update import NEWER_EXIT_CODE
from cad_simulator.archicad import Archicad
from cad_simulator.server import start_server
from fake_workspace import DOWNLOADS, FakeWorkspace
from release_builds import SigningKey, connector_release
from running_connector import RunningConnector

pytestmark = pytest.mark.e2e

LATER = "0.1.0.148"


@pytest.fixture
def archicad():
    opened = Archicad()
    server = start_server(opened)
    yield opened
    server.stop()


@pytest.fixture
def key() -> SigningKey:
    return SigningKey.made()


def offer(workspace: FakeWorkspace, folder: Path, version: str, signer: SigningKey, **how: object) -> dict:
    """Puts a release of the connector on offer in every sync answer; `how` spoils it the way a test needs."""
    tampered, withdrawn = how.pop("tampered", False), how.pop("withdrawn", [])
    envelope, archive = connector_release(folder / "release", version, signer, **how)
    data = archive.read_bytes()
    workspace.downloads[archive.name] = data[:100] + bytes([data[100] ^ 1]) + data[101:] if tampered else data
    workspace.update = {
        "release": envelope,
        "connector": f"{workspace.url}{DOWNLOADS}{archive.name}",
        "installer": None,
        "withdrawn": withdrawn,
    }
    return envelope


def started(folder: Path, workspace: FakeWorkspace, trusted: SigningKey) -> RunningConnector:
    return RunningConnector(folder, workspace, more={TEST_KEYS: str(trusted.trusted_in(folder))})


def connected(folder: Path, workspace: FakeWorkspace, trusted: SigningKey) -> RunningConnector:
    running = started(folder, workspace, trusted)
    running.enroll()
    return running


def told(workspace: FakeWorkspace, outcome: str, since: int = 0) -> list:
    sync = workspace.first_since(since, lambda request: any(one.outcome == outcome for one in request.updates))
    return [one for one in sync.request.updates if one.outcome == outcome]


def staged(folder: Path) -> list[str]:
    versions = folder / "home" / "versions"
    return sorted(one.name for one in versions.iterdir()) if versions.is_dir() else []


def test_a_later_genuine_connector_is_staged_and_the_add_on_is_asked_to_start_it(archicad, workspace, key, tmp_path):
    offer(workspace, tmp_path, LATER, key)
    connector = connected(tmp_path, workspace, key)
    try:
        assert connector.process.wait(60) == NEWER_EXIT_CODE
    finally:
        connector.stop()
    assert staged(tmp_path) == [LATER]
    folder = tmp_path / "home" / "versions" / LATER
    assert json.loads((folder / "verified.json").read_text())["version"] == LATER
    assert (folder / "cad-connector" / "_internal" / "cad_connector" / "build_number").read_text() == "148"
    assert (folder / "cad-connector" / "cad-connector").stat().st_mode & 0o111
    assert workspace.fetched == [(f"cad-connector-linux-{LATER}.zip", None)]
    before_the_restart = workspace.syncs_so_far()
    again = started(tmp_path, workspace, key)
    try:
        again.reaches("connected")
        assert [(one.version, one.part, one.reason) for one in told(workspace, "staged", before_the_restart)] == [
            (LATER, "connector", None)
        ]
        time.sleep(2)
        assert again.process.poll() is None, "a version staged before this one started asks for no restart"
    finally:
        again.stop()


@pytest.mark.parametrize(
    ("version", "how", "reason"),
    [
        (LATER, {"tampered": True}, "sha256"),
        (LATER, {"signer": "another"}, "signature"),
        (LATER, {"key_id": "cad-release-unknown"}, "key"),
        ("0.0.9.3", {}, "not_later"),
        (LATER, {"addonPipe": 2}, "pipe"),
    ],
    ids=["tampered-archive", "wrong-key", "unknown-key", "older-version", "other-pipe"],
)
def test_a_release_the_connector_must_not_take_is_refused_and_told(
    archicad, workspace, key, tmp_path, version, how, reason
):
    signer = SigningKey.made() if how.pop("signer", None) else key
    offer(workspace, tmp_path, version, signer, **how)
    connector = connected(tmp_path, workspace, key)
    try:
        assert [(one.version, one.reason) for one in told(workspace, "failed")] == [(version, reason)]
        assert connector.process.poll() is None
    finally:
        connector.stop()
    assert staged(tmp_path) == []


def test_a_withdrawn_version_is_never_fetched(archicad, workspace, key, tmp_path):
    offer(workspace, tmp_path, LATER, key, withdrawn=[LATER])
    connector = connected(tmp_path, workspace, key)
    try:
        workspace.wait_for(lambda request: "update" in request.accepts)
        time.sleep(2)
        assert connector.process.poll() is None
        assert workspace.fetched == []
        assert all(not sync.request.updates for sync in workspace.syncs)
    finally:
        connector.stop()
    assert staged(tmp_path) == []
