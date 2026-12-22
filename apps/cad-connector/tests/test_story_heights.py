import pytest

from cad_connector.instances import Story
from cad_connector.plan_shapes import Outline
from cad_connector.story_heights import SILHOUETTE_POINTS, rise_of, silhouettes, storey_height, storeys_under

STORIES = [Story(-1, "KG", -3.2), Story(0, "EG", -0.2), Story(1, "1.OG", 4.0), Story(2, "2.OG", 8.0)]
WALL = {"zCoordinate": 7.8, "height": 3.1}


def drawn(kind: str, leaves: dict, host: dict | None = None) -> dict | None:
    rise = rise_of(kind, leaves, host, 8.0)
    return rise.drawn() if rise else None


def test_heights_count_from_the_floor_of_the_story():
    assert drawn("Wall", WALL) == {"base": -0.2, "height": 3.1}
    assert drawn("Column", {"zCoordinate": 8.0, "height": 2.9}) == {"base": 0.0, "height": 2.9}


def test_an_opening_stands_on_the_foot_of_its_wall():
    assert drawn("Window", {"sillHeight": 1.21, "height": 1.4}, WALL) == {"base": 1.01, "height": 1.4}
    assert drawn("Window", {"sillHeight": 1.21, "height": 1.4}) is None


def test_a_slab_hangs_below_its_top():
    slab = {"zCoordinate": 8.0, "offsetFromTop": 0.0, "thickness": 0.25}
    assert drawn("Slab", slab) == {"base": -0.25, "height": 0.25}


@pytest.mark.parametrize("leaves", [{}, {"zCoordinate": 8.0}, {"zCoordinate": 8.0, "height": 0}])
def test_an_element_that_says_no_height_has_none(leaves):
    assert drawn("Wall", leaves) is None
    assert drawn("Zone", {**WALL, **leaves}) is None


def test_a_story_reaches_up_to_the_next_and_stands_on_those_above_ground():
    assert storey_height(STORIES, STORIES[1]) == 4.2
    assert storey_height(STORIES, STORIES[3]) is None
    assert [one.name for one in storeys_under(STORIES, STORIES[3])] == ["EG", "1.OG"]
    assert storeys_under(STORIES, STORIES[1]) == []


def block(left: float, bottom: float, right: float, top: float) -> Outline:
    return Outline(((left, bottom), (right, bottom), (right, top), (left, top)), closed=True)


HOUSE = block(0, 0, 20, 10)


def test_a_silhouette_keeps_only_the_corners_that_show():
    jagged = [(x / 2, 0.2 * (x % 2)) for x in range(41)]
    (kept,) = silhouettes([Outline((*jagged, (20.0, 10.0), (0.0, 10.0)), closed=True), None], HOUSE.points)
    assert set(kept) == set(HOUSE.points)
    assert len(kept) <= SILHOUETTE_POINTS
    assert silhouettes([], HOUSE.points) == []


def test_a_silhouette_is_the_building_without_the_street_and_without_a_slab_on_a_slab():
    street, screed, wing = block(-40, -8, 60, -2), block(1, 1, 19, 9), block(20, 0, 30, 10)
    assert silhouettes([street, screed, HOUSE], HOUSE.points) == [list(HOUSE.points)]
    assert len(silhouettes([HOUSE, wing], [*HOUSE.points, (30.0, 10.0)])) == 2


def test_a_house_on_a_much_larger_base_keeps_the_base():
    assert len(silhouettes([block(-30, -30, 50, 40)], HOUSE.points)) == 1
