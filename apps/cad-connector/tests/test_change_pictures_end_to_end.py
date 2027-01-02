import pytest

from cad_simulator import batch, writing
from cad_simulator.attributes import COMPOSITES
from cad_simulator.building import FIRST_DOOR
from change_requests import FIRE, change, setting

pytestmark = pytest.mark.e2e
COMPOSITE, NUMBER = "Construction_CompositeName", "Türen/Türnummer"
AW25, AW38 = COMPOSITES[1], COMPOSITES[2]


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps = archicad.elements, list(archicad.undo_steps)
    yield shared_office
    archicad.elements, archicad.undo_steps = elements, steps


def of_kind(office, kind: str, story: int = 0) -> list:
    return [one for one in office.archicad.elements.values() if (one.kind, one.story) == (kind, story)]


def outer_walls(office, story: int = 0) -> list:
    return [one for one in of_kind(office, "Wall", story) if one.details["begThickness"] > 0.2]


def shapes(answer: dict, role: str) -> dict:
    return {one["guid"]: one for one in answer["plan"]["shapes"] if one["role"] == role}


def rebuilt(*walls, name: str = AW38) -> dict:
    return change(*(setting(name, COMPOSITE, one.guid) for one in walls))


def applied(office, wanted: dict) -> dict:
    return office.workspace.result("apply", {**wanted, "basis": office.workspace.result("rehearse", wanted)["basis"]})


def test_writing_over_a_formula_is_said_and_can_be_taken_back(open_office):
    calculated = f"0.{open_office.archicad.elements[FIRST_DOOR].element_id}"
    written = applied(open_office, change(setting("T2.01", NUMBER)))["changes"][0]
    assert (written["before"], written["beforeStatus"]) == (calculated, "calculated")
    assert (written["after"], written["afterStatus"]) == ("T2.01", "own")
    back = change({"guid": FIRST_DOOR, "property": NUMBER, "useDefault": True})
    preview = open_office.workspace.result("rehearse", back)["changes"][0]
    assert [preview[one] for one in ("before", "beforeStatus", "after", "afterStatus")] == [
        "T2.01",
        "own",
        None,
        "calculated",
    ]
    found = applied(open_office, back)
    assert (found["changes"][0]["after"], found["confirmedElements"]) == (calculated, 1)
    assert open_office.workspace.result("rehearse", back)["unchanged"] == 1


def test_the_elements_that_did_not_take_a_value_are_counted_and_named(open_office, monkeypatch):
    doors = of_kind(open_office, "Door")

    def all_but_the_last(archicad, given):
        writing.set_property_values(archicad, {"elementPropertyValues": given["elementPropertyValues"][:-1]})
        return {"executionResults": [writing.SUCCESS] * len(given["elementPropertyValues"])}

    monkeypatch.setitem(batch.BATCHABLE, "SetPropertyValuesOfElements", all_but_the_last)
    found = applied(open_office, change(*(setting("EI 90", FIRE, one.guid) for one in doors)))
    assert (found["elements"], found["confirmedElements"]) == (len(doors), len(doors) - 1)
    missed = found["notConfirmed"][0]
    assert (missed["elementId"], missed["after"]) == (doors[-1].element_id, "EI 90")
    assert missed["found"] == missed["before"] != "EI 90"


def test_a_step_that_changed_nothing_is_not_confirmed_by_the_element_still_being_there(open_office, monkeypatch):
    wall = outer_walls(open_office)[0]
    untouched = lambda archicad, given: {"executionResults": [writing.SUCCESS]}  # noqa: E731
    monkeypatch.setitem(batch.BATCHABLE, "ModifyWalls", untouched)
    found = applied(open_office, rebuilt(wall, name=AW25))
    assert (found["elements"], found["confirmedElements"], found["verified"]) == (1, 0, 0)
    assert [(one["guid"], one["after"], one["found"]) for one in found["notConfirmed"]] == [(wall.guid, AW25, None)]


def test_a_change_over_several_stories_draws_each_of_them(open_office):
    walls = {story: outer_walls(open_office, story) for story in (0, 1, 2)}
    answer = open_office.workspace.result("rehearse", rebuilt(*walls[0], *walls[1][:3], walls[2][0]))
    plans = [answer["plan"], *answer["furtherPlans"]]
    assert [(one["story"], one["storyName"]) for one in plans] == [
        (0, "Erdgeschoss"),
        (1, "1. Obergeschoss"),
        (2, "2. Obergeschoss"),
    ]
    heights = [one["elevation"] for one in plans]
    assert heights == sorted(set(heights))
    told = [{one["guid"] for one in plan["shapes"] if one["role"] == "changed"} for plan in plans]
    assert told == [{one.guid for one in found} for found in (walls[0], walls[1][:3], walls[2][:1])]
    assert all(any(one["role"] == "context" for one in plan["shapes"]) for plan in plans)


def test_a_change_on_one_story_names_no_other(open_office):
    assert "furtherPlans" not in open_office.workspace.result("rehearse", rebuilt(*outer_walls(open_office)))


def test_a_height_that_changes_is_told_beside_the_one_until_now(open_office):
    wall = outer_walls(open_office)[0]
    lower = {"wallsWithDetails": [{"elementId": {"guid": wall.guid}, "height": 2.5}]}
    plan = open_office.workspace.result(
        "rehearse", change(steps=({"command": "elements_modify_walls", "params": lower},))
    )
    shape = shapes(plan, "changed")[wall.guid]
    assert (shape["height"], shape["was"]) == (2.5, {"base": shape["base"], "height": wall.details["height"]})
    assert not any("was" in one for one in shapes(plan, "context").values())


def test_a_sill_written_as_a_property_is_told_as_a_height(open_office):
    window = of_kind(open_office, "Window")[0]
    sill = setting(1.25, "WindowDoor_SillHeightFromAnchor", window.guid)
    shape = shapes(open_office.workspace.result("rehearse", change(sill)), "changed")[window.guid]
    assert shape["base"] - shape["was"]["base"] == pytest.approx(1.25 - window.details["sillHeight"])
    assert shape["height"] == shape["was"]["height"]
