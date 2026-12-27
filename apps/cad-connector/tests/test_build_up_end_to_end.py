import pytest

from change_requests import BRICK_WALL, change

pytestmark = pytest.mark.e2e
LINE = {"begCoordinate": {"x": 0, "y": -20}, "endCoordinate": {"x": 5, "y": -20}, "floorIndex": 0}
MATERIAL = {"buildingMaterialId": BRICK_WALL["buildingMaterialId"]}
OUTLINE = [{"x": 0, "y": -30}, {"x": 5, "y": -30}, {"x": 5, "y": -25}, {"x": 0, "y": -25}]
COLUMN, BEAM = {"coordinates": {"x": 0, "y": -20, "z": 0}}, {**LINE, "zCoordinate": 2.5}


@pytest.fixture
def office(shared_office):
    before = shared_office.archicad.elements
    yield shared_office
    shared_office.archicad.elements = before


def new(kind: str, *items: dict) -> dict:
    return change(steps=({"command": f"elements_create_{kind}", "params": {f"{kind}Data": list(items)}},))


@pytest.mark.parametrize(
    ("kind", "item", "missing"),
    [
        ("walls", {**LINE, "height": 3}, 'structureType "Composite" with compositeId'),
        ("walls", {**LINE, "structureType": "Composite"}, 'structureType "Composite" with compositeId'),
        ("walls", {**LINE, **MATERIAL}, 'structureType "Basic" with buildingMaterialId and thickness'),
        ("walls", {**LINE, **MATERIAL, "thickness": 0.2, "structureType": "Profile"}, 'structureType "Profile" with'),
        ("slabs", {"level": 0, "polygonCoordinates": OUTLINE, "thickness": 0.2}, "compositeId"),
        ("columns", {**COLUMN, **MATERIAL}, "buildingMaterialId and width and depth"),
        ("beams", BEAM, "buildingMaterialId and width and height"),
        ("meshes", {"polygonCoordinates": OUTLINE}, "buildingMaterialId"),
    ],
)
def test_a_new_element_without_a_build_up_is_refused_and_told_what_to_add(office, kind, item, missing):
    ran = office.archicad.commands_run.count("ExecuteCommands")
    error = office.workspace.error("rehearse", new(kind, item))
    assert (error["code"], error["changed"]) == ("invalid", "none")
    assert f"elements_create_{kind}: item 1 " in error["message"]
    assert missing in error["message"]
    assert "favoriteName" in error["message"]
    assert "last setting, which is a guess" in error["message"]
    assert office.archicad.commands_run.count("ExecuteCommands") == ran
