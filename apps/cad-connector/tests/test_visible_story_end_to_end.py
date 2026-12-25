import time

import pytest

from change_requests import BRICK_WALL, change, moving, rehearsed
from drawing_requests import placing_each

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
