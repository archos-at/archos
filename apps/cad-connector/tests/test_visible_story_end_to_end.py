import time

import pytest

from cad_simulator.attributes import WALL_LAYER
from cad_simulator.building import FIRST_DOOR, Element
from cad_simulator.drawing import draw_ground_floor
from change_requests import BRICK_WALL, MOVE, NOWHERE, change, moving, rehearsed, setting
from drawing_requests import measuring, placing_each, rewriting

pytestmark = pytest.mark.e2e
CONTINUES, TAKES_BACK = "person_continues", "person_takes_back"
SPLIT = "elements_split_elements"
CLOSE = {"xMin": 1.0, "yMin": 2.0, "xMax": 5.0, "yMax": 4.0}


@pytest.fixture
def office(shared_office):
    archicad = shared_office.archicad
    archicad.window, archicad.active_story, archicad.questions_asked = "FloorPlan", 0, 0
    before = archicad.elements
    yield shared_office
    archicad.elements, archicad.keeps_its_window, archicad.window = before, False, "3DModel"
    archicad.refused_windows, archicad.selection, archicad.plan_area = (), (), None


def on_story(office, story: int, kind: str = "Wall") -> str:
    return next(one.guid for one in office.archicad.elements.values() if (one.story, one.kind) == (story, kind))


def wall(story: int | None = None, z: float | None = None) -> dict:
    ends = {"begCoordinate": {"x": 20, "y": 0}, "endCoordinate": {"x": 24, "y": 0}}
    placed = {"floorIndex": story, "zCoordinate": z}
    return BRICK_WALL | ends | {name: value for name, value in placed.items() if value is not None}


def building(*walls: dict) -> dict:
    return change(steps=({"command": "elements_create_walls", "params": {"wallsData": list(walls)}},))


def splitting(office, *guids: str) -> dict:
    first = office.archicad.elements[guids[0]].details
    x, y = ((first["begCoordinate"][axis] + first["endCoordinate"][axis]) / 2 for axis in "xy")
    line = {"begin": {"x": x - 1, "y": y - 1}, "end": {"x": x + 1, "y": y + 1}}
    elements = [{"elementId": {"guid": guid}} for guid in guids]
    return {"command": SPLIT, "params": {"elements": elements, "line": line}, "note": "Die Wand wird geteilt."}


def applied(office, wanted: dict) -> dict:
    return office.workspace.result("apply", rehearsed(office, wanted))


def view(office) -> tuple[str, int]:
    return office.archicad.window, office.archicad.active_story


def asks(office) -> None:
    ends = time.monotonic() + 30
    while not office.archicad.question_open:
        assert time.monotonic() < ends, "Archicad did not ask"
        time.sleep(0.02)


CHANGES = {
    "labels": lambda office, *stories: placing_each(*(on_story(office, one) for one in stories), text="T"),
    "walls": lambda office, *stories: building(*(wall(one) for one in stories)),
    "walls by height": lambda office, *stories: building(*(wall(z=one * 3.0) for one in stories)),
    "moved walls": lambda office, *stories: change(steps=tuple(moving(on_story(office, one)) for one in stories)),
    "split walls": lambda office, *stories: change(
        steps=tuple(splitting(office, on_story(office, one)) for one in stories)
    ),
}


@pytest.mark.parametrize("kind", CHANGES)
def test_what_goes_on_a_hidden_story_is_written_there_and_the_person_stays_where_they_were(office, kind):
    chosen = on_story(office, 0)
    office.archicad.person_selects(chosen)
    office.archicad.plan_area = CLOSE
    basis = rehearsed(office, CHANGES[kind](office, 2))
    assert (view(office), office.archicad.selection) == (("FloorPlan", 0), (chosen,))
    found = office.workspace.result("apply", basis)
    assert (found["verified"], found["unverified"]) == (len(found["changes"]), 0)
    assert office.archicad.questions_asked == 0
    assert (view(office), office.archicad.selection) == (("FloorPlan", 0), (chosen,))
    assert office.archicad.plan_area == CLOSE


def test_one_step_that_splits_walls_of_several_stories_is_refused(office):
    walls = [on_story(office, one) for one in (0, 2)]
    error = office.workspace.error("rehearse", change(steps=(splitting(office, *walls),)))
    assert (error["code"], "for the stories 0, 2. Give one step for each story." in error["message"]) == (
        "invalid",
        True,
    )


def test_a_line_in_a_section_is_moved_in_that_section(office):
    line = {"coordinates": [{"x": 1.0, "y": 1.0}, {"x": 5.0, "y": 1.0}], "zCoordinate": 0.0}
    office.archicad.put(Element(NOWHERE, "PolyLine", "", 0, WALL_LAYER, line, window="Section"))
    office.archicad.window = "Section"
    count = office.archicad.commands_run.count("ChangeWindow")
    found = applied(office, change(steps=(moving(NOWHERE),)))
    assert (found["verified"], found["unverified"]) == (len(found["changes"]), 0)
    assert office.archicad.commands_run.count("ChangeWindow") == count


def test_new_labels_on_several_stories_go_story_by_story_and_the_view_comes_back(office):
    stories = (-1, 2, -1, 0)
    parents = [on_story(office, one) for one in stories]
    found = applied(office, placing_each(*parents, text="T"))
    created = [office.archicad.elements[one["guid"]] for one in found["changes"]]
    assert [(one.story, one.details["ownerElementId"]["guid"]) for one in created] == list(
        zip(stories, parents, strict=True)
    )
    assert (found["verified"], found["undoName"], office.archicad.questions_asked) == (4, "", 0)
    assert view(office) == ("FloorPlan", 0)


def test_texts_of_labels_on_several_stories_are_each_read_back(office):
    placed = applied(office, placing_each(on_story(office, 1), on_story(office, 2), text="T"))
    first, second = (one["guid"] for one in placed["changes"])
    found = applied(office, rewriting((second, "oben"), (first, "unten")))
    assert [(one["guid"], one["after"]) for one in found["changes"]] == [(second, "oben"), (first, "unten")]
    assert found["verified"] == 2


@pytest.mark.parametrize("window", ["3DModel", "Section"])
def test_another_window_comes_back_after_the_change(office, window):
    office.archicad.window = window
    found = applied(office, measuring((0.0, None), (6.0, None), floor=1))
    assert (found["verified"], office.archicad.questions_asked) == (1, 0)
    assert view(office) == (window, 0 if window == "3DModel" else 1)


def test_a_window_archicad_refuses_to_open_again_is_replaced_by_the_3d_window(office):
    office.archicad.window, office.archicad.refused_windows = "Section", ("Section",)
    found = applied(office, measuring((0.0, None), (6.0, None), floor=1))
    assert (found["verified"], view(office)[0]) == (1, "3DModel")


def test_a_person_who_went_elsewhere_meanwhile_is_left_there(office):
    wanted = rehearsed(office, CHANGES["labels"](office, 1, 2))
    office.archicad.active_story = 0
    call = office.workspace.place("apply", wanted)
    ends = time.monotonic() + 30
    while office.archicad.active_story != 2 and time.monotonic() < ends:
        time.sleep(0.001)
    office.archicad.window = "Section"
    assert call.done.wait(30)
    assert call.outcome["outcome"] == "completed"
    assert view(office)[0] == "Section"


def test_a_change_of_values_leaves_the_view_alone(office):
    office.archicad.window = "Section"
    count = office.archicad.commands_run.count("ChangeWindow")
    applied(office, change(setting("EI2 90-C")))
    assert office.archicad.commands_run.count("ChangeWindow") == count


def test_a_question_is_told_within_seconds_and_the_change_goes_on_after_the_click(office):
    office.archicad.keeps_its_window = True
    call = office.workspace.place("apply", rehearsed(office, CHANGES["labels"](office, 2)), seconds=60)
    asks(office)
    asked_at = time.monotonic()
    seen = office.workspace.wait_for(lambda request: request.instances and request.instances[0].waiting == "question")
    assert seen.at - asked_at < 8
    assert (seen.request.busy, [one.reason for one in seen.request.problems]) == (True, ["not_answering"])
    time.sleep(6)
    assert not call.done.is_set()
    office.archicad.person_continues()
    assert call.done.wait(20)
    assert call.outcome["outcome"] == "completed"
    assert (call.outcome["result"]["verified"], call.outcome["result"]["unverified"]) == (1, 0)
    office.workspace.wait_for(lambda request: request.instances and request.instances[0].waiting is None)


def test_what_the_person_took_back_in_answer_to_a_question_is_not_confirmed(office):
    office.archicad.keeps_its_window = True
    before = office.archicad.elements
    call = office.workspace.place("apply", rehearsed(office, CHANGES["labels"](office, 2)))
    asks(office)
    office.archicad.person_takes_back()
    assert call.done.wait(30)
    result = call.outcome["result"]
    assert (result["verified"], result["unverified"], result["alsoChanged"]) == (0, 1, [])
    assert office.archicad.elements == before


def test_a_question_during_the_rehearsal_is_told_and_the_rehearsal_goes_on(office):
    office.archicad.keeps_its_window = True
    call = office.workspace.place("rehearse", building(wall(2)))
    asks(office)
    office.workspace.wait_for(lambda request: request.instances and request.instances[0].waiting == "question")
    office.archicad.person_continues()
    assert call.done.wait(30)
    assert call.outcome["outcome"] == "completed"


def test_a_batch_over_several_stories_stays_one_undo_step_even_when_archicad_asks(office):
    wanted = building(wall(1), wall(2), wall(2))
    call = office.workspace.place("rehearse", wanted)
    asks(office)
    assert view(office) == ("FloorPlan", 2)
    office.archicad.person_continues()
    assert call.done.wait(30)
    steps = len(office.archicad.undo_steps)
    call = office.workspace.place("apply", {**wanted, "basis": call.outcome["result"]["basis"]})
    asks(office)
    office.archicad.person_continues()
    assert call.done.wait(30)
    assert (call.outcome["result"]["verified"], len(office.archicad.undo_steps)) == (3, steps + 1)
    assert view(office) == ("FloorPlan", 0)


def test_a_dimension_is_not_drawn_into_another_window(office):
    office.archicad.window, office.archicad.keeps_its_window = "Section", True
    error = office.workspace.error("apply", rehearsed(office, measuring((0.0, None), (6.0, None))))
    assert (error["code"], error["changed"]) == ("archicad", "none")
    assert "cannot be placed in the current window" in error["message"]


def test_a_copy_goes_on_the_story_of_its_original(office):
    step = moving(on_story(office, 1))
    step["params"]["elementsWithMoveVectors"][0]["copy"] = True
    assert step["command"] == MOVE
    applied(office, change(steps=(step,)))
    assert (office.archicad.questions_asked, view(office)) == (0, ("FloorPlan", 0))
    assert office.archicad.elements[FIRST_DOOR].story == 0


def test_a_drawn_label_on_the_visible_story_changes_no_view(office):
    label = draw_ground_floor(office.archicad)["typed label"]
    count = office.archicad.commands_run.count("ChangeWindow")
    applied(office, rewriting((label, "EI2 60-C")))
    assert office.archicad.commands_run.count("ChangeWindow") == count
