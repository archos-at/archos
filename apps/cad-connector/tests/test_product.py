import tomllib
from pathlib import Path

from cad_connector.product import BUILD_NUMBER_FILE, CONNECTOR_VERSION, version_of_build

PROJECT = tomllib.loads((Path(__file__).parents[1] / "pyproject.toml").read_text(encoding="utf-8"))["project"]


def test_a_connector_run_from_its_source_reports_build_0_of_its_release():
    assert not BUILD_NUMBER_FILE.is_file(), "only the freeze leaves the number of its build"
    assert f"{PROJECT['version']}.0" == CONNECTOR_VERSION


def test_a_frozen_connector_reports_the_build_it_was_frozen_as():
    assert version_of_build("0.1.0", "57") == "0.1.0.57"
