"""What Archicad or the add-on does besides, which nobody asked for: it is put back, or never comes about."""

import pytest

from cad_simulator.attributes import WALL_LAYER
from cad_simulator.building import FIRST_DOOR, Element
from change_requests import change, moving, rehearsed
from drawing_requests import NOTE, renaming

pytestmark = pytest.mark.e2e
COLUMN, OTHER_COLUMN = "C0000000-0000-4000-8000-000000000001", "C0000000-0000-4000-8000-000000000002"
PLACE = {"x": 2.0, "y": 3.0}
HEIGHTS = {"zCoordinate": 0.0, "height": 2.5, "bottomOffset": 0.0}
OUTLINE = [{"x": 1.0, "y": 1.0}, {"x": 3.0, "y": 1.0}, {"x": 3.0, "y": 2.0}, {"x": 1.0, "y": 2.0}]


@pytest.fixture
def columns(office):
    for guid, anchor in ((COLUMN, "MiddleRight"), (OTHER_COLUMN, "Center")):
        details = {"origin": PLACE, "coreAnchor": anchor, "contourPen": 3} | HEIGHTS
        office.archicad.put(Element(guid, "Column", "S-1", 0, WALL_LAYER, details))
    return office


def applied(office, *steps: dict) -> dict:
    return office.workspace.result("apply", rehearsed(office, change(steps=steps)))


def of_columns(**given) -> dict:
    items = [{"elementId": {"guid": guid}, **given} for guid in (COLUMN, OTHER_COLUMN)]
    return {"command": "elements_modify_columns", "params": {"columnsWithDetails": items}, "note": NOTE}


def on_story(story: int) -> dict:
    item = {"elementId": {"guid": COLUMN}, "details": {"floorIndex": story}}
    return {"command": "elements_set_details_of_elements", "params": {"elementsWithDetails": [item]}}


def place_of(office, guid: str) -> tuple[float, float]:
    origin = office.archicad.elements[guid].details["origin"]
    return round(origin["x"], 6), round(origin["y"], 6)


@pytest.mark.parametrize("step", [of_columns(height=2.8), on_story(1)])
def test_a_column_stays_where_it_is_whatever_else_of_it_changes(columns, step):
    found = applied(columns, step)
    assert (found["unverified"], found["alsoChanged"]) == (0, [])
    assert [place_of(columns, one) for one in (COLUMN, OTHER_COLUMN)] == [(2.0, 3.0), (2.0, 3.0)]


def test_a_column_that_is_moved_arrives_where_it_was_shown(columns):
    found = applied(columns, of_columns(height=2.8), moving(COLUMN, 1.0))
    assert (found["unverified"], found["alsoChanged"]) == (0, [])
    assert place_of(columns, COLUMN) == (3.0, 3.0)


def test_a_column_put_back_is_taken_back_with_the_rest(columns):
    trail = applied(columns, of_columns(height=2.8))["trail"]
    assert columns.workspace.result("undo", {"trail": trail})["takenBack"] is True
    column = columns.archicad.elements[COLUMN].details
    assert (column["origin"], column["height"]) == (PLACE, 2.5)


def test_an_element_moves_without_the_group_it_is_in(columns):
    archicad = columns.archicad
    archicad.groups, archicad.suspends_groups = [{COLUMN, OTHER_COLUMN}], False
    applied(columns, moving(COLUMN, 1.0))
    assert [place_of(columns, one) for one in (COLUMN, OTHER_COLUMN)] == [(3.0, 3.0), (2.0, 3.0)]
    assert archicad.suspends_groups is False


def layout(office) -> str:
    return next(iter(office.archicad.layouts))


def test_layers_a_layout_switches_are_as_they_were(office):
    archicad = office.archicad
    archicad.layers_after_renaming = {WALL_LAYER: {"isHidden": True, "intersectionGroupNr": 7}}
    before = {index: dict(one) for index, one in archicad.layer_states.items()}
    found = applied(office, *renaming((layout(office), {"newName": "Schnitte"}))["steps"])
    assert archicad.layer_states == before
    assert (found["alsoChanged"], found["takeBack"]) == ([], "not")


def test_a_layer_that_cannot_be_put_back_is_told(office, monkeypatch):
    from cad_simulator.batch import BATCHABLE
    from cad_simulator.commands import TAPIR

    office.archicad.layers_after_renaming = {WALL_LAYER: {"isLocked": True}}
    refused = lambda archicad, given: {"executionResults": [{"success": True} for _ in given["layers"]]}  # noqa: E731
    for table in (BATCHABLE, TAPIR):
        monkeypatch.setitem(table, "ModifyLayers", refused)
    (row,) = applied(office, *renaming((layout(office), {"newName": "Schnitte"}))["steps"])["alsoChanged"]
    assert (row["type"], row["elementId"], row["action"]) == ("Layer", "Wände", "modify")


def room(note: str | None = NOTE, geometry: dict | None = None, **more) -> dict:
    given = {"name": "Bad", "numberStr": "7", "geometry": geometry or {"referencePosition": {"x": 2, "y": 2}}, **more}
    step = {"command": "elements_create_zones", "params": {"zonesData": [given]}}
    return step | ({"note": note} if note else {})


def test_a_room_archicad_finds_itself_is_announced_in_words_so_no_window_opens_beforehand(office):
    office.archicad.commands_run.clear()
    found = office.workspace.result("rehearse", change(steps=(room(),)))
    assert [one["note"] for one in found["unrehearsed"]] == [NOTE]
    assert not {"CreateZones", "ExecuteCommands"} & set(office.archicad.commands_run)


def test_a_room_with_its_outline_is_rehearsed(office):
    found = office.workspace.result("rehearse", change(steps=(room(None, {"polygonCoordinates": OUTLINE}),)))
    assert "unrehearsed" not in found


def test_a_room_archicad_finds_itself_cannot_overlap_another(office):
    error = office.workspace.error("rehearse", change(steps=(room(allowOverlap=True),)))
    assert error["code"] == "invalid" and "geometry.polygonCoordinates" in error["message"]


def test_the_door_of_a_wall_is_no_group(office):
    office.archicad.suspends_groups = False
    assert applied(office, moving(FIRST_DOOR))["unverified"] == 0
