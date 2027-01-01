import argparse
import json
import sys
import tomllib
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
APPS = ROOT / "apps"
INSTALLER = APPS / "archicad-addon" / "addon.json"
CONNECTOR = APPS / "cad-connector" / "pyproject.toml"
WORKFLOW = ROOT / ".github" / "workflows" / "archicad-addon.yml"
BUILDS = ("build_installer.py", "build_macos_installer.py", "$env:SPEC", "cad-connector.spec")

sys.path.insert(0, str(APPS / "archicad-addon" / "tools"))

import build_installer  # noqa: E402
from build_version import LARGEST_PART_OF_A_WINDOWS_VERSION  # noqa: E402
from build_version import build_number  # noqa: E402
from build_version import version_of_build  # noqa: E402


def test_the_installer_carries_the_version_its_connector_reports():
    offered = json.loads(INSTALLER.read_text(encoding="utf-8"))["version"]
    reported = tomllib.loads(CONNECTOR.read_text(encoding="utf-8"))["project"]["version"]
    assert offered == reported, "an office would be told forever that a newer version waits"


def test_a_build_is_named_by_its_release_and_its_number():
    assert version_of_build("0.1.0", 57) == "0.1.0.57"


@pytest.mark.parametrize("given", ["0", "57", str(LARGEST_PART_OF_A_WINDOWS_VERSION)])
def test_a_build_number_is_one_windows_can_keep_in_a_version(given):
    assert build_number(given) == int(given)


@pytest.mark.parametrize("given", ["-1", str(LARGEST_PART_OF_A_WINDOWS_VERSION + 1), "57a", "", "٥٧", "1e3"])
def test_any_other_build_number_is_refused(given):
    with pytest.raises(argparse.ArgumentTypeError, match="a build number is a whole number"):
        build_number(given)


def test_the_windows_installer_compares_and_records_the_version_of_its_build():
    pins = json.loads(INSTALLER.read_text(encoding="utf-8"))
    facts = build_installer.facts(pins, "0.1.0.57", ["25", "30"], [], registered=True)
    assert 'public const string Version = "0.1.0.57";' in facts


def test_every_build_of_one_run_carries_that_run_s_number():
    workflow = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    assert workflow["env"]["BUILD_NUMBER"] == "${{ github.run_number }}", "a later run builds a later version"
    steps = [step for job in workflow["jobs"].values() for step in job["steps"]]
    building = [step["run"] for step in steps if any(one in step.get("run", "") for one in BUILDS)]
    assert len(building) == 6, "the connector on three systems, both installers, and the Windows one on Linux"
    for script in building:
        assert "--build" in script and "BUILD_NUMBER" in script, script
