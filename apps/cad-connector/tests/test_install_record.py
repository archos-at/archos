import json
import sys
from typing import get_args

import pytest

from cad_connector import install_record
from cad_connector.install_record import InstallsReported, install_record_path, installed_addon, last_install
from cad_connector.machine_reports import kept_installs
from cad_connector.wire import InstallOutcome, InstallRecord
from contract import REPOSITORY

CONTRACT = json.loads((REPOSITORY / "contracts" / "cad-install-outcome.json").read_text(encoding="utf-8"))
EXAMPLE = CONTRACT["example"]


def test_the_record_is_read_where_the_contract_puts_it(monkeypatch):
    monkeypatch.delenv("CAD_CONNECTOR_INSTALL_RECORD", raising=False)
    monkeypatch.setenv("PROGRAMDATA", "C:\\ProgramData")
    monkeypatch.setattr(sys, "platform", "win32")
    windows = CONTRACT["windows"].replace("%ProgramData%", "C:\\ProgramData")
    assert str(install_record_path()).replace("/", "\\") == windows
    monkeypatch.setattr(sys, "platform", "darwin")
    assert str(install_record_path()) == CONTRACT["macos"]
    monkeypatch.setattr(sys, "platform", "linux")
    assert install_record_path() is None


def test_the_outcomes_and_the_example_are_the_contract_s():
    assert set(get_args(InstallOutcome)) == CONTRACT["outcomes"].keys()
    assert InstallRecord.model_validate(EXAMPLE).model_dump(by_alias=True) == EXAMPLE


def test_a_record_of_an_installer_before_the_install_id_is_read_without_one():
    earlier = {key: value for key, value in EXAMPLE.items() if key != "install"}
    assert InstallRecord.model_validate(earlier).install is None


@pytest.mark.parametrize("install", ["0B5C3F0E-8D1A-4F6E-9C2B-7A4D1E6F3B20", "C:\\ProgramData", "anna"])
def test_an_install_id_is_a_lowercase_uuid_only(install):
    with pytest.raises(ValueError):
        InstallRecord.model_validate({**EXAMPLE, "install": install})


@pytest.mark.parametrize("written", ["", "{}", "not json", json.dumps({**EXAMPLE, "outcome": "exploded"})])
def test_a_record_that_cannot_be_read_is_none(tmp_path, monkeypatch, written):
    (tmp_path / "record.json").write_text(written, encoding="utf-8")
    monkeypatch.setenv("CAD_CONNECTOR_INSTALL_RECORD", str(tmp_path / "record.json"))
    assert last_install() is None


def test_the_add_on_installed_is_the_one_the_record_names_and_none_without_one(tmp_path, monkeypatch):
    monkeypatch.setenv("CAD_CONNECTOR_INSTALL_RECORD", str(tmp_path / "record.json"))
    assert installed_addon() is None
    (tmp_path / "record.json").write_text(json.dumps(EXAMPLE), encoding="utf-8")
    assert installed_addon() == EXAMPLE["installed"]


def test_a_record_is_reported_once_to_each_workspace(tmp_path, monkeypatch):
    monkeypatch.setenv("CAD_CONNECTOR_HOME", str(tmp_path / "home"))
    record = InstallRecord.model_validate(EXAMPLE)
    office = InstallsReported("https://office.example")
    assert office.unreported(record) == [record]
    office.reported([record])
    assert office.unreported(record) == []
    assert InstallsReported("https://other.example").unreported(record) == [record]
    again = record.model_copy(update={"at": "2026-12-25T08:00:00Z"})
    assert office.unreported(again) == [again]
    assert office.unreported(None) == []


def test_with_errors_only_a_failed_install_is_told():
    done = InstallRecord.model_validate(EXAMPLE)
    failed = done.model_copy(update={"outcome": "no_rights", "installed": None})
    assert kept_installs([done, failed], "on") == [done, failed]
    assert kept_installs([done, failed], "errors") == [failed]


def test_the_folder_is_the_installers():
    assert install_record.FOLDER in CONTRACT["windows"] and install_record.RECORD in CONTRACT["macos"]
