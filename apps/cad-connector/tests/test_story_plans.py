import pytest

from cad_connector.calls import _small_enough
from cad_connector.story_plans import FURTHER_ROOM, ROOM, Room
from cad_connector.wire import RESULT_BYTES

LARGE = {"story": 1, "storyName": None, "shapes": ["x" * 1000] * (RESULT_BYTES // 1600)}


def test_what_one_story_leaves_of_the_room_goes_to_the_next():
    plan = {"shapes": [{"points": [(0, 0)] * 4}] * 10}
    left = Room(shapes=100, points=1000).without(plan)
    assert left == Room(90, 960)
    assert left.shared_by(3) == Room(30, 320)


def test_no_story_is_given_more_room_than_the_workspace_takes_for_one():
    assert FURTHER_ROOM.shared_by(1) == ROOM


def test_many_stories_together_are_still_an_answer_that_can_be_sent():
    bytes_of_a_point, bytes_of_a_shape = 22, 160
    drawn = sum(one.points * bytes_of_a_point + one.shapes * bytes_of_a_shape for one in (ROOM, FURTHER_ROOM))
    assert drawn < RESULT_BYTES


@pytest.mark.parametrize(("plans", "kept"), [(1, {"plan", "furtherPlans"}), (2, {"plan"}), (4, set())])
def test_the_further_stories_go_before_the_first_when_an_answer_is_too_large(plans, kept):
    small = LARGE | {"shapes": []}
    sizes = {1: (small, small), 2: (LARGE, LARGE), 4: (LARGE | {"shapes": LARGE["shapes"] * 2}, LARGE)}
    plan, further = sizes[plans]
    found = _small_enough({"basis": "b", "plan": plan, "furtherPlans": [further]})
    assert found.keys() - {"basis"} == kept
