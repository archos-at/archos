import pytest

from cad_connector.story_heights import rise_after, rise_of

WALL = {"zCoordinate": 7.8, "height": 3.1}


def drawn(kind: str, leaves: dict, host: dict | None = None) -> dict | None:
    rise = rise_of(kind, leaves, host, 8.0)
    return rise.drawn() if rise else None


def test_heights_count_from_the_floor_of_the_story():
    assert drawn("Wall", WALL) == {"base": -0.2, "height": 3.1}
    assert drawn("Column", {"zCoordinate": 8.0, "height": 2.9}) == {"base": 0.0, "height": 2.9}


@pytest.mark.parametrize("leaves", [{}, {"zCoordinate": 8.0}, {"zCoordinate": 8.0, "height": 0}])
def test_an_element_that_says_no_height_has_none(leaves):
    assert drawn("Wall", leaves) is None
    assert drawn("Zone", {**WALL, **leaves}) is None


def after(kind: str, before: dict, changed: dict, host: dict | None = None) -> dict | None:
    rise = rise_after(kind, before, {**before, **changed}, host, 8.0)
    return rise.drawn() if rise else None


def test_a_wall_stands_on_its_new_foot_and_keeps_its_height():
    assert after("Wall", WALL | {"bottomOffset": -0.2}, {"bottomOffset": 0.1}) == {"base": 0.1, "height": 3.1}
    assert after("Wall", WALL, {"zCoordinate": 8.5, "height": 2.0}) == {"base": 0.5, "height": 2.0}


def test_a_wall_tied_to_the_story_above_keeps_its_top():
    tied = WALL | {"bottomOffset": -0.2, "topOffset": 0.0, "relativeTopStory": 1}
    assert after("Wall", tied, {"bottomOffset": 0.0}) == {"base": 0.0, "height": 2.9}
    assert after("Wall", tied, {"topOffset": -0.3}) == {"base": -0.2, "height": 2.8}
    assert after("Wall", tied, {"relativeTopStory": 2}) is None


def test_a_window_is_told_only_where_its_sill_is_what_stays():
    window = {"sillHeight": 0.9, "height": 1.5}
    for link in ({}, {"verticalLink": "SillToWallBottom"}):
        assert after("Window", window | link, {"height": 1.2}, WALL) == {"base": 0.7, "height": 1.2}
    assert after("Window", window | {"verticalLink": "HeaderToStory"}, {"height": 1.2}, WALL) is None
