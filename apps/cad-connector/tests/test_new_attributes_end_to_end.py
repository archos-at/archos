import pytest

from cad_simulator.archicad import CommandError
from cad_simulator.attributes import COMPOSITES, attribute_guid
from cad_simulator.commands import TAPIR
from change_requests import change, setting

pytestmark = pytest.mark.e2e
COMPOSITE, THICKNESS = "Construction_CompositeName", "General_Thickness"
AW25, AW38 = COMPOSITES[1], COMPOSITES[2]
THICKER = "AW 25 HLZ + 23 WDVS"
CREATE = "attributes_create_composites"
BRICK, WOOL = attribute_guid("BuildingMaterial", 1), attribute_guid("BuildingMaterial", 3)


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps = archicad.elements, list(archicad.undo_steps)
    yield shared_office
    archicad.elements, archicad.undo_steps = elements, steps
    archicad.made_composites.clear()


@pytest.fixture
def wall(open_office):
    wall = next(one for one in open_office.archicad.elements.values() if one.kind == "Wall" and one.story == 0)
    applied(open_office, change(setting(AW25, COMPOSITE, wall.guid)))
    return wall


def applied(office, wanted: dict) -> dict:
    return office.workspace.result("apply", {**wanted, "basis": office.workspace.result("rehearse", wanted)["basis"]})


def making(name: str = THICKER, wool: float = 0.23, **more) -> dict:
    line = {"lineTypeId": {"attributeId": {"guid": attribute_guid("Line", 1)}}, "linePen": 1}
    skins = [
        {"type": kind, "buildingMaterialId": {"attributeId": {"guid": guid}}, "framePen": 1, "thickness": thickness}
        for kind, guid, thickness in (("Other", WOOL, wool), ("Core", BRICK, 0.25))
    ]
    new = {"name": name, "useWith": ["Wall"], "skins": skins, "separators": [line] * 3}
    return {"command": CREATE, "params": {"compositeDataArray": [new], **more}}


def thicker(wall, **given) -> dict:
    return change(setting(given.get("name", THICKER), COMPOSITE, wall.guid), steps=(making(**given),))


def names(office) -> set[str]:
    return set(office.workspace.result("overview", {})["composites"])


def test_a_preview_shows_a_composite_nobody_has_yet_and_leaves_none_behind(open_office, wall):
    found = open_office.workspace.result("rehearse", thicker(wall))
    new, row = found["changes"]
    assert (new["type"], new["elementId"], new["action"], new["kept"], new["guid"]) == (
        "Composite",
        THICKER,
        "create",
        True,
        None,
    )
    assert (row["before"], row["after"]) == (AW25, THICKER)
    assert (row["section"]["before"]["thickness"], row["section"]["after"]["thickness"]) == (0.43, 0.48)
    assert found["elements"] == 1
    assert "unrehearsed" not in found
    drawn = found["composites"][THICKER]
    assert ([one["thickness"] for one in drawn["layers"]], drawn["isNew"]) == ([0.23, 0.25], True)
    assert "isNew" not in found["composites"][AW25]
    assert open_office.archicad.made_composites == {}
    assert THICKER not in names(open_office)


def test_applying_it_brings_the_composite_and_going_back_works(open_office, wall):
    result = applied(open_office, thicker(wall))
    assert (result["verified"], result["unverified"], result["elements"]) == (2, 0, 1)
    assert result["undoName"]
    (made,) = open_office.archicad.made_composites.values()
    assert (made["name"], made["totalThickness"]) == (THICKER, 0.48)
    assert open_office.archicad.element(wall.guid).details["begThickness"] == 0.48
    applied(open_office, change(setting(AW25, COMPOSITE, wall.guid)))
    assert open_office.archicad.element(wall.guid).details["begThickness"] == 0.43


def test_what_archicad_refuses_takes_the_composite_away_again(open_office, wall, monkeypatch):
    wanted = thicker(wall)
    basis = open_office.workspace.result("rehearse", wanted)["basis"]

    def refused(archicad, given):
        raise CommandError("The layer is locked.")

    monkeypatch.setitem(TAPIR, "ExecuteCommands", refused)
    error = open_office.workspace.error("apply", {**wanted, "basis": basis})
    assert "locked" in error["message"]
    assert len(open_office.archicad.made_composites) == (error["changed"] != "none")


def test_a_new_composite_goes_onto_slabs_and_walls_at_once(open_office, wall):
    slab = next(one for one in open_office.archicad.elements.values() if one.kind == "Slab")
    wanted = thicker(wall)
    wanted["properties"].append(setting(THICKER, COMPOSITE, slab.guid))
    assert applied(open_office, wanted)["elements"] == 2
    (made,) = open_office.archicad.made_composites
    held = [open_office.archicad.element(one.guid).details["compositeId"]["guid"] for one in (wall, slab)]
    assert held == [made, made]


def test_one_change_makes_a_composite_and_draws_a_wall_of_it(open_office):
    made_before = {"resultOf": {"commandIndex": 0, "path": "attributeIds[0].attributeId.guid"}}
    line = {"begCoordinate": {"x": 30, "y": 0}, "endCoordinate": {"x": 34, "y": 0}, "floorIndex": 0}
    drawn = {
        "command": "elements_create_walls",
        "params": {"wallsData": [{**line, "compositeId": {"guid": made_before}}]},
    }
    before = set(open_office.archicad.elements)
    applied(open_office, change(steps=({**making(), "note": "Dämmt."}, {**drawn, "note": "Eine Wand daraus."})))
    ((guid, made),) = open_office.archicad.made_composites.items()
    (wall,) = (one for new, one in open_office.archicad.elements.items() if new not in before)
    assert (wall.details["compositeId"]["guid"], wall.thickness) == (guid, made["totalThickness"])


def test_the_surface_of_a_wall_leaves_out_its_openings(open_office):
    elements = open_office.archicad.elements
    window = next(one for one in elements.values() if one.kind == "Window")
    wall = elements[window.details["ownerElementId"]["guid"]]
    slab = next(one for one in elements.values() if one.kind == "Slab")
    params = {"elements": [{"elementId": {"guid": one.guid}} for one in (wall, slab)]}
    found = open_office.workspace.result("call", {"name": "elements_get_quantities_of_elements", "params": params})
    of_wall, of_slab = (one["quantities"] for one in found["answer"]["quantitiesOfElements"])
    gross = wall.length * wall.details["height"]
    assert of_wall["grossReferenceSideSurface"] == pytest.approx(gross)
    opening = window.details["width"] * window.details["height"]
    assert 0 < of_wall["referenceSideSurface"] <= gross - opening + 1e-6
    assert of_slab["topSurface"] == slab.area
