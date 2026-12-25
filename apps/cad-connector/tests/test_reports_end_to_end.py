import json
import time

import pytest

from conftest import _open_office
from contract import REPOSITORY

pytestmark = pytest.mark.e2e
EXAMPLE = json.loads((REPOSITORY / "contracts" / "cad-install-outcome.json").read_text(encoding="utf-8"))["example"]
QUIET_SECONDS = 3.0


@pytest.fixture
def office_set(tmp_path, workspace, monkeypatch):
    def open_with(telemetry: str, outcome: str = "done"):
        (tmp_path / "policy.json").write_text(json.dumps({"Telemetry": telemetry}), encoding="utf-8")
        (tmp_path / "record.json").write_text(json.dumps({**EXAMPLE, "outcome": outcome}), encoding="utf-8")
        monkeypatch.setenv("CAD_CONNECTOR_POLICY", str(tmp_path / "policy.json"))
        monkeypatch.setenv("CAD_CONNECTOR_INSTALL_RECORD", str(tmp_path / "record.json"))
        return _open_office(tmp_path, workspace, 30)

    return open_with


def reports_after_quiet(office) -> list:
    office.workspace.wait_for(lambda request: request.instances and request.instances[0].model_revision)
    time.sleep(QUIET_SECONDS)
    return list(office.workspace.reports)


def test_with_telemetry_on_the_computer_tells_what_its_it_allows_and_how_it_was_installed(office_set):
    opened = office_set("on")
    office = next(opened)
    try:
        assert office.workspace.enrolled[-1].telemetry == "on"
        assert office.workspace.wait_for(lambda request: request.instances).request.telemetry == "on"
        assert {line["telemetry"] for line in office.connector.seen if line["type"] == "status"} == {"on"}
        with office.workspace.changed:
            assert office.workspace.changed.wait_for(lambda: office.workspace.reports, 30)
        (report,) = office.workspace.reports
        assert (report.telemetry, report.addon_version, report.archicad_language) == ("on", "0.1.0.148", "AUT")
        assert [one.outcome for one in report.installs] == ["done"]
    finally:
        next(opened, None)


def test_with_telemetry_errors_a_good_install_is_not_told(office_set):
    opened = office_set("errors")
    office = next(opened)
    try:
        assert office.workspace.syncs[-1].request.telemetry == "errors"
        assert reports_after_quiet(office) == []
    finally:
        next(opened, None)


def test_with_telemetry_errors_a_failed_install_is(office_set):
    opened = office_set("errors", outcome="archicad_open")
    office = next(opened)
    try:
        with office.workspace.changed:
            assert office.workspace.changed.wait_for(lambda: office.workspace.reports, 30)
        assert [one.outcome for one in office.workspace.reports[0].installs] == ["archicad_open"]
    finally:
        next(opened, None)


def test_with_telemetry_off_the_computer_sends_no_report_at_all(office_set):
    opened = office_set("off", outcome="no_rights")
    office = next(opened)
    try:
        assert office.workspace.enrolled[-1].telemetry == "off"
        assert all(one.request.telemetry == "off" for one in office.workspace.syncs)
        assert [line["telemetry"] for line in office.connector.seen if line["type"] == "status"][-1] == "off"
        assert reports_after_quiet(office) == []
        assert not any(path.endswith("/reports") for _, path in office.workspace.requests)
        assert office.workspace.syncs[-1].request.addon_version == "0.1.0.148", (
            "an update needs it, so every sync says it"
        )
    finally:
        next(opened, None)
