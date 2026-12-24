import json
from pathlib import Path

import pytest

from cad_connector import machine_policy as policy
from cad_connector.machine_policy import MachinePolicy, machine_policy, policy_from
from cad_connector.product import PRODUCT_NAME
from contract import REPOSITORY

CONTRACT = json.loads((REPOSITORY / "contracts" / "cad-machine-policy.json").read_text(encoding="utf-8"))


def placed(text: str) -> str:
    return text.replace("{productName}", PRODUCT_NAME).replace("{packageId}", policy.PACKAGE_ID)


def test_where_and_what_is_read_is_what_the_contract_says():
    assert placed(CONTRACT["windows"]["machine"]) == rf"HKEY_LOCAL_MACHINE\{policy.WINDOWS_KEY}"
    assert placed(CONTRACT["windows"]["person"]) == rf"HKEY_CURRENT_USER\{policy.WINDOWS_KEY}"
    assert placed(CONTRACT["macos"]["machine"]) == str(policy.MACOS_MACHINE)
    settings = CONTRACT["settings"]
    assert tuple(settings["Updates"]["values"]) == policy.UPDATES
    assert tuple(settings["Telemetry"]["values"]) == policy.TELEMETRY
    assert (settings["UpdateDelayDays"]["minimum"], settings["UpdateDelayDays"]["maximum"]) == (0, 365)
    assert MachinePolicy() == MachinePolicy(
        updates=settings["Updates"]["default"],
        update_delay_days=settings["UpdateDelayDays"]["default"],
        telemetry=settings["Telemetry"]["default"],
    )


def test_nothing_set_is_the_defaults():
    assert policy_from([]) == MachinePolicy()
    assert policy_from([{}, {}]) == MachinePolicy()


def test_the_machine_decides_before_the_person_setting_by_setting():
    machine = {"Updates": "off"}
    person = {"Updates": "automatic", "Telemetry": "errors", "UpdateDelayDays": 7}
    assert policy_from([machine, person]) == MachinePolicy(updates="off", update_delay_days=7, telemetry="errors")


@pytest.mark.parametrize(
    ("said", "read"),
    [
        ({"Updates": "Off"}, MachinePolicy()),
        ({"Updates": 0}, MachinePolicy()),
        ({"Telemetry": "none"}, MachinePolicy()),
        ({"UpdateDelayDays": "7"}, MachinePolicy()),
        ({"UpdateDelayDays": True}, MachinePolicy()),
        ({"UpdateDelayDays": -3}, MachinePolicy(update_delay_days=0)),
        ({"UpdateDelayDays": 4000}, MachinePolicy(update_delay_days=365)),
    ],
)
def test_a_setting_in_another_form_counts_as_unset(said, read):
    assert policy_from([said]) == read


def test_an_invalid_machine_setting_leaves_the_persons_valid_one():
    assert policy_from([{"Telemetry": "maybe"}, {"Telemetry": "off"}]).telemetry == "off"


def test_a_written_policy_is_read_for_tests_and_the_lab(tmp_path: Path, monkeypatch):
    written = tmp_path / "policy.json"
    written.write_text(json.dumps({"Updates": "notify", "Telemetry": "off"}), encoding="utf-8")
    monkeypatch.setenv("CAD_CONNECTOR_POLICY", str(written))
    assert machine_policy() == MachinePolicy(updates="notify", telemetry="off")


def test_an_unreadable_policy_is_the_defaults(tmp_path: Path, monkeypatch):
    written = tmp_path / "policy.json"
    written.write_text("{not json", encoding="utf-8")
    monkeypatch.setenv("CAD_CONNECTOR_POLICY", str(written))
    assert machine_policy() == MachinePolicy()
