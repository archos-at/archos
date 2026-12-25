import base64
import json
import stat
import zipfile
from pathlib import Path, PurePosixPath
from typing import get_args

import pytest

from cad_connector import release, self_update, staged_versions, wire
from cad_connector.connector_archive import Unpackable, unpack_connector
from cad_connector.download import may_fetch
from cad_connector.machine_policy import MachinePolicy
from cad_connector.release import NotGenuine, keys_from, verified
from cad_connector.self_update import SelfUpdate
from cad_connector.staged_versions import StagedVersions
from cad_connector.update_outbox import UpdateOutbox
from cad_connector.wire import ReleaseEnvelope, Update
from contract import CONNECTOR, PIPE, REPOSITORY
from release_builds import KEY_ID, SigningKey, connector_release, frozen_connector, tool

RELEASE = json.loads((REPOSITORY / "contracts" / "cad-release.json").read_text(encoding="utf-8"))
EXAMPLE = RELEASE["example"]


@pytest.fixture
def key() -> SigningKey:
    return SigningKey.made()


def envelope_of(document: dict) -> ReleaseEnvelope:
    return ReleaseEnvelope.model_validate(document)


def test_the_example_of_the_contract_verifies_with_its_key_and_says_its_manifest():
    manifest = verified(envelope_of(EXAMPLE["envelope"]), keys_from(EXAMPLE["keys"]))
    assert (
        manifest.model_dump(by_alias=True, mode="json") | {"publishedAt": EXAMPLE["manifest"]["publishedAt"]}
        == (EXAMPLE["manifest"])
    )


def test_the_built_in_keys_are_the_contract_s_and_never_the_example_s():
    built_in = json.loads((REPOSITORY / "apps/cad-connector/src/cad_connector/release_keys.json").read_text())
    assert built_in == RELEASE["keys"]
    assert release.pinned_keys().keys() == RELEASE["keys"].keys()
    with pytest.raises(NotGenuine) as refused:
        verified(envelope_of(EXAMPLE["envelope"]), release.pinned_keys())
    assert refused.value.reason == "key"


def test_a_changed_payload_or_signature_is_refused(key):
    signed = tool.signed({"schema": 1, "version": "0.1.0.148"}, KEY_ID, key.private_pem)
    keys = keys_from({KEY_ID: key.public_pem})
    payload = base64.b64decode(signed["payload"]).replace(b"148", b"149")
    for changed in (
        signed | {"payload": base64.b64encode(payload).decode()},
        signed | {"signature": base64.b64encode(b"\0" * 64).decode()},
        signed | {"signature": base64.b64encode(b"\0" * 63).decode()},
        signed | {"signature": "not base64!"},
    ):
        with pytest.raises(NotGenuine) as refused:
            verified(envelope_of(changed), keys)
        assert refused.value.reason == "signature"


def test_a_release_signed_by_another_key_is_refused(key):
    signed = tool.signed(EXAMPLE["manifest"], KEY_ID, SigningKey.made().private_pem)
    with pytest.raises(NotGenuine) as refused:
        verified(envelope_of(signed), keys_from({KEY_ID: key.public_pem}))
    assert refused.value.reason == "signature"


@pytest.mark.parametrize(
    "changed", [{"schema": 2}, {"version": "0.1.0-beta"}, {"commit": "short"}, {"artifacts": [{"file": "../x.zip"}]}]
)
def test_a_genuine_manifest_of_another_shape_is_refused(key, changed):
    signed = tool.signed(EXAMPLE["manifest"] | changed, KEY_ID, key.private_pem)
    with pytest.raises(NotGenuine) as refused:
        verified(envelope_of(signed), keys_from({KEY_ID: key.public_pem}))
    assert refused.value.reason == "manifest"


def test_the_update_words_are_the_contract_s():
    updates = CONNECTOR["updates"]
    assert list(get_args(wire.UpdatePart)) == updates["parts"]
    assert list(get_args(wire.UpdateOutcomeKind)) == updates["outcomes"]
    assert list(get_args(wire.MachineUpdates)) == updates["machineUpdates"]
    assert updates["mostPerSync"] == wire.MOST_OUTCOMES_A_SYNC
    pattern = wire.UpdateOutcome.model_fields["reason"].annotation.__args__[0].__metadata__[0].pattern
    assert pattern == updates["reasonPattern"]
    assert set(get_args(staged_versions.BadReason)) == set(PIPE["versions"]["bad"]["reasons"])


def test_the_folders_and_the_exit_are_the_pipe_contract_s():
    versions, start = PIPE["versions"], PIPE["start"]
    assert start["newerExitCode"] == self_update.NEWER_EXIT_CODE
    assert versions["folder"] == staged_versions.VERSIONS
    assert (versions["verified"]["name"], versions["bad"]["name"]) == (staged_versions.VERIFIED, staged_versions.BAD)
    assert versions["program"] == [staged_versions.PROGRAM_FOLDER, "{program}"]
    assert list(staged_versions.BUILD_NUMBER) == versions["installedBuildNumber"]
    assert start["arguments"][-2:] == ["--pipe", "{pipe}"]


def stage(versions: StagedVersions, version: str, pipe: int = 1) -> staged_versions.Staged:
    partial = versions.partial_for(version)
    frozen_connector(partial / "built", int(version.split(".")[-1]))
    (partial / "built" / "cad-connector").rename(partial / "cad-connector")
    (partial / "built").rmdir()
    return versions.finish(partial, version, "a" * 64, pipe)


def test_a_bad_mark_takes_a_version_out_and_keeps_only_the_mark(tmp_path):
    versions = StagedVersions(tmp_path)
    stage(versions, "0.1.0.148")
    versions.mark_bad("0.1.0.148", "no_status")
    assert versions.healthy() == []
    (mark,) = versions.bad_marks()
    assert (mark.version, mark.reason, mark.told) == ("0.1.0.148", "no_status", False)
    versions.prune("0.1.0.140", None)
    assert [one.name for one in (tmp_path / "0.1.0.148").iterdir()] == ["bad"]
    versions.mark_told(mark)
    assert versions.bad_marks()[0].told


def packed(path: Path, entries: dict[str, tuple[int, bytes]]) -> Path:
    with zipfile.ZipFile(path, "w") as archive:
        for name, (mode, data) in entries.items():
            entry = zipfile.ZipInfo(name)
            entry.external_attr = mode << 16
            archive.writestr(entry, data)
    return path


BUILT = {
    "cad-connector/cad-connector": (stat.S_IFREG | 0o755, b"#!"),
    "cad-connector/cad-connector.exe": (stat.S_IFREG | 0o644, b"MZ"),
    "cad-connector/_internal/cad_connector/build_number": (stat.S_IFREG | 0o644, b"148"),
}


@pytest.mark.parametrize(
    "entry",
    [
        {"cad-connector/../outside": (stat.S_IFREG | 0o644, b"x")},
        {"/cad-connector/absolute": (stat.S_IFREG | 0o644, b"x")},
        {"cad-connector\\back": (stat.S_IFREG | 0o644, b"x")},
        {"cad-connector/escape": (stat.S_IFLNK | 0o777, b"../../outside")},
        {"cad-connector/rooted": (stat.S_IFLNK | 0o777, b"/etc/passwd")},
    ],
)
def test_unpacking_refuses_what_leaves_the_folder(tmp_path, entry):
    archive = packed(tmp_path / "bad.zip", BUILT | entry)
    with pytest.raises(Unpackable):
        unpack_connector(archive, tmp_path / "into", PurePosixPath("cad-connector"), 148)
    assert not (tmp_path / "outside").exists()


def test_unpacking_refuses_a_connector_of_another_build_or_none(tmp_path):
    archive = packed(tmp_path / "other.zip", BUILT)
    with pytest.raises(Unpackable):
        unpack_connector(archive, tmp_path / "a", PurePosixPath("cad-connector"), 149)
    with pytest.raises(Unpackable):
        unpack_connector(archive, tmp_path / "b", PurePosixPath("x86_64/cad-connector"), 148)
    (tmp_path / "broken.zip").write_bytes(b"PK not an archive")
    with pytest.raises(Unpackable):
        unpack_connector(tmp_path / "broken.zip", tmp_path / "c", PurePosixPath("cad-connector"), 148)


def test_the_connector_fetches_only_over_https_or_from_its_own_workspace():
    assert may_fetch("https://downloads.example.com/a.zip", "https://office.example.com")
    assert may_fetch("http://127.0.0.1:8080/a.zip", "http://127.0.0.1:8080")
    assert not may_fetch("http://downloads.example.com/a.zip", "https://office.example.com")
    assert not may_fetch("https://user:secret@downloads.example.com/a.zip", "https://office.example.com")
    assert not may_fetch("file:///etc/passwd", "https://office.example.com")


def updater(tmp_path: Path, key: SigningKey, policy: MachinePolicy | None = None, **more) -> SelfUpdate:
    given = {
        "version": "0.1.0.140",
        "versions": StagedVersions(tmp_path / "versions"),
        "outbox": UpdateOutbox(tmp_path / "updates.json"),
        "keys": keys_from({KEY_ID: key.public_pem}),
        "policy_read": lambda: policy or MachinePolicy(),
    }
    return SelfUpdate("https://office.example.com", 1, **(given | more))


def offer(tmp_path: Path, key: SigningKey, version: str = "0.1.0.148", **changed) -> Update:
    envelope, archive = connector_release(tmp_path, version, key, **changed)
    return Update.model_validate(
        {"release": envelope, "connector": f"https://downloads.example.com/{archive.name}", "withdrawn": []}
    )


@pytest.mark.parametrize(
    ("policy", "pipe"),
    [
        (MachinePolicy(updates="off"), 1),
        (MachinePolicy(updates="notify"), 1),
        (MachinePolicy(update_delay_days=365 * 100), 1),
        (MachinePolicy(), None),
    ],
)
def test_what_the_office_s_it_holds_back_is_not_taken(tmp_path, key, policy, pipe):
    updating = updater(tmp_path, key, policy)
    updating.pipe = pipe
    assert updating._offer_of(offer(tmp_path, key)) is None
    assert updating.outbox.pending() == []


def test_a_withdrawn_or_bad_version_is_never_taken(tmp_path, key):
    updating = updater(tmp_path, key)
    offered = offer(tmp_path, key)
    assert updating._offer_of(offered.model_copy(update={"withdrawn": ["0.1.0.148"]})) is None
    updating.versions.mark_bad("0.1.0.148", "no_status")
    assert updating._offer_of(offered) is None
    assert updating.outbox.pending() == []


def test_a_withdrawn_version_that_runs_goes_back_to_the_installed_connector(tmp_path, key):
    versions = StagedVersions(tmp_path / "versions")
    for build in (139, 140):
        stage(versions, f"0.1.0.{build}")
    updating = updater(tmp_path, key, versions=versions)
    assert updating._honour_withdrawn(["0.1.0.140"], tmp_path / "versions" / "0.1.0.140")
    assert versions.healthy() == []
    assert versions.is_bad("0.1.0.140")
    assert [(one.version, one.outcome) for one in updating.outbox.pending()] == [("0.1.0.140", "withdrawn")]
