import math

from cad_connector.element_places import Box, Places, walked
from cad_connector.wire import ElementRow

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


def test_two_doors_in_one_place_keep_the_same_order_every_time():
    boxes = [on_circle(120), on_circle(120), on_circle(120, 6.0), on_circle(60)]
    assert order(boxes, on_circle(0, 9.0)) == [3, 2, 0, 1]
