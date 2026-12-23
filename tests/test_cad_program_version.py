import json
import tomllib
from pathlib import Path

APPS = Path(__file__).resolve().parents[1] / "apps"
INSTALLER = APPS / "archicad-addon" / "addon.json"
CONNECTOR = APPS / "cad-connector" / "pyproject.toml"


def test_the_installer_carries_the_version_its_connector_reports():
    offered = json.loads(INSTALLER.read_text(encoding="utf-8"))["version"]
    reported = tomllib.loads(CONNECTOR.read_text(encoding="utf-8"))["project"]["version"]
    assert offered == reported, "an office would be told forever that a newer version waits"
