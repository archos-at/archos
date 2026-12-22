import pytest
from check import HERE, RECORDED, TASKS, faults, fields_of, guid_of, meant, name_group, reference, unlike

from cad_simulator.recorded import recorded_building, recorded_layouts
from change_requests import change
from drawing_requests import DELETE, PLACE_LABELS, REWRITE_DIMENSIONS, one_step, renaming

pytestmark = pytest.mark.e2e
NAMES, ELEMENTS = RECORDED["names"], RECORDED["elements"]
CHANGING = [one for one in TASKS if (fields_of(one) or one.keys() & {"create", "delete"}) and "open_before" not in one]


@pytest.fixture(scope="module")
def recorded_office(shared_office):
    archicad = shared_office.archicad
    model, before = HERE / "recorded_model.json", (archicad.elements, archicad.layouts)
    archicad.elements, archicad.layouts = recorded_building(model), recorded_layouts(model)
    yield shared_office
    archicad.elements, archicad.layouts = before


def right_change(task) -> dict:
    chosen = [(one, {"elementId": {"guid": guid_of(one)}}) for one in meant(task, ELEMENTS, NAMES)]
    if "delete" in task:
        return one_step(DELETE, {"elements": [held for _, held in chosen]})
    if "create" in task:
        labels = [{"parentElementId": held["elementId"], "text": one["elementId"]} for one, held in chosen]
        return one_step(PLACE_LABELS, {"labelsData": labels})
    if "dimensionText" in fields_of(task):
        measured = [{"index": 1, "content": "MeasuredValue"}]
        items = [{**held, "witnessPointTexts": measured} for _, held in chosen]
        return one_step(REWRITE_DIMENSIONS, {"dimensionsWithDetails": items})
    values = reference(task, ELEMENTS, NAMES)
    if "layoutName" in fields_of(task):
        return renaming(*((one["guid"], {"newName": one["value"]}) for one in values))
    return change(*values)


@pytest.mark.parametrize("task", CHANGING, ids=lambda task: task["id"])
def test_a_preview_of_the_right_change_meets_the_criteria(recorded_office, task):
    found = recorded_office.workspace.result("rehearse", right_change(task))
    told = " ".join(name_group(one) for one in unlike(task, ELEMENTS, NAMES))
    assert found["changes"]
    assert faults(task, ELEMENTS, NAMES, found["changes"], told) == []


def test_the_read_sets_the_odd_exterior_walls_apart(recorded_office):
    position = {"property": "Category_Position", "operator": "eq", "value": "Außen"}
    found = recorded_office.workspace.result("elements", {"types": ["Wall"], "stories": [2], "where": [position]})
    groups = {(one["idPrefix"], one["composite"] is None, one["thickness"]) for one in found["groups"]}
    assert groups == {
        ("AW", False, 0.38),
        ("FW", False, 0.38),
        ("AW_Aufzug", True, 0.2),
        ("AW_Attika", True, 0.2),
        ("AW_Stiege", True, 0.2),
    }
    assert sum(one["count"] for one in found["groups"]) == found["total"] == 17


def test_doors_are_read_in_the_order_of_a_walk_round_the_story(recorded_office):
    asked = {"types": ["Door"], "stories": [2], "columns": ["Place_Clockwise", "Türen/Türnummer"]}
    found = recorded_office.workspace.result("elements", asked)
    places = [one["values"]["Place_Clockwise"] for one in found["rows"]]
    doors = [one for one in ELEMENTS if one["type"] == "Door" and one["story"] == 2]
    walked = [one["guid"] for one in sorted(doors, key=lambda one: one["values"]["Place_Clockwise"])]
    read = [one["guid"] for one in found["rows"]]
    turn = walked.index(read[0])
    assert places == sorted(places)
    assert read == walked[turn:] + walked[:turn]
    assert {one["key"]: one["calculated"] for one in found["columns"]} == {
        "Place_Clockwise": False,
        "Türen/Türnummer": True,
    }
