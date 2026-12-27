import pytest

from cad_connector.story_heights import rise_of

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
