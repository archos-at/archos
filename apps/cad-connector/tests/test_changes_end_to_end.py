import re

import pytest

from cad_connector.product import PRODUCT_NAME
from cad_simulator.building import FIRST_DOOR, PROPERTY
from change_requests import ANGLE, FIRE, MOVE, NOWHERE, RATED, change, fire_of, moving, rehearsed, setting

pytestmark = pytest.mark.e2e


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps = archicad.elements, list(archicad.undo_steps)
    yield shared_office
    archicad.elements, archicad.undo_steps = elements, steps


def test_a_rehearsal_shows_the_change_and_writes_nothing(open_office):
    before = open_office.archicad.elements
    found = open_office.workspace.result("rehearse", change(setting(), setting(90, ANGLE)))
    door = {"guid": FIRST_DOOR, "type": "Door", "elementId": "T-21", "story": 0}
    value = {"before": None, "after": RATED, "beforeStatus": "default", "afterStatus": "own", "part": "Tür 29"}
    assert found["changes"] == [{**door, "action": "set", "field": FIRE, **value}]
    assert found["unchanged"] == 1
    assert re.fullmatch("[0-9a-f]{64}", found["basis"])
    assert open_office.archicad.elements == before


def test_an_apply_is_one_undo_step_and_is_read_back(open_office):
    archicad = open_office.archicad
    before = archicad.elements
    wanted = rehearsed(open_office, change(setting(), setting(45, ANGLE), steps=(moving(),)))
    found = open_office.workspace.result("apply", wanted)
    assert (found["verified"], found["unverified"]) == (3, 0)
    assert found["undoName"] == archicad.undo_steps[-1].name
    assert found["undoName"].startswith(f"{PRODUCT_NAME}: Türen EG · ")
    assert {one["action"] for one in found["changes"]} == {"set", "modify"}
    assert fire_of(open_office) == RATED
    archicad.undo()
    assert archicad.elements == before


def test_an_element_on_a_hidden_layer_is_named_and_nothing_is_written(open_office):
    open_office.archicad.person_hides(FIRST_DOOR)
    before = open_office.archicad.elements
    error = open_office.workspace.error("rehearse", change(setting(), steps=(moving(),)))
    assert (error["code"], error["changed"]) == ("archicad", "none")
    assert f"Door T-21 ({FIRST_DOOR})" in error["message"]
    assert "layer is hidden" in error["message"]
    assert open_office.archicad.elements == before


@pytest.mark.parametrize("edit", ["value", "geometry"])
def test_a_change_by_the_person_in_between_is_drift(open_office, edit):
    archicad = open_office.archicad
    wanted = rehearsed(open_office, change(setting(), steps=(moving(),)))
    if edit == "value":
        archicad.person_sets(FIRST_DOOR, PROPERTY[FIRE], "EI 90")
    else:
        archicad.person_edits(FIRST_DOOR, height=2.4)
    after_edit = archicad.elements
    error = open_office.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("drift", "none")
    assert archicad.elements == after_edit


@pytest.mark.parametrize(
    ("wanted", "code", "said"),
    [
        (change(), "invalid", "no step"),
        (change(setting("x", "Kosten/Stückzahl")), "invalid", "Stückzahl"),
        (change(setting("x", "Brandschutz/Brandabschnitt berechnet")), "invalid", "not editable"),
        (change(setting(), setting("EI 90")), "invalid", "twice"),
        (change(setting("vielleicht", "Brandschutz/Fluchtweg")), "invalid", "Fluchtweg"),
        (change(steps=({"command": MOVE, "params": {"elements": []}},)), "invalid", "elementsWithMoveVectors"),
        (change(steps=({"command": MOVE, "params": {"databaseId": {}}},)), "invalid", "databaseId"),
        (change(steps=({"command": "project_get_stories", "params": {}},)), "refused", "access read"),
        (change(steps=({"command": "app_quit_archicad", "params": {}},)), "refused", "app_quit_archicad"),
        (change(steps=(moving(), moving(NOWHERE))), "archicad", NOWHERE),
        (change(setting(guid=NOWHERE)), "archicad", NOWHERE),
    ],
)
@pytest.mark.parametrize("kind", ["rehearse", "apply"])
def test_a_change_that_cannot_run_writes_nothing(open_office, kind, wanted, code, said):
    before = open_office.archicad.elements
    asked = {**wanted, "basis": "0" * 64} if kind == "apply" else wanted
    error = open_office.workspace.error(kind, asked)
    assert (error["code"], error["changed"]) == (code, "none"), error
    assert said in error["message"]
    assert open_office.archicad.elements == before
