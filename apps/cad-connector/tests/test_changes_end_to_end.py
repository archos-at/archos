import re

import pytest

from cad_connector.product import PRODUCT_NAME
from cad_simulator.building import FIRST_DOOR, PROPERTY
from change_requests import ANGLE, BRICK_WALL, FIRE, MOVE, NOWHERE, RATED, change, fire_of, moving, rehearsed, setting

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
    value = {"before": None, "after": RATED, "beforeStatus": "default", "beforeCalculated": True, "afterStatus": "own"}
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


def test_a_created_wall_is_named_after_the_apply(open_office):
    ends = {"begCoordinate": {"x": 0, "y": 20}, "endCoordinate": {"x": 4, "y": 20}, "floorIndex": 0}
    wall = BRICK_WALL | ends
    step = {"command": "elements_create_walls", "params": {"wallsData": [wall]}}
    wanted = change(steps=(step,))
    preview = open_office.workspace.result("rehearse", wanted)
    assert [(one["action"], one["type"], one["guid"]) for one in preview["changes"]] == [("create", "Wall", None)]
    found = open_office.workspace.result("apply", {**wanted, "basis": preview["basis"]})
    assert found["changes"][0]["guid"] in open_office.archicad.elements
    assert found["verified"] == 1


def test_deleting_a_wall_names_the_openings_that_go_with_it(open_office):
    archicad = open_office.archicad
    wall = archicad.elements[FIRST_DOOR].details["ownerElementId"]["guid"]
    step = {"command": "elements_delete_elements", "params": {"elements": [{"elementId": {"guid": wall}}]}}
    wanted = change(steps=(step,))
    preview = open_office.workspace.result("rehearse", wanted)
    assert {wall, FIRST_DOOR} <= {one["guid"] for one in preview["changes"]}
    found = open_office.workspace.result("apply", {**wanted, "basis": preview["basis"]})
    assert found["unverified"] == 0
    assert FIRST_DOOR not in archicad.elements


def test_an_element_on_a_hidden_layer_is_named_and_nothing_is_written(open_office):
    open_office.archicad.person_hides(FIRST_DOOR)
    before = open_office.archicad.elements
    error = open_office.workspace.error("rehearse", change(setting(), steps=(moving(),)))
    assert (error["code"], error["changed"]) == ("archicad", "none")
    assert f"Door T-21 ({FIRST_DOOR})" in error["message"]
    assert "layer is hidden" in error["message"]
    assert open_office.archicad.elements == before


def test_all_elements_archicad_refuses_are_named_at_once(open_office):
    doors = [one.guid for one in open_office.archicad.elements.values() if one.kind == "Door"]
    for guid in doors[1:]:
        open_office.archicad.person_hides(guid)
    vectors = [one for guid in doors for one in moving(guid)["params"]["elementsWithMoveVectors"]]
    step = {**moving(), "params": {"elementsWithMoveVectors": vectors}}
    error = open_office.workspace.error("rehearse", change(steps=(step,)))
    assert doors[0] not in error["message"]
    assert error["message"].count("layer is hidden") == 1
    assert all(guid in error["message"] for guid in doors[1:4])
    assert len(error["message"]) < 2_000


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


def test_a_property_set_twice_is_refused_with_every_place_that_sets_it(shared_office):
    wanted = change(
        setting("EI 30"), setting("T-1", "General_ElementID"), setting("EI 60"), setting("T-2", "General_ElementID")
    )
    message = shared_office.workspace.error("rehearse", wanted)["message"]
    assert f"{FIRE} of element {FIRST_DOOR}: properties[0] = 'EI 30' and properties[2] = 'EI 60'" in message
    assert "properties[1] = 'T-1' and properties[3] = 'T-2'" in message
