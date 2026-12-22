import pytest

from cad_simulator import writing
from cad_simulator.archicad import WallTool
from cad_simulator.attributes import attribute_guid
from change_requests import BRICK_WALL, change, rehearsed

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


def test_the_item_without_a_build_up_is_named_among_the_others(office):
    assert "item 2 " in office.workspace.error("rehearse", new("walls", {**LINE, **BRICK_WALL}, LINE))["message"]


@pytest.mark.parametrize(
    ("build", "structure", "thickness", "left"),
    [
        (BRICK_WALL, "Basic", 0.12, ["ModelView_LayerName"]),
        (
            {"compositeId": {"guid": attribute_guid("Composite", 6)}},
            "Composite",
            0.4,
            ["height", "ModelView_LayerName"],
        ),
        ({"favoriteName": "Innenwand 12"}, "Basic", 0.12, None),
    ],
)
def test_a_named_build_up_is_built_and_the_rest_is_said_to_come_from_the_tool(
    office, build, structure, thickness, left
):
    found = office.workspace.result("apply", rehearsed(office, new("walls", {**LINE, **build})))
    row = found["changes"][0]
    wall = office.archicad.elements[row["guid"]].details
    assert (wall["structureType"], wall["begThickness"]) == (structure, thickness)
    assert (found["verified"], row["after"].get("fromToolSettings")) == (1, left)


def test_what_a_new_element_has_instead_is_told(office, monkeypatch):
    built = writing._built
    as_the_tool = lambda details, archicad, given: built(details, archicad, {}) | {"height": 1.2266}  # noqa: E731
    monkeypatch.setattr(writing, "_built", as_the_tool)
    found = office.workspace.result("apply", rehearsed(office, new("walls", {**LINE, **BRICK_WALL, "height": 3})))
    assert (found["verified"], found["unverified"]) == (0, 1)
    assert found["notConfirmed"][0]["found"] == {"height": 1.2266, "structureType": "Profile"}
    assert found["notConfirmed"][0]["guid"] == found["changes"][0]["guid"]


def test_the_simulator_builds_what_is_not_named_from_the_last_setting_of_the_tool(office):
    guids = [
        one["elementId"]["guid"] for one in writing.create_walls(office.archicad, {"wallsData": [LINE]})["elements"]
    ]
    wall = office.archicad.elements[guids[0]].details
    assert (wall["structureType"], wall["profileType"]) == ("Profile", "Poly")
    assert (wall["begThickness"], wall["height"]) == (0.54, 1.2266)
    tool, office.archicad.wall_tool = office.archicad.wall_tool, WallTool("Basic", 2, 0.3, 2.5)
    try:
        created = writing.create_walls(office.archicad, {"wallsData": [LINE]})["elements"][0]["elementId"]["guid"]
    finally:
        office.archicad.wall_tool = tool
    wall = office.archicad.elements[created].details
    assert (wall["structureType"], wall["begThickness"], wall["height"]) == ("Basic", 0.3, 2.5)
