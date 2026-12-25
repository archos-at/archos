"""What Archicad or the add-on does besides, which nobody asked for: it is put back, or never comes about."""

import pytest

from cad_simulator.attributes import WALL_LAYER
from cad_simulator.batch import BATCHABLE
from cad_simulator.building import Element
from cad_simulator.commands import TAPIR
from change_requests import change, rehearsed
from drawing_requests import NOTE, renaming

pytestmark = pytest.mark.e2e
COLUMN, OTHER_COLUMN = "C0000000-0000-4000-8000-000000000001", "C0000000-0000-4000-8000-000000000002"
PLACE = {"x": 2.0, "y": 3.0}
HEIGHTS = {"zCoordinate": 0.0, "height": 2.5, "bottomOffset": 0.0}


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


def test_a_column_put_back_is_taken_back_with_the_rest(columns):
    trail = applied(columns, of_columns(height=2.8))["trail"]
    assert columns.workspace.result("undo", {"trail": trail})["takenBack"] is True
    column = columns.archicad.elements[COLUMN].details
    assert (column["origin"], column["height"]) == (PLACE, 2.5)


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
    office.archicad.layers_after_renaming = {WALL_LAYER: {"isLocked": True}}
    refused = lambda archicad, given: {"executionResults": [{"success": True} for _ in given["layers"]]}  # noqa: E731
    for table in (BATCHABLE, TAPIR):
        monkeypatch.setitem(table, "ModifyLayers", refused)
    (row,) = applied(office, *renaming((layout(office), {"newName": "Schnitte"}))["steps"])["alsoChanged"]
    assert (row["type"], row["elementId"], row["action"]) == ("Layer", "Wände", "modify")
