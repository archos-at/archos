"""The installers keep a Tapir that is there, and the connector is updated first: both have to work together."""

import pytest

from cad_simulator.building import FIRST_DOOR
from change_requests import change, fire_of, rehearsed, setting

pytestmark = pytest.mark.e2e
RECREATE, WALL_ENDS = "elements_recreate_doors", "elements_create_wall_ends"
NOTE = "Die Tür kommt in eine andere Wand."


@pytest.fixture
def open_office(office_with_older_tapir):
    return office_with_older_tapir


def walls(office) -> list[str]:
    return [one.guid for one in office.archicad.elements.values() if one.kind == "Wall"]


def recreating(office, **more) -> dict:
    params = {"doors": [{"elementId": {"guid": FIRST_DOOR}, "ownerWallId": {"guid": walls(office)[1]}}], **more}
    return change(steps=({"command": RECREATE, "params": params, "note": NOTE},))


def test_the_connection_works_and_says_which_tapir_is_there(open_office):
    open_office.workspace.wait_for(lambda request: request.instances and request.instances[0].model_revision)
    seen = open_office.workspace.instance()
    assert seen.tapir_version == open_office.archicad.tapir_version
    assert "a command that needs a later one says so" in seen.warning


def test_values_are_read_and_written(open_office):
    open_office.workspace.result("apply", rehearsed(open_office, change(setting("EI2 90-C"))))
    assert fire_of(open_office) == "EI2 90-C"


def test_a_command_it_lacks_says_which_tapir_has_it(open_office):
    error = open_office.workspace.error("command", {"name": WALL_ENDS})
    assert error["code"] == "refused"
    assert f"needs Tapir 3.2.0 or later; Tapir {open_office.archicad.tapir_version} is installed" in error["message"]


def test_a_field_it_lacks_is_never_sent(open_office):
    described = open_office.workspace.result("command", {"name": RECREATE})["schema"]
    assert described["properties"]["dryRun"]["not"] == {}
    open_office.archicad.commands_run.clear()
    found = open_office.workspace.result("rehearse", recreating(open_office))
    (told,) = found["unrehearsed"]
    assert "cannot rehearse" in told["reason"]
    assert "RecreateDoors" not in open_office.archicad.commands_run


def test_a_read_that_asks_for_a_field_it_lacks_is_told(open_office):
    asked = {"name": "elements_get_details_of_elements", "params": {"filters": ["IncludeSubElemObjects"]}}
    error = open_office.workspace.error("call", asked)
    assert "It needs Tapir 3.2.0" in error["message"]
