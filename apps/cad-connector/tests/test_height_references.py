import pytest

from cad_connector.height_references import HeightReferences
from cad_connector.wire import MeasuredFrom

SILL = "WindowDoor_SillHeightFromAnchor"
STORIES = HeightReferences({0: "Erdgeschoss", 1: "1. Obergeschoss"})


def anchored(link: str, **more) -> dict:
    return {"details": {"sillHeight": 0.97, "verticalLink": link, **more}}


@pytest.mark.parametrize(
    ("link", "point"),
    [("SillToWallBottom", "wallBase"), ("HeaderToWallBottom", "wallBase"), ("SillToWallTop", "wallTop")],
)
def test_a_sill_counts_from_where_its_window_is_anchored(link, point):
    expected = MeasuredFrom(point=point)
    assert STORIES.of(SILL, 0, anchored(link)) == STORIES.of("sillHeight", 0, anchored(link)) == expected


def test_a_sill_whose_anchor_is_unknown_claims_no_reference():
    assert STORIES.of(SILL, 0, None) is None
    assert STORIES.of(SILL, 0, anchored("SillToSomethingNew")) is None
