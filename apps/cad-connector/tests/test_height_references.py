import pytest

from cad_connector.height_references import HeightReferences, rule_of
from cad_connector.wire import MeasuredFrom

SILL = "WindowDoor_SillHeightFromAnchor"
STORIES = HeightReferences({0: "Erdgeschoss", 1: "1. Obergeschoss"})
UPSTAIRS = MeasuredFrom(point="story", story=1, story_name="1. Obergeschoss")


def anchored(link: str, **more) -> dict:
    return {"details": {"sillHeight": 0.97, "verticalLink": link, **more}}


@pytest.mark.parametrize(
    ("link", "point"),
    [("SillToWallBottom", "wallBase"), ("HeaderToWallBottom", "wallBase"), ("SillToWallTop", "wallTop")],
)
def test_a_sill_counts_from_where_its_window_is_anchored(link, point):
    expected = MeasuredFrom(point=point)
    assert STORIES.of(SILL, 0, anchored(link)) == STORIES.of("sillHeight", 0, anchored(link)) == expected


def test_a_sill_anchored_to_a_story_names_the_story():
    assert STORIES.of(SILL, 0, anchored("SillToStory", verticalLinkStoryIndex=1)) == UPSTAIRS
    assert STORIES.of(SILL, 1, anchored("HeaderToStory")) == UPSTAIRS


def test_a_sill_whose_anchor_is_unknown_claims_no_reference():
    assert STORIES.of(SILL, 0, None) is None
    assert STORIES.of(SILL, 0, anchored("SillToSomethingNew")) is None


def test_elevations_and_offsets_name_what_they_count_from():
    assert STORIES.of("General_ElevationToProjectZero", 1, None) == MeasuredFrom(point="projectZero")
    assert STORIES.of("zCoordinate", 1, None) == MeasuredFrom(point="projectZero")
    assert STORIES.of("General_ElevationToSeaLevel", 1, None) == MeasuredFrom(point="seaLevel")
    assert STORIES.of("bottomOffset", 1, None) == UPSTAIRS
    assert STORIES.of("bottomOffset", None, None) is None


def test_a_field_that_is_no_height_has_no_reference():
    assert [rule_of(one) for one in ("General_Width", "height", "Öffnungen/Sturzhöhe", None, "")] == [None] * 5


def test_a_story_reference_reaches_the_wire_with_its_name():
    assert UPSTAIRS.model_dump(by_alias=True) == {"point": "story", "story": 1, "storyName": "1. Obergeschoss"}
    assert MeasuredFrom(point="wallBase").model_dump(by_alias=True) == {"point": "wallBase"}
