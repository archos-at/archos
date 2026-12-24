import asyncio
import json
from dataclasses import dataclass, field
from types import SimpleNamespace

import pytest

from cad_connector import failures as failures_module
from cad_connector.failures import Failures
from cad_connector.machine_reports import Reporting
from cad_connector.wire import ReportRequest
from cad_connector.workspace import Unreachable
from contract import REPOSITORY
from test_failures import failing_at

EXAMPLE = json.loads((REPOSITORY / "contracts" / "cad-install-outcome.json").read_text(encoding="utf-8"))["example"]


@dataclass
class TakingWorkspace:
    origin: str = "https://office.example"
    reports: list[ReportRequest] = field(default_factory=list)
    down: bool = False

    async def send_report(self, token: str, report: ReportRequest) -> None:
        if self.down:
            raise Unreachable("down")
        self.reports.append(report)


class Archicad:
    def __init__(self, answer: dict | Exception) -> None:
        self.answer = answer

    async def call(self, command: str, params: dict | None = None, seconds: float = 0) -> dict:
        assert command == "app_get_product_info"
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def session_with(workspace: TakingWorkspace, *archicads: Archicad) -> SimpleNamespace:
    instances = {port: SimpleNamespace(archicad=one) for port, one in enumerate(archicads)}
    watch = SimpleNamespace(open_instances=SimpleNamespace(by_port=instances), nobody_asks=asyncio.Event())
    return SimpleNamespace(token="token", workspace=workspace, watch=watch)


@pytest.fixture
def computer(tmp_path, monkeypatch):
    def set_up(telemetry: str, outcome: str = "done") -> Failures:
        (tmp_path / "policy.json").write_text(json.dumps({"Telemetry": telemetry}), encoding="utf-8")
        (tmp_path / "record.json").write_text(json.dumps({**EXAMPLE, "outcome": outcome}), encoding="utf-8")
        monkeypatch.setenv("CAD_CONNECTOR_POLICY", str(tmp_path / "policy.json"))
        monkeypatch.setenv("CAD_CONNECTOR_INSTALL_RECORD", str(tmp_path / "record.json"))
        monkeypatch.setenv("CAD_CONNECTOR_HOME", str(tmp_path / "home"))
        store = Failures(tmp_path / "failures.json")
        monkeypatch.setattr(failures_module, "_computer", store)
        return store

    return set_up


def test_with_telemetry_on_the_computer_says_its_versions_and_language_once(computer):
    computer("on")
    workspace = TakingWorkspace()
    reporting = Reporting(session_with(workspace, Archicad({"version": 29, "languageCode": "AUT"})))
    assert asyncio.run(reporting.report_once())
    assert not asyncio.run(reporting.report_once())
    (report,) = workspace.reports
    assert (report.telemetry, report.addon_version, report.archicad_language) == ("on", "0.1.0.148", "AUT")
    assert [one.outcome for one in report.installs] == ["done"]


def test_with_telemetry_errors_only_what_failed_is_sent(computer):
    store = computer("errors")
    workspace = TakingWorkspace()
    reporting = Reporting(session_with(workspace, Archicad({"languageCode": "AUT"})))
    assert not asyncio.run(reporting.report_once())
    store.note(failing_at(10), "elements")
    assert asyncio.run(reporting.report_once())
    (report,) = workspace.reports
    assert (report.installs, [one.kind for one in report.failures]) == ([], ["KeyError"])


def test_with_telemetry_off_nothing_is_sent(computer):
    store = computer("off", outcome="no_rights")
    store.note(failing_at(10), "elements")
    workspace = TakingWorkspace()
    assert not asyncio.run(Reporting(session_with(workspace)).report_once())
    assert workspace.reports == []


def test_what_the_workspace_did_not_take_is_sent_again(computer):
    store = computer("errors", outcome="no_rights")
    store.note(failing_at(10), "elements")
    workspace = TakingWorkspace(down=True)
    reporting = Reporting(session_with(workspace))
    assert not asyncio.run(reporting.report_once())
    workspace.down = False
    assert asyncio.run(reporting.report_once())
    (report,) = workspace.reports
    assert ([one.outcome for one in report.installs], len(report.failures)) == (["no_rights"], 1)
    assert store.waiting() == []


@pytest.mark.parametrize("answer", [RuntimeError("busy"), {"languageCode": "deutsch"}, {}])
def test_a_language_archicad_does_not_say_plainly_stays_unknown(computer, answer):
    computer("on")
    workspace = TakingWorkspace()
    assert asyncio.run(Reporting(session_with(workspace, Archicad(answer))).report_once())
    assert workspace.reports[0].archicad_language is None
