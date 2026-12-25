import json
import stat
import sys
from pathlib import Path

import pytest

from cad_connector.release import keys_from, verified
from cad_connector.wire import ReleaseEnvelope
from release_builds import COMMIT, KEY_ID, PUBLISHED, SigningKey, frozen_connector, tool


@pytest.fixture
def key() -> SigningKey:
    return SigningKey.made()


def release_folder(folder: Path, build: int = 148) -> Path:
    built = folder / "built"
    windows = frozen_connector(built / "windows", build)
    for processor in tool.PROCESSORS:
        frozen_connector(built / "macos" / processor, build)
    release = folder / "release"
    tool.pack_connector("windows", windows, release / tool.connector_archive_name("windows", f"0.1.0.{build}"))
    tool.pack_connector("macos", built / "macos", release / tool.connector_archive_name("macos", f"0.1.0.{build}"))
    installers = folder / "installers"
    (installers / "development-unsigned").mkdir(parents=True)
    (installers / "development-unsigned" / f"Setup-in-Archicad-0.1.0.{build}.exe").write_bytes(b"MZ" * 1000)
    (installers / f"Setup-in-Archicad-0.1.0.{build}.pkg").write_bytes(b"xar!" * 1000)
    tool.main(["place", *map(str, installers.rglob("Setup-*")), "--base", str(installers), "--into", str(release)])
    return release


def signed_folder(tmp_path: Path, key: SigningKey) -> Path:
    release = release_folder(tmp_path)
    private = tmp_path / "signing.pem"
    private.write_bytes(key.private_pem)
    arguments = ["--folder", str(release), "--build", "148", "--commit", COMMIT, "--key-id", KEY_ID]
    tool.main(["sign", *arguments, "--key-file", str(private), "--published-at", PUBLISHED])
    return release


def test_a_release_names_every_file_of_the_build_and_is_signed(tmp_path, key):
    release = signed_folder(tmp_path, key)
    manifest = tool.checked(release, {KEY_ID: key.public_pem})
    assert {field: manifest[field] for field in ("schema", "version", "commit", "publishedAt", "addonPipe")} == {
        "schema": 1,
        "version": "0.1.0.148",
        "commit": COMMIT,
        "publishedAt": PUBLISHED,
        "addonPipe": 1,
    }
    named = {(one["kind"], one["system"]): one["file"] for one in manifest["artifacts"]}
    assert named == {
        ("installer", "windows"): "development-unsigned-Setup-in-Archicad-0.1.0.148.exe",
        ("installer", "macos"): "Setup-in-Archicad-0.1.0.148.pkg",
        ("connector", "windows"): "cad-connector-windows-0.1.0.148.zip",
        ("connector", "macos"): "cad-connector-macos-0.1.0.148.zip",
    }
    for artifact in manifest["artifacts"]:
        assert artifact["bytes"] == (release / artifact["file"]).stat().st_size


def test_the_connector_takes_the_release_the_tool_signs(tmp_path, key):
    envelope = json.loads((signed_folder(tmp_path, key) / "release.json").read_text())
    manifest = verified(ReleaseEnvelope.model_validate(envelope), keys_from({KEY_ID: key.public_pem}))
    assert manifest.version == "0.1.0.148"
    assert manifest.artifact("connector", "macos").file == "cad-connector-macos-0.1.0.148.zip"


def test_a_changed_payload_another_key_or_a_changed_file_is_refused(tmp_path, key):
    release = signed_folder(tmp_path, key)
    envelope = json.loads((release / "release.json").read_text())
    other = tool.signed(tool.verified(envelope, {KEY_ID: key.public_pem}), KEY_ID, SigningKey.made().private_pem)
    with pytest.raises(tool.NotGenuine, match="signature"):
        tool.verified(other, {KEY_ID: key.public_pem})
    with pytest.raises(tool.NotGenuine, match="not pinned"):
        tool.verified(envelope, tool.pinned_keys())
    payload = tool.base64.b64decode(envelope["payload"]).replace(b"0.1.0.148", b"0.1.0.149")
    with pytest.raises(tool.NotGenuine, match="signature"):
        tool.verified(envelope | {"payload": tool.base64.b64encode(payload).decode()}, {KEY_ID: key.public_pem})
    with (release / "cad-connector-windows-0.1.0.148.zip").open("ab") as archive:
        archive.write(b"!")
    with pytest.raises(tool.NotGenuine, match="cad-connector-windows"):
        tool.checked(release, {KEY_ID: key.public_pem})
    (tmp_path / "signing.pub").write_text(key.public_pem)
    with pytest.raises(SystemExit, match="not genuine"):
        tool.main(
            ["check", "--folder", str(release), "--key-id", KEY_ID, "--public-key-file", str(tmp_path / "signing.pub")]
        )


def test_a_folder_without_every_part_is_not_signed(tmp_path, key):
    release = release_folder(tmp_path)
    (release / "cad-connector-macos-0.1.0.148.zip").unlink()
    with pytest.raises(SystemExit, match="one installer and one connector archive"):
        tool.artifacts_in(release)


def test_a_job_made_key_signs_and_its_public_half_checks(tmp_path):
    public = tool.made_key(tmp_path / "job.pem")
    release = release_folder(tmp_path)
    sign = ["sign", "--folder", str(release), "--build", "148", "--commit", COMMIT, "--key-id", "cad-release-build"]
    tool.main([*sign, "--key-file", str(tmp_path / "job.pem")])
    (tmp_path / "job.pub").write_text(public)
    tool.main(
        [
            "check",
            "--folder",
            str(release),
            "--key-id",
            "cad-release-build",
            "--public-key-file",
            str(tmp_path / "job.pub"),
        ]
    )
    if sys.platform != "win32":
        assert stat.S_IMODE((tmp_path / "job.pem").stat().st_mode) == 0o600
