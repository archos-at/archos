import json
from pathlib import Path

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


def test_the_machine_decides_before_the_person_setting_by_setting():
    machine = {"Updates": "off"}
    person = {"Updates": "automatic", "Telemetry": "errors", "UpdateDelayDays": 7}
    assert policy_from([machine, person]) == MachinePolicy(updates="off", update_delay_days=7, telemetry="errors")


def test_an_unreadable_policy_is_the_defaults(tmp_path: Path, monkeypatch):
    written = tmp_path / "policy.json"
    written.write_text("{not json", encoding="utf-8")
    monkeypatch.setenv("CAD_CONNECTOR_POLICY", str(written))
    assert machine_policy() == MachinePolicy()
