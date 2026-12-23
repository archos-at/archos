import pytest

from cad_simulator import batch, writing
from cad_simulator.attributes import (
    COMPOSITES,
    HIDDEN_WORK_LAYER,
    LAYERS,
    ZONE_CATEGORIES,
    attribute_guid,
)
from cad_simulator.building import FIRST_DOOR
from change_requests import BRICK_WALL, FIRE, NOWHERE, change, moving, setting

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


def test_moving_a_wall_shows_where_it_goes_and_nothing_else_is_reported(open_office):
    preview, found = applied(open_office, change(steps=(moving(host(open_office).guid, 0.5),)))
    assert fields(preview) == [("modify", "position.x", 6.0, 6.5)]
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (1, 0, [])


def test_steps_on_the_same_element_add_up_to_one_row(open_office):
    wall = first(open_office, "Wall")
    steps = (walls(on(wall, height=3.0)), walls(on(wall, height=3.4)), moving(wall.guid, 1), moving(wall.guid, 1))
    preview, found = applied(open_office, change(steps=steps))
    assert fields(preview) == [("modify", "height", 2.75, 3.4), ("modify", "position.x", 0.0, 2.0)]
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (2, 0, [])


def test_a_rotation_is_shown_in_degrees_and_measured(open_office):
    turn = {"beginPoint": {"x": 1, "y": 0}, "endPoint": {"x": 0, "y": 1}, "origin": {"x": 0, "y": 0}}
    wall = first(open_office, "Wall")
    wanted = change(steps=(step("elements_rotate_elements", "elementsWithRotations", on(wall, rotation=turn)),))
    preview, found = applied(open_office, wanted)
    assert fields(preview) == [("modify", "rotation", 0.0, 90.0)]
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (1, 0, [])


def test_a_copy_is_a_new_element_and_gets_its_guid(open_office):
    wall = host(open_office)
    copying = moving(wall.guid, 20)
    copying["params"]["elementsWithMoveVectors"][0]["copy"] = True
    preview, found = applied(open_office, change(steps=(copying,)))
    assert fields(preview) == [("create", None, None, {"copyOf": wall.element_id})]
    assert [(one["guid"], one["type"], one["story"]) for one in preview["changes"]] == [(None, "Wall", 0)]
    copy = open_office.archicad.elements[found["changes"][0]["guid"]]
    assert copy.guid != wall.guid
    assert copy.details["begCoordinate"]["x"] == wall.details["begCoordinate"]["x"] + 20
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (1, 0, [])


def test_a_new_window_names_its_wall_its_story_and_its_size(open_office):
    wall = first(open_office, "Wall", 2)
    preview, found = applied(
        open_office, change(steps=(in_wall(wall.guid, 1.5, width=0.9, height=1.2, sillHeight=0.9, id="F-201"),))
    )
    size = {"hostWall": wall.element_id, "width": 0.9, "height": 1.2, "sillHeight": 0.9}
    size["fromToolSettings"] = ["libraryPartName", "ModelView_LayerName"]
    assert fields(preview) == [("create", None, None, size)]
    assert [(one["type"], one["elementId"], one["story"]) for one in preview["changes"]] == [("Window", "F-201", 2)]
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (1, 0, [])


def test_a_door_goes_into_a_wall_an_earlier_step_makes(open_office):
    line = {"begCoordinate": {"x": 0, "y": 30}, "endCoordinate": {"x": 3, "y": 30}, "floorIndex": 1}
    created = {"resultOf": {"commandIndex": 0, "path": "elements[0].elementId"}}

    def wanted(at: float) -> dict:
        door = {"ownerWallId": created, "centerOffset": at, "width": 0.9}
        return change(
            steps=(
                step("elements_create_walls", "wallsData", BRICK_WALL | line),
                step("elements_create_doors", "doorsData", door),
            )
        )

    preview, found = applied(open_office, wanted(1.5))
    assert [(one["type"], one["story"]) for one in preview["changes"]] == [("Wall", 1), ("Door", 1)]
    assert preview["changes"][0]["after"] == {
        "length": 3.0,
        "height": 2.75,
        "thickness": 0.12,
        "buildingMaterial": "Hochlochziegel",
        "fromToolSettings": ["ModelView_LayerName"],
    }
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (2, 0, [])
    assert "3.00 m long" in open_office.workspace.error("rehearse", wanted(2.9))["message"]


def test_a_hatch_is_called_a_hatch_and_has_its_story(open_office):
    corners = [{"x": 0, "y": 0}, {"x": 2, "y": 0}, {"x": 2, "y": 2}, {"x": 0, "y": 2}]
    hatch = step("elements_create_hatches", "hatchesData", {"coordinates": corners, "floorInd": 2})
    preview, found = applied(open_office, change(steps=(hatch,)))
    assert [(one["type"], one["story"], one["after"]) for one in preview["changes"]] == [
        ("Hatch", 2, {"area": 4.0, "fromToolSettings": ["ModelView_LayerName"]})
    ]
    assert found["verified"] == 1


def test_attributes_are_set_by_name_like_properties(open_office):
    wall, slab, zone = (first(open_office, kind) for kind in ("Wall", "Slab", "Zone"))
    wanted = change(
        setting(AW38, COMPOSITE, wall.guid),
        setting(AW38, COMPOSITE, slab.guid),
        setting(LAYERS[HIDDEN_WORK_LAYER], LAYER, wall.guid),
        setting(LAYERS[HIDDEN_WORK_LAYER], LAYER, FIRST_DOOR),
        setting(ZONE_CATEGORIES[2], CATEGORY, zone.guid),
        setting(ZONE_CATEGORIES[1], CATEGORY, first(open_office, "Zone", 1).guid),
        setting("EI 90", FIRE, wall.guid),
    )
    preview, found = applied(open_office, wanted)
    rows = {(one["elementId"], one["field"]): (one["action"], one["before"], one["after"]) for one in found["changes"]}
    assert rows[wall.element_id, COMPOSITE] == ("set", None, AW38)
    assert rows[wall.element_id, LAYER] == ("set", "Wände", "Abbruch")
    assert rows["T-21", LAYER] == ("set", "Öffnungen", "Abbruch")
    assert rows[zone.element_id, CATEGORY] == ("set", "Wohnen", "Nasszelle")
    assert rows[wall.element_id, FIRE] == ("set", "REI 60", "EI 90")
    assert preview["unchanged"] == 1
    assert found["unverified"] == 0
    assert len(open_office.archicad.undo_steps) == 1
    asked = {"guids": [wall.guid, zone.guid], "columns": [LAYER, COMPOSITE, CATEGORY]}
    read = open_office.workspace.result("elements", asked)
    assert {one["type"]: list(one["values"].values()) for one in read["rows"]} == {
        "Wall": ["Abbruch", AW38, None],
        "Zone": ["Räume", None, "Nasszelle"],
    }
    assert all(one["editable"] for one in read["columns"])


def test_the_attribute_keys_are_found_with_the_names_they_take(open_office):
    found = open_office.workspace.result("properties", {"search": "zonecategory"})["properties"]
    assert [(one["key"], one["editable"], one["options"]) for one in found] == [
        (CATEGORY, True, list(ZONE_CATEGORIES.values()))
    ]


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


@pytest.mark.parametrize(
    ("kind", "key", "value", "said"),
    [
        ("Wall", COMPOSITE, "AW 38", AW38),
        ("Wall", LAYER, "Abruch", "Abbruch"),
        ("Zone", CATEGORY, "Wohnraum", "Wohnen"),
        ("Door", COMPOSITE, AW38, "has no composite"),
        ("Wall", CATEGORY, "Wohnen", "has no zone category"),
    ],
)
def test_an_attribute_that_cannot_be_set_says_what_would_fit(open_office, kind, key, value, said):
    wanted = change(setting(value, key, first(open_office, kind).guid))
    error = open_office.workspace.error("rehearse", wanted)
    assert error["code"] == "invalid"
    assert said in error["message"]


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


def test_a_typed_thickness_is_refused_with_the_composites_that_come_closest(open_office):
    layered = host(open_office)
    applied(open_office, change(setting("AW 25 HLZ + 18 WDVS", "Construction_CompositeName", layered.guid)))
    wanted = change(setting(0.5, "General_Thickness", layered.guid))
    error = open_office.workspace.error("rehearse", wanted)
    assert error["code"] == "invalid"
    assert "is 0.43 m thick; 0.5 m has no composite" in error["message"]
    assert "'AW 38 HLZ + 14 WDVS' 0.52 m" in error["message"]
    exact = open_office.workspace.error("rehearse", change(setting(0.52, "General_Thickness", layered.guid)))
    assert "0.52 m has a composite. The closest for a Wall: 'AW 38 HLZ + 14 WDVS' 0.52 m" in exact["message"]
