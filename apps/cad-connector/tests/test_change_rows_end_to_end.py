import pytest

from cad_simulator import batch, writing
from cad_simulator.attributes import (
    COMPOSITES,
    attribute_guid,
)
from cad_simulator.building import FIRST_DOOR
from change_requests import FIRE, NOWHERE, change, setting

pytestmark = pytest.mark.e2e
LAYER, COMPOSITE, CATEGORY = "ModelView_LayerName", "Construction_CompositeName", "Zone_ZoneCategoryName"
AW38 = COMPOSITES[2]


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps = archicad.elements, list(archicad.undo_steps)
    yield shared_office
    archicad.elements, archicad.undo_steps = elements, steps


def first(office, kind: str, story: int = 0):
    return next(one for one in office.archicad.elements.values() if (one.kind, one.story) == (kind, story))


def host(office):
    return office.archicad.elements[office.archicad.elements[FIRST_DOOR].details["ownerElementId"]["guid"]]


def step(command: str, name: str, *items: dict) -> dict:
    return {"command": command, "params": {name: list(items)}}


def on(element, **fields) -> dict:
    return {"elementId": {"guid": element.guid}, **fields}


def walls(*items: dict) -> dict:
    return step("elements_modify_walls", "wallsWithDetails", *items)


def in_wall(wall, at: float, **fields) -> dict:
    return step("elements_create_windows", "windowsData", {"ownerWallId": {"guid": wall}, "centerOffset": at, **fields})


def applied(office, wanted: dict) -> tuple[dict, dict]:
    preview = office.workspace.result("rehearse", wanted)
    return preview, office.workspace.result("apply", {**wanted, "basis": preview["basis"]})


def fields(result: dict, name: str = "changes") -> list[tuple]:
    return [(one["action"], one["field"], one["before"], one["after"]) for one in result[name]]


def test_a_modified_wall_shows_a_row_for_each_field_that_changes(open_office):
    wall = first(open_office, "Wall")
    composite = {"structureType": "Composite", "compositeId": {"guid": attribute_guid("Composite", 2).lower()}}
    wanted = change(steps=(walls(on(wall, height=3.2, bottomOffset=0.0, **composite)),))
    preview, found = applied(open_office, wanted)
    rows = [
        ("modify", "height", 2.75, 3.2),
        ("modify", COMPOSITE, None, AW38),
    ]
    assert fields(preview) == rows
    assert preview["unchanged"] == 1
    assert {(one["guid"], one["type"], one["elementId"], one["story"]) for one in preview["changes"]} == {
        (wall.guid, "Wall", wall.element_id, 0)
    }
    assert (found["verified"], found["unverified"]) == (2, 0)
    assert found["alsoChanged"] == []


def test_a_field_archicad_did_not_take_is_not_verified(open_office, monkeypatch):
    wall = first(open_office, "Wall")
    untouched = lambda archicad, given: {"executionResults": [writing.SUCCESS]}  # noqa: E731
    monkeypatch.setitem(batch.BATCHABLE, "ModifyWalls", untouched)
    _, found = applied(open_office, change(setting(AW38, COMPOSITE, wall.guid), setting("EI 90", FIRE, wall.guid)))
    assert (found["verified"], found["unverified"]) == (1, 1)


def test_what_changed_unannounced_is_said(open_office, monkeypatch):
    wall, zone = host(open_office), first(open_office, "Zone")

    def meddling(archicad, given):
        answer = writing.modify_walls(archicad, given)
        archicad.put(archicad.element(FIRST_DOOR).with_details(sillHeight=0.4))
        archicad.put(archicad.element(wall.guid).with_details(offset=0.1))
        archicad.remove_all({zone.guid})
        line = {"begCoordinate": {"x": 0, "y": 40}, "endCoordinate": {"x": 4, "y": 40}, "id": "W-neu"}
        writing.create_walls(archicad, {"wallsData": [line]})
        return answer

    monkeypatch.setitem(batch.BATCHABLE, "ModifyWalls", meddling)
    preview, found = applied(open_office, change(steps=(walls(on(wall, height=3.0)),)))
    assert [(one["elementId"], one["field"]) for one in preview["changes"] if one.get("follows")] == [
        ("T-21", "WindowDoor_SillHeightFromAnchor"),
        ("T-21", "Öffnungen/Sturzhöhe"),
        ("T-21", "General_ElevationToProjectZero"),
    ]
    assert found["verified"] == 4
    also = {
        (one["action"], one["guid"] and one["elementId"], one["field"], one["after"]) for one in found["alsoChanged"]
    }
    assert also == {
        ("create", "W-neu", None, None),
        ("delete", zone.element_id, None, None),
        ("modify", wall.element_id, "offset", 0.1),
    }


@pytest.mark.parametrize(
    ("build", "said"),
    [
        (lambda one: walls(on(one, hight=3)), "wallsWithDetails[0].hight is not a field here. Did you mean height?"),
        (lambda one: walls(on(one, height="hoch")), "wallsWithDetails[0].height must be a number"),
        (lambda one: walls({"height": 3}), "wallsWithDetails[0].elementId is missing"),
        (lambda one: walls(on(one, structureType="Massiv")), "must be one of Basic, Composite, Profile"),
        (lambda one: walls(on(one, compositeId={"guid": NOWHERE})), "there is no composite with the GUID"),
        (
            lambda one: step(
                "elements_set_details_of_elements", "elementsWithDetails", on(one, details={"layerIndex": 9999})
            ),
            "there is no layer with the index 9999",
        ),
        (lambda one: walls(), "wallsWithDetails is empty, so the step does nothing"),
        (
            lambda one: step("elements_move_elements", "elementsWithMoveVectors"),
            "elementsWithMoveVectors is empty, so the step does nothing",
        ),
        (
            lambda one: step("elements_modify_windows", "windowsWithDetails", on(one, width=1)) | {"note": "Breiter"},
            "is for Door and Window, not for Wall",
        ),
        (lambda one: walls({"elementId": {"guid": FIRST_DOOR}, "height": 3}), "is for Wall, not for Door T-21"),
        (lambda one: in_wall(one.guid, 50.0, width=0.9), "does not fit into Wall"),
        (lambda one: in_wall(NOWHERE, 1.0), "is no element of this project"),
        (lambda one: in_wall(FIRST_DOOR, 1.0), "is a Door"),
    ],
)
def test_a_step_that_cannot_be_meant_is_refused_before_archicad_runs_it(open_office, build, said):
    ran = open_office.archicad.commands_run.count("ExecuteCommands")
    error = open_office.workspace.error("rehearse", change(steps=(build(first(open_office, "Wall")),)))
    assert (error["code"], error["changed"]) == ("invalid", "none")
    assert said in error["message"]
    assert open_office.archicad.commands_run.count("ExecuteCommands") == ran


def test_only_a_change_of_the_same_elements_is_drift(open_office):
    archicad = open_office.archicad
    wall, other = first(open_office, "Wall"), first(open_office, "Wall", 1)
    wanted = change(steps=(walls(on(wall, height=3.0)),))
    basis = open_office.workspace.result("rehearse", wanted)["basis"]
    archicad.person_edits(other.guid, height=2.0)
    archicad.person_edits(wall.guid, height=2.5)
    error = open_office.workspace.error("apply", {**wanted, "basis": basis})
    assert error["code"] == "drift"
    assert wall.element_id in error["message"]
    assert other.element_id not in error["message"]
    archicad.undo()
    assert open_office.workspace.result("apply", {**wanted, "basis": basis})["verified"] == 1


def test_part_of_a_previewed_change_can_be_applied_and_nothing_else(open_office):
    one, two = first(open_office, "Wall"), first(open_office, "Wall", 1)
    whole = change(steps=(walls(on(one, height=3.0), on(two, height=3.0)),))
    basis = open_office.workspace.result("rehearse", whole)["basis"]
    more = change(steps=(walls(on(one, height=3.1)),))
    error = open_office.workspace.error("apply", {**more, "basis": basis})
    assert (error["code"], "not the change that was previewed" in error["message"]) == ("drift", True)
    part = change(steps=(walls(on(one, height=3.0)),))
    found = open_office.workspace.result("apply", {**part, "basis": basis})
    assert (found["verified"], len(found["changes"])) == (1, 1)
    assert open_office.archicad.elements[two.guid] == two
