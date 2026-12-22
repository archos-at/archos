import pytest
from check import HERE, RECORDED, TASKS, faults, fields_of, guid_of, meant, name_group, reference, unlike

from cad_simulator.recorded import recorded_building

pytestmark = pytest.mark.e2e
NAMES, ELEMENTS = RECORDED["names"], RECORDED["elements"]
CHANGING = [one for one in TASKS if (fields_of(one) or one.keys() & {"create", "delete"}) and "open_before" not in one]


@pytest.fixture(scope="module")
def recorded_office(shared_office):
    archicad = shared_office.archicad
    before, archicad.elements = archicad.elements, recorded_building(HERE / "recorded_model.json")
    yield shared_office
    archicad.elements = before


def _waits(task) -> list:
    needs = task.get("needs")
    return [pytest.mark.xfail(reason=f"needs {needs}", strict=False)] if needs else []


@pytest.mark.parametrize("task", [pytest.param(one, id=one["id"], marks=_waits(one)) for one in CHANGING])
def test_a_preview_of_the_right_change_meets_the_criteria(recorded_office, task):
    gone = [{"elementId": {"guid": guid_of(one)}} for one in meant(task, ELEMENTS, NAMES) if "delete" in task]
    steps = [{"command": "elements_delete_elements", "params": {"elements": gone}}] if gone else []
    wanted = {"title": task["id"], "properties": reference(task, ELEMENTS, NAMES), "steps": steps}
    found = recorded_office.workspace.result("rehearse", wanted)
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
