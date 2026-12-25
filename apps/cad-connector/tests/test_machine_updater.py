import json
import os
import subprocess
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from cad_connector.machine_outcomes import FILE, OutcomeBook
from cad_connector.machine_policy import MachinePolicy
from cad_connector.machine_updater import FINISHER, MachineUpdate, finisher_arguments, is_kept_by, read_offers
from signed_releases import ReleaseKey, https_files, manifest, self_signed

NOW = datetime(2026, 12, 25, 9, 0, tzinfo=UTC)
PACKAGE = b"the newer package"


class Finished(Exception):
    pass


class FakeMac:
    def __init__(self) -> None:
        self.open: str | None = None
        self.team: str | None = None
        self.finished: list[tuple[Path, str]] = []

    def busy(self) -> str | None:
        return self.open

    def team_of(self, package: Path) -> str | None:
        return self.team

    def finish(self, package: Path, version: str, state: Path, kept_open: int):
        self.finished.append((package, version))
        raise Finished


@pytest.fixture
def server(tmp_path, monkeypatch):
    certificate, key = self_signed(tmp_path)
    monkeypatch.setenv("SSL_CERT_FILE", str(certificate))
    files = {"/installer.pkg": PACKAGE, "/tampered.pkg": b"the newer packagX", "/older.pkg": b"older"}
    with https_files(files, certificate, key) as address:
        yield address


@pytest.fixture
def key():
    return ReleaseKey()


@pytest.fixture
def mac():
    return FakeMac()


def computer(
    tmp_path: Path, key: ReleaseKey, mac: FakeMac, policy: MachinePolicy | None = None, team: str = ""
) -> MachineUpdate:
    state = tmp_path / "state"
    for folder in (state / "offers", state / "updater"):
        folder.mkdir(parents=True, exist_ok=True)
    (state / "settings.sh").write_text(f"package_version=0.1.0.7\npackage_team={team}\n", encoding="utf-8")
    (state / "release-keys.json").write_text(json.dumps({key.key_id: key.public}), encoding="utf-8")
    return MachineUpdate(
        state, mac=mac, policy=lambda: policy or MachinePolicy(), now=lambda: NOW, owner=os.getuid(), grace_seconds=0
    )


def offer(update: MachineUpdate, name: str, release: dict, installer: str, withdrawn=()) -> None:
    document = {"release": release, "installer": installer, "withdrawn": list(withdrawn)}
    (update.state / "offers" / f"{name}.json").write_text(json.dumps(document), encoding="utf-8")


def outcomes(update: MachineUpdate) -> list[tuple[str, str, str | None]]:
    return [(one.version, one.outcome, one.reason) for one in OutcomeBook(update.updater / FILE).lines]


def test_with_archicad_open_the_release_waits_downloaded_and_installs_once_it_closes(tmp_path, key, mac, server):
    update = computer(tmp_path, key, mac)
    offer(update, "person", key.sign(manifest("0.1.0.8", PACKAGE)), f"{server}/moved/installer.pkg")
    mac.open = "Archicad is open"
    assert update.once() == "0.1.0.8 waits until Archicad is closed"
    assert update.once() == "0.1.0.8 waits until Archicad is closed"
    assert outcomes(update) == [("0.1.0.8", "staged", None)]
    kept = list(update.downloads.iterdir())
    assert [one.read_bytes() for one in kept] == [PACKAGE]
    mac.open = None
    with pytest.raises(Finished):
        update.once()
    assert mac.finished == [(kept[0], "0.1.0.8")]
    assert outcomes(update)[-1] == ("0.1.0.8", "started", None)


def test_the_latest_later_release_not_withdrawn_is_taken(tmp_path, key, mac, server):
    update = computer(tmp_path, key, mac)
    offer(update, "one", key.sign(manifest("0.1.0.9", b"older")), f"{server}/older.pkg", withdrawn=["0.1.0.9"])
    offer(update, "two", key.sign(manifest("0.1.0.8", PACKAGE)), f"{server}/installer.pkg")
    offer(update, "three", key.sign(manifest("0.1.0.6", PACKAGE)), f"{server}/installer.pkg")
    with pytest.raises(Finished):
        update.once()
    assert [version for _, version in mac.finished] == ["0.1.0.8"]


@pytest.mark.parametrize(
    ("installer", "reason"),
    [("tampered.pkg", "checksum"), ("missing.pkg", "download"), ("older.pkg", "size")],
)
def test_an_installer_unlike_its_release_is_refused(tmp_path, key, mac, server, installer, reason):
    update = computer(tmp_path, key, mac)
    offer(update, "person", key.sign(manifest("0.1.0.8", PACKAGE)), f"{server}/{installer}")
    assert update.once().startswith("0.1.0.8 could not be fetched")
    assert outcomes(update) == [("0.1.0.8", "failed", reason)]
    assert list(update.downloads.iterdir()) == []
    assert update.once() == "0.1.0.8 failed before and is tried again later"


def test_a_package_of_another_team_is_refused_once_the_installed_one_was_signed(tmp_path, key, mac, server):
    update = computer(tmp_path, key, mac, team="ABCDE12345")
    offer(update, "person", key.sign(manifest("0.1.0.8", PACKAGE)), f"{server}/installer.pkg")
    mac.team = "ZYXWV98765"
    assert update.once() == "0.1.0.8 was refused: publisher"
    assert outcomes(update) == [("0.1.0.8", "failed", "publisher")]
    mac.team = "ABCDE12345"
    update.now = lambda: NOW + timedelta(hours=2)
    with pytest.raises(Finished):
        update.once()


def test_a_release_by_an_unknown_key_or_no_later_than_the_installed_is_not_an_offer(tmp_path, key, mac, server):
    update = computer(tmp_path, key, mac)
    offer(update, "stranger", ReleaseKey().sign(manifest("0.1.0.9", PACKAGE)), f"{server}/installer.pkg")
    offer(update, "older", key.sign(manifest("0.1.0.7", PACKAGE)), f"{server}/installer.pkg")
    offer(update, "plain", key.sign(manifest("0.1.0.9", PACKAGE)), "http://localhost/installer.pkg")
    assert update.once() == "no later release is offered"
    assert outcomes(update) == []


@pytest.mark.parametrize("updates", ["off", "notify"])
def test_where_it_set_updates_off_or_notify_nothing_is_installed(tmp_path, key, mac, server, updates):
    update = computer(tmp_path, key, mac, policy=MachinePolicy(updates=updates))
    offer(update, "person", key.sign(manifest("0.1.0.8", PACKAGE)), f"{server}/installer.pkg")
    assert update.once() == f"updates are {updates} here"
    assert outcomes(update) == []


def test_a_release_published_after_what_this_computer_s_clock_says_is_installed_where_it_set_no_delay(
    tmp_path, key, mac, server
):
    update = computer(tmp_path, key, mac)
    offer(
        update,
        "person",
        key.sign(manifest("0.1.0.8", PACKAGE, publishedAt="2026-12-25T12:00:00Z")),
        f"{server}/installer.pkg",
    )
    with pytest.raises(Finished):
        update.once()


def test_a_release_waits_the_days_it_set(tmp_path, key, mac, server):
    update = computer(tmp_path, key, mac, policy=MachinePolicy(update_delay_days=1))
    offer(update, "person", key.sign(manifest("0.1.0.8", PACKAGE)), f"{server}/installer.pkg")
    assert update.once() == "0.1.0.8 waits for the delay IT set"
    update.now = lambda: NOW + timedelta(days=1)
    with pytest.raises(Finished):
        update.once()


def test_test_keys_count_only_where_nobody_else_may_write(tmp_path, key, mac, server):
    update = computer(tmp_path, key, mac)
    offer(update, "person", key.sign(manifest("0.1.0.8", PACKAGE)), f"{server}/installer.pkg")
    (update.state / "release-keys.json").chmod(0o666)
    with pytest.raises(PermissionError):
        update.once()


def test_only_small_recent_plain_files_are_read_as_offers(tmp_path):
    folder = tmp_path / "offers"
    folder.mkdir()
    (folder / "fresh.json").write_text('{"installer": "x"}', encoding="utf-8")
    (folder / "old.json").write_text('{"installer": "x"}', encoding="utf-8")
    old = (NOW - timedelta(days=8)).timestamp()
    os.utime(folder / "old.json", (old, old))
    (folder / "large.json").write_text('{"x": "' + "a" * 70000 + '"}', encoding="utf-8")
    (folder / "broken.json").write_text("{", encoding="utf-8")
    (folder / "link.json").symlink_to(folder / "fresh.json")
    os.mkfifo(folder / "pipe.json")
    (folder / "other.txt").write_text('{"installer": "x"}', encoding="utf-8")
    now = datetime.fromtimestamp((folder / "fresh.json").stat().st_mtime, UTC)
    assert read_offers(folder, now) == [{"installer": "x"}]


def test_a_folder_others_may_write_is_trusted_only_with_its_sticky_bit(tmp_path):
    folder = tmp_path / "offers"
    folder.mkdir()
    folder.chmod(0o1733)
    assert is_kept_by(folder, os.getuid(), directory=True, shared=True)
    assert not is_kept_by(folder, os.getuid(), directory=True)
    folder.chmod(0o733)
    assert not is_kept_by(folder, os.getuid(), directory=True, shared=True)
    assert not is_kept_by(folder, os.getuid() + 1, directory=True)


@pytest.mark.parametrize(
    ("ends", "outcome"),
    [
        ("printf 'package_version=0.1.0.8\\n' > \"$settings\"", ("installed", None)),
        ("true", ("failed", "not_installed")),
        ("exit 1", ("failed", "installer")),
    ],
)
def test_the_finisher_writes_how_the_installer_ended(tmp_path, ends, outcome):
    package, settings = tmp_path / "new.pkg", tmp_path / "settings.sh"
    (tmp_path / "updater").mkdir()
    package.write_bytes(PACKAGE)
    settings.write_text("package_version=0.1.0.7\n", encoding="utf-8")
    program = tmp_path / "installer"
    program.write_text(f'#!/bin/bash\nsettings="{settings}"\n{ends}\n', encoding="utf-8")
    program.chmod(0o755)
    arguments = finisher_arguments(package, "0.1.0.8", tmp_path, str(program))
    subprocess.run(["bash", "-c", FINISHER, "finisher", *arguments], check=True)
    told = OutcomeBook(tmp_path / "updater" / FILE).lines
    assert [(one.version, one.outcome, one.reason) for one in told] == [("0.1.0.8", *outcome)]
    assert not package.exists()
