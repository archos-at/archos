import pytest
from check import HERE, RECORDED, TASKS, faults, name_group, reference, unlike

from cad_simulator.recorded import recorded_building

pytestmark = pytest.mark.e2e
NAMES, ELEMENTS = RECORDED["names"], RECORDED["elements"]
CHANGING = [one for one in TASKS if not one.get("question") and "open_before" not in one]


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
    wanted = {"title": task["id"], "properties": reference(task, ELEMENTS, NAMES), "steps": []}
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
        ("AW_Aufzug", True, 0.2),
        ("AW_Attika", True, 0.2),
        ("AW_Stiege", True, 0.2),
    }
    assert sum(one["count"] for one in found["groups"]) == found["total"] == 17
