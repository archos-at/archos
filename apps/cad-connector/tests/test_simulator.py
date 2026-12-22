import ifcopenshell
import ifcopenshell.validate
import pytest

from cad_simulator.archicad import Archicad
from cad_simulator.building import FIRST_DOOR, PROPERTY, apartment_building
from cad_simulator.commands import answer
from cad_simulator.ifc_export import building_ifc

FIRE = PROPERTY["Brandschutz/Feuerwiderstand"]


@pytest.fixture
def archicad():
    opened = Archicad()
    yield opened
    assert opened.schema_problems == []


def tapir(archicad: Archicad, name: str, parameters: dict | None = None) -> dict:
    command = {"commandNamespace": "TapirCommand", "commandName": name}
    request = {"addOnCommandId": command, "addOnCommandParameters": parameters or {}}
    return answer(archicad, {"command": "API.ExecuteAddOnCommand", "parameters": request})


def response(archicad: Archicad, name: str, parameters: dict | None = None) -> dict:
    return tapir(archicad, name, parameters)["result"]["addOnCommandResponse"]


def setting(value: str, guid: str = FIRST_DOOR, prop: str = FIRE) -> dict:
    one = {"elementId": {"guid": guid}, "propertyId": {"guid": prop}, "propertyValue": {"value": value}}
    return {"command": "SetPropertyValuesOfElements", "parameters": {"elementPropertyValues": [one]}}


WALL = {
    "command": "CreateWalls",
    "parameters": {"wallsData": [{"begCoordinate": {"x": 0, "y": 0}, "endCoordinate": {"x": 4, "y": 0}}]},
}


def test_a_dry_run_changes_nothing(archicad):
    before = archicad.elements
    ran = response(archicad, "ExecuteCommands", {"commands": [setting("EI 30"), WALL], "dryRun": True})
    assert (ran["success"], ran["rolledBack"], ran["dryRun"]) == (True, True, True)
    assert archicad.elements is before
    assert archicad.undo_steps == []


def test_a_batch_is_one_undo_step(archicad):
    before = archicad.elements
    ran = response(archicad, "ExecuteCommands", {"commands": [setting("EI 30"), WALL], "undoName": "Beides"})
    assert ran["success"]
    assert len(archicad.elements) == len(before) + 1
    assert [one.name for one in archicad.undo_steps] == ["Beides"]
    archicad.undo()
    assert archicad.elements == before


def test_a_failing_command_rolls_the_batch_back(archicad):
    before = archicad.elements
    wrong = setting("4", prop=PROPERTY["Allgemein/Breite"])
    ran = response(archicad, "ExecuteCommands", {"commands": [WALL, wrong]})
    assert (ran["success"], ran["rolledBack"], ran["failure"]["commandIndex"]) == (False, True, 1)
    assert archicad.elements is before


def test_a_step_uses_what_an_earlier_one_created(archicad):
    created = {"resultOf": {"commandIndex": 0, "path": "elements[0].elementId"}}
    move = {"elementId": created, "moveVector": {"x": 1, "y": 0, "z": 0}}
    commands = [WALL, {"command": "MoveElements", "parameters": {"elementsWithMoveVectors": [move]}}]
    ran = response(archicad, "ExecuteCommands", {"commands": commands})
    guid = ran["results"][0]["response"]["elements"][0]["elementId"]["guid"]
    assert archicad.elements[guid].details["begCoordinate"] == {"x": 1, "y": 0}


def test_parameters_off_the_published_schema_are_refused(archicad):
    assert tapir(archicad, "GetElementTable", {"columns": [{"field": "Colour"}]})["error"]["code"] == 4002


@pytest.mark.parametrize("version", range(25, 31))
def test_a_command_exists_from_its_version_on(version):
    found = tapir(Archicad(version=version), "GetCurrentViewImage")
    assert found["succeeded"] == (version == 30)


def test_without_tapir_every_add_on_command_is_unknown():
    assert tapir(Archicad(tapir_version=None), "GetProjectInfo")["error"]["code"] == 4010


def test_the_building_is_believable_and_can_be_large():
    kinds = {one.kind for one in apartment_building().values()}
    assert kinds == {"Wall", "Door", "Window", "Zone", "Slab"}
    assert len(apartment_building(20_000)) >= 20_000


def test_the_ifc_export_is_valid_ifc4():
    elements = apartment_building()
    model = ifcopenshell.file.from_string(building_ifc("haus.ifc", elements))
    found = ifcopenshell.validate.json_logger()
    ifcopenshell.validate.validate(model, found, express_rules=True)
    assert found.statements == []
    assert model.schema == "IFC4"
    assert model.by_guid(elements[FIRST_DOOR].ifc_global_id).is_a("IfcDoor")
    assert len(model.by_type("IfcSpace")) == sum(one.kind == "Zone" for one in elements.values())
