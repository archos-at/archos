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


def test_a_composite_can_be_made_for_its_own_sake_or_named_by_a_later_step(open_office, wall):
    alone = change(steps=(making(),))
    assert applied(open_office, alone)["verified"] == 1
    assert THICKER in names(open_office)
    made = {"resultOf": {"commandIndex": 0, "path": "attributeIds[0].attributeId"}}
    item = {"elementId": {"guid": wall.guid}, "structureType": "Composite", "compositeId": made}
    modify = {"command": "elements_modify_walls", "params": {"wallsWithDetails": [item]}}
    result = applied(open_office, change(steps=(making("AW neu", 0.3), modify)))
    assert (result["verified"], result["unverified"]) == (2, 0)
    assert open_office.archicad.element(wall.guid).details["begThickness"] == 0.55


def test_the_name_of_another_attribute_is_not_taken(open_office, wall):
    error = open_office.workspace.error("rehearse", thicker(wall, name=AW38))
    assert f"has {AW38!r} already" in error["message"]


def test_an_attribute_the_project_has_is_changed_and_a_new_one_is_new(open_office):
    steps = [{**making(name, overwriteExisting=True), "note": "Zwei Aufbauten."} for name in (AW38, THICKER)]
    found = open_office.workspace.result("rehearse", change(steps=tuple(steps)))
    assert [(one["elementId"], one["action"]) for one in found["changes"]] == [(AW38, "modify"), (THICKER, "create")]


def test_what_archicad_does_not_make_is_told_and_leaves_nothing(open_office):
    second = making("Ohne Trennlinien")
    second["params"]["compositeDataArray"][0]["separators"] = []
    error = open_office.workspace.error("rehearse", change(steps=(making(), second)))
    assert "did not create 'Ohne Trennlinien': The number of separators" in error["message"]
    assert open_office.archicad.made_composites == {}


def test_what_archicad_refuses_takes_the_composite_away_again(open_office, wall, monkeypatch):
    wanted = thicker(wall)
    basis = open_office.workspace.result("rehearse", wanted)["basis"]

    def refused(archicad, given):
        raise CommandError("The layer is locked.")

    monkeypatch.setitem(TAPIR, "ExecuteCommands", refused)
    error = open_office.workspace.error("apply", {**wanted, "basis": basis})
    assert "locked" in error["message"]
    assert len(open_office.archicad.made_composites) == (error["changed"] != "none")


def test_a_typed_thickness_is_answered_with_the_way_to_exactly_that(open_office, wall):
    error = open_office.workspace.error("rehearse", change(setting(0.47, THICKNESS, wall.guid)))
    assert CREATE in error["message"]
    assert "'Mineralwolle' 0.18 m, 'Hochlochziegel' 0.25 m" in error["message"]
