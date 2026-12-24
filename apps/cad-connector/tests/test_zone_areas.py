import pytest

from cad_connector.zone_areas import FaceMove, area_change, face_moves

ROOM = {"polygonOutline": [{"x": 0, "y": 0}, {"x": 4, "y": 0}, {"x": 4, "y": 3}, {"x": 0, "y": 3}]}
EAST = {
    "begCoordinate.x": 4.1,
    "begCoordinate.y": -1,
    "endCoordinate.x": 4.1,
    "endCoordinate.y": 4,
    "begThickness": 0.2,
    "offsetFromOutside": 0.1,
    "flipped": False,
}


def moved(wall: dict, by: float) -> dict:
    return wall | {"begCoordinate.x": wall["begCoordinate.x"] + by, "endCoordinate.x": wall["endCoordinate.x"] + by}


def test_a_room_grows_by_the_strip_a_wall_leaves_when_it_moves_away():
    assert area_change(ROOM, face_moves(EAST, moved(EAST, 0.5))) == {"before": 12.0, "after": 13.5}


def test_a_thicker_wall_takes_its_strip_from_the_room():
    section = {"thickness": 0.4, "outerFace": 0.3, "innerFace": 0.1}
    assert area_change(ROOM, face_moves(EAST, EAST, section)) == {"before": 12.0, "after": pytest.approx(11.4)}


def test_a_room_no_moving_face_reaches_says_no_area_after():
    far = moved(EAST, 3)
    assert area_change(ROOM, face_moves(far, moved(far, 0.5))) == {"before": 12.0, "after": None}
    assert area_change(ROOM, []) == {"before": 12.0, "after": None}


def test_a_room_running_past_the_end_of_the_wall_says_no_area_after():
    short = EAST | {"begCoordinate.y": 1, "endCoordinate.y": 2}
    assert area_change(ROOM, face_moves(short, moved(short, 0.5))) == {"before": 12.0, "after": None}


def test_a_slanted_side_is_followed_along_its_own_line():
    room = {"polygonOutline": [{"x": 0, "y": 0}, {"x": 4, "y": 0}, {"x": 4, "y": 3}, {"x": 1, "y": 3}]}
    assert area_change(room, face_moves(EAST, moved(EAST, 0.5))) == {"before": 10.5, "after": 12.0}


def test_a_bent_wall_moves_no_face_it_can_name():
    assert face_moves(EAST | {"arcAngle": 0.5}, moved(EAST, 0.5)) == []
    assert area_change({"polygonOutline": []}, [FaceMove(((0, 0), (1, 0)), ((0, 1), (1, 1)))]) is None
