from cad_connector.zone_areas import area_change, face_moves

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


def test_a_room_no_moving_face_reaches_says_no_area_after():
    far = moved(EAST, 3)
    assert area_change(ROOM, face_moves(far, moved(far, 0.5))) == {"before": 12.0, "after": None}
    assert area_change(ROOM, []) == {"before": 12.0, "after": None}
