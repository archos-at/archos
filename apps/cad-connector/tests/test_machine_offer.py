import json
import os
import time
from datetime import UTC, datetime, timedelta

import pytest

from cad_connector import machine_offer, machine_outcomes, machine_updater, signed_release
from cad_connector.machine_offer import MachineOffer, hand_over, installer_outcomes, offer_from, person_key
from cad_connector.machine_outcomes import InstallerOutcome, OutcomeBook
from cad_connector.machine_policy import PACKAGE_ID, MachinePolicy
from cad_connector.product import PRODUCT_NAME
from cad_connector.signed_release import Untrusted, is_later, keys_from, verified
from contract import REPOSITORY
from signed_releases import ReleaseKey, manifest

CONTRACT = json.loads((REPOSITORY / "contracts" / "cad-machine-update.json").read_text(encoding="utf-8"))
NOW = datetime(2026, 12, 24, 22, 0, tzinfo=UTC)
RELEASE = {"keyId": "cad-release-1", "payload": "eyJzY2hlbWEiOjF9", "signature": "AAAA"}


def placed(text: str) -> str:
    return text.replace("{productName}", PRODUCT_NAME).replace("{packageId}", PACKAGE_ID)


def test_places_keys_and_limits_are_the_contracts():
    assert CONTRACT["releaseKeys"] == signed_release.PINNED
    assert placed(CONTRACT["windows"]["task"]) == machine_offer.UPDATER_TASK
    assert CONTRACT["windows"]["offers"] == r"%ProgramData%\WorkspacePanel\Offers"
    assert CONTRACT["windows"]["updater"] == r"%ProgramData%\WorkspacePanel\Updater"
    assert CONTRACT["macos"]["offers"] == str(machine_offer.MACOS_ROOT / "offers")
    assert CONTRACT["macos"]["updater"] == str(machine_offer.MACOS_ROOT / "updater")
    assert placed(CONTRACT["macos"]["daemon"]) == f"{PACKAGE_ID}.updater"
    assert CONTRACT["offer"]["maxBytes"] == machine_updater.OFFER_MAX_BYTES
    assert timedelta(days=CONTRACT["offer"]["freshDays"]) == machine_updater.OFFER_FRESH
    outcomes = CONTRACT["outcomes"]
    assert (outcomes["file"], outcomes["kept"]) == (machine_outcomes.FILE, machine_outcomes.KEPT)
    assert tuple(outcomes["outcomes"]) == machine_outcomes.OUTCOMES
    assert tuple(outcomes["reasons"]) == machine_outcomes.REASONS


def test_the_contracts_example_offer_is_what_a_connector_writes():
    example = CONTRACT["offer"]["example"]
    offer = offer_from(example["release"], example["installer"], example["withdrawn"])
    assert offer is not None
    assert json.loads(offer.document()) == example


def test_an_outcome_line_is_the_contracts_example():
    example = CONTRACT["outcomes"]["example"]
    line = InstallerOutcome(**example).line()
    assert line == json.dumps(example, separators=(",", ":"))


def test_a_signed_release_is_believed_and_names_its_installer():
    key = ReleaseKey()
    release = verified(key.sign(manifest("0.1.0.148", sha256="A" * 64)), keys_from({key.key_id: key.public}), "macos")
    assert (release.version, release.published_at, release.installer.file) == ("0.1.0.148", NOW, "installer.pkg")
    assert release.installer.sha256 == "a" * 64


@pytest.mark.parametrize(
    "changed",
    [
        {"schema": 2},
        {"version": "0.1.x"},
        {"publishedAt": "2026-12-24"},
        {"file": "../installer.pkg"},
        {"file": ".."},
        {"sha256": "abc"},
        {"bytes": 0},
        {"bytes": True},
        {"kind": "connector"},
    ],
)
def test_a_signed_manifest_is_still_checked_field_by_field(changed):
    key, said = ReleaseKey(), dict(changed)
    signed = key.sign(manifest(str(said.pop("version", "0.1.0.148")), **said))
    with pytest.raises(Untrusted):
        verified(signed, keys_from({key.key_id: key.public}), "macos")


def test_a_release_by_another_key_a_changed_payload_or_another_system_is_refused():
    key, stranger = ReleaseKey(), ReleaseKey()
    keys = keys_from({key.key_id: key.public})
    signed = key.sign(manifest("0.1.0.148"))
    with pytest.raises(Untrusted, match="key"):
        verified(key.sign(manifest("0.1.0.148"), "cad-release-9"), keys, "macos")
    with pytest.raises(Untrusted, match="signature"):
        verified(stranger.sign(manifest("0.1.0.148")), keys, "macos")
    with pytest.raises(Untrusted, match="signature"):
        verified({**signed, "payload": key.sign(manifest("0.1.0.149"))["payload"]}, keys, "macos")
    with pytest.raises(Untrusted, match="signature"):
        verified({**signed, "signature": signed["signature"][:-4]}, keys, "macos")
    with pytest.raises(Untrusted, match="manifest"):
        verified(signed, keys, "windows")
    with pytest.raises(Untrusted, match="key"):
        verified(signed, keys_from(signed_release.PINNED), "macos")


def test_versions_compare_part_by_part():
    assert is_later("0.1.0.10", "0.1.0.9")
    assert not is_later("0.1", "0.1.0.0")
    assert not is_later("0.1.0.7", "0.1.0.7")


@pytest.fixture
def machine(tmp_path, monkeypatch):
    monkeypatch.setenv(machine_offer.TEST_PLACE, str(tmp_path))
    (tmp_path / "offers").mkdir()
    (tmp_path / "updater").mkdir()
    return tmp_path


def test_an_offer_is_left_for_the_computer_once_and_refreshed_daily(machine):
    offer = MachineOffer(RELEASE, "https://downloads.example.com/installer.pkg", ("0.1.0.145",))
    path = machine / "offers" / f"{person_key()}.json"
    assert hand_over(offer, MachinePolicy())
    assert json.loads(path.read_text(encoding="utf-8"))["installer"] == offer.installer
    assert not hand_over(offer, MachinePolicy())
    stale = time.time() - machine_offer.REFRESH_SECONDS - 60
    os.utime(path, (stale, stale))
    assert hand_over(offer, MachinePolicy())


@pytest.mark.parametrize("updates", ["notify", "off"])
def test_where_updates_are_not_automatic_the_offer_is_taken_back(machine, updates):
    offer = MachineOffer(RELEASE, "https://downloads.example.com/installer.pkg")
    hand_over(offer, MachinePolicy())
    assert not hand_over(offer, MachinePolicy(updates=updates))
    assert list((machine / "offers").iterdir()) == []


def test_without_an_update_the_offer_is_taken_back(machine):
    hand_over(MachineOffer(RELEASE, "https://downloads.example.com/installer.pkg"), MachinePolicy())
    assert not hand_over(None, MachinePolicy())
    assert list((machine / "offers").iterdir()) == []


def test_only_a_whole_release_and_an_https_installer_make_an_offer():
    assert offer_from(None, "https://downloads.example.com/installer.pkg", []) is None
    assert offer_from(RELEASE, None, []) is None
    assert offer_from(RELEASE, "http://downloads.example.com/installer.pkg", []) is None
    assert offer_from({"keyId": "cad-release-1"}, "https://downloads.example.com/installer.pkg", []) is None


def test_without_the_computers_folders_nothing_is_left(tmp_path, monkeypatch):
    monkeypatch.setenv(machine_offer.TEST_PLACE, str(tmp_path / "missing"))
    assert not hand_over(MachineOffer(RELEASE, "https://downloads.example.com/installer.pkg"), MachinePolicy())


def test_the_updaters_outcomes_are_read_and_anything_else_passed_over(machine):
    book = OutcomeBook(machine / "updater" / machine_outcomes.FILE)
    book.add("0.1.0.148", "staged", None, NOW)
    book.add("0.1.0.148", "installed", "tapir_unsuitable", NOW)
    with (machine / "updater" / machine_outcomes.FILE).open("a", encoding="utf-8") as file:
        file.write('garbage\n{"version":"0.1.0.149","part":"connector","outcome":"installed","reason":null,"at":"x"}\n')
        file.write(
            '{"version":"0.1.0.149","part":"installer","outcome":"installed","reason":"made_up","at":"2026-12-24T22:00:00Z"}\n'
        )
    told = installer_outcomes()
    assert [(one.version, one.outcome, one.reason) for one in told] == [
        ("0.1.0.148", "staged", None),
        ("0.1.0.148", "installed", "tapir_unsuitable"),
    ]


def test_each_failure_doubles_the_pause_up_to_a_day(tmp_path):
    book = OutcomeBook(tmp_path / machine_outcomes.FILE)
    assert book.next_try("0.1.0.148") < NOW
    book.add("0.1.0.148", "failed", "download", NOW)
    assert book.next_try("0.1.0.148") == NOW + timedelta(hours=1)
    book.add("0.1.0.148", "rolled_back", "installer", NOW)
    assert book.next_try("0.1.0.148") == NOW + timedelta(hours=2)
    for _ in range(8):
        book.add("0.1.0.148", "failed", "installer", NOW)
    assert book.next_try("0.1.0.148") == NOW + timedelta(hours=24)
    assert book.next_try("0.1.0.149") < NOW
    book.add("0.1.0.148", "installed", None, NOW)
    assert book.next_try("0.1.0.148") < NOW


def test_the_book_keeps_its_latest_lines_and_settles_an_interrupted_run(tmp_path):
    path = tmp_path / machine_outcomes.FILE
    book = OutcomeBook(path)
    for index in range(machine_outcomes.KEPT + 3):
        book.add(f"0.1.0.{index}", "staged", None, NOW)
    book.add("0.1.0.148", "started", None, NOW)
    after = OutcomeBook(path)
    after.settle_interrupted(NOW)
    after.settle_interrupted(NOW)
    lines = OutcomeBook(path).lines
    assert len(lines) == machine_outcomes.KEPT
    assert (lines[-2].outcome, lines[-1].outcome, lines[-1].reason) == ("started", "failed", "interrupted")
