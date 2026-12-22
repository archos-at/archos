import math

import pytest

from cad_connector.element_places import Box, Places, walked
from cad_connector.wire import CallFailed, ElementRow

ROOM = "00000000-0000-4000-8000-0000000000FF"


def guid(number: int) -> str:
    return f"00000000-0000-4000-8000-{number:012d}"


def box(x: float, y: float, half: float = 0.5) -> Box:
    return Box(x - half, x + half, y - half, y + half)


def on_circle(degrees: float, radius: float = 10.0) -> Box:
    return box(radius * math.sin(math.radians(degrees)), radius * math.cos(math.radians(degrees)))


def order(boxes: list[Box], start: Box, direction: str = "clockwise", start_at: str = ROOM) -> list[int]:
    rows = [ElementRow(guid=guid(at), type="Door", element_id=f"T-{at}", story=0) for at in range(len(boxes))]
    known = {ROOM: start} | {guid(at): one for at, one in enumerate(boxes)}
    found = walked(rows, Places(known, {0: (0.0, 0.0)}), {0: start_at}, direction)
    return [int(one.guid[-12:]) for one in found]


def test_the_doors_of_the_room_come_first_also_the_one_just_behind_its_middle():
    stairwell = box(10, 0, 1.5)
    boxes = [on_circle(200), box(10, 1.6), on_circle(115), box(10, -1.6), on_circle(65), on_circle(45)]
    assert order(boxes, stairwell) == [1, 3, 2, 0, 5, 4]
    assert order(boxes, stairwell, "counterclockwise") == [3, 1, 4, 5, 0, 2]


def test_two_doors_in_one_place_keep_the_same_order_every_time():
    boxes = [on_circle(120), on_circle(120), on_circle(120, 6.0), on_circle(60)]
    assert order(boxes, on_circle(0, 9.0)) == [3, 2, 0, 1]


def test_a_door_the_walk_starts_at_is_the_first_and_its_other_leaf_the_second():
    boxes = [on_circle(90), box(10, 1.0), on_circle(200), on_circle(75)]
    assert order(boxes, boxes[0], start_at=guid(0)) == [0, 1, 2, 3]


def test_a_room_beside_the_room_the_walk_starts_at_waits_for_its_turn():
    boxes = [on_circle(90), on_circle(78, 10.0), on_circle(102), on_circle(200)]
    assert order(boxes, boxes[0], start_at=guid(0)) == [0, 2, 3, 1]


def test_an_element_without_a_place_is_named():
    row = ElementRow(guid=guid(1), type="Door", element_id="T-1", story=0)
    with pytest.raises(CallFailed, match="T-1"):
        walked([row], Places({ROOM: box(0, 0)}, {0: (0.0, 0.0)}), {0: ROOM}, "clockwise")
