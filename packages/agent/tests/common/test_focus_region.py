import pytest
from pydantic import ValidationError

from agent.common.focus_region import MAX_REGION_POINTS
from agent.common.focus_region import POINTS_FIELD
from agent.common.focus_region import FocusRegion
from agent.common.wire_v2 import ACCEPTED_CLIENT_FIELDS
from agent.common.wire_v2 import CLIENT_MESSAGE


def test_a_frame_is_its_four_corners_and_its_box_is_read_off_them():
    region = FocusRegion(page=2, points=[[0.12, 0.4], [0.37, 0.4], [0.37, 0.58], [0.12, 0.58]])
    assert region.box == pytest.approx((0.12, 0.4, 0.25, 0.18))
    assert region.is_rectangle
    assert region.outline[0] == (0.12, 0.4)


def test_a_free_shape_keeps_its_points_and_its_box_bounds_them():
    region = FocusRegion(page=1, points=[[0.2, 0.1], [0.5, 0.3], [0.3, 0.6]])
    assert region.box == pytest.approx((0.2, 0.1, 0.3, 0.5))
    assert not region.is_rectangle
    assert len(region.outline) == 3


def test_an_older_sender_s_box_is_read_as_its_corners():
    region = FocusRegion.model_validate({"page": 1, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.4, "annotation_id": "a1"})
    assert region.points == [[0.1, 0.2], [0.4, 0.2], [0.4, 0.6], [0.1, 0.6]]
    assert region.annotation_id == "a1"
    assert region.model_dump(exclude_none=True) == {
        "page": 1,
        "points": [[0.1, 0.2], [0.4, 0.2], [0.4, 0.6], [0.1, 0.6]],
        "annotation_id": "a1",
    }


def test_a_box_reaching_past_the_page_is_refused():
    with pytest.raises(ValidationError, match="reaches past the page"):
        FocusRegion.model_validate({"page": 1, "x": 0.9, "y": 0.5, "w": 0.3, "h": 0.3})


def test_a_narrow_box_keeps_its_width():
    region = FocusRegion.model_validate({"page": 1, "x": 0.1, "y": 0.1, "w": 1e-8, "h": 0.2})
    assert region.w == pytest.approx(1e-8)


def test_a_box_flush_with_the_edge_ends_on_it_despite_float_noise():
    region = FocusRegion.model_validate({"page": 1, "x": 0.3, "y": 0.2, "w": 0.7000000000000001, "h": 0.8})
    assert region.points[1] == [1.0, 0.2]


@pytest.mark.parametrize(
    "raw",
    [
        {"page": 1, "points": [[0.1, 0.1], [0.3, 0.3]]},
        {"page": 1, "points": [[0.1, 0.1], [0.2, 0.1], [0.3, 0.1]]},
        {"page": 1, "points": [[0.1, 0.1], [0.2, 0.2], [0.3, 0.3]]},
        {"page": 1, "points": [[0.1, 0.1], [0.1, 0.1], [0.1, 0.1]]},
        {"page": 1, "points": [[0.1, 0.1], [1.2, 0.1], [1.2, 0.3]]},
        {"page": 0, "points": [[0.1, 0.1], [0.2, 0.1], [0.2, 0.3]]},
        {"page": 1, "points": [[0.1, 0.1, 0.2], [0.2, 0.1], [0.2, 0.3]]},
        {"page": 1, "points": [[0.1 + i / 1000, 0.1 + (i % 2) / 10] for i in range(MAX_REGION_POINTS + 1)]},
        {"page": 1, "x": 0.1, "y": 0.1, "w": 0, "h": 0.2},
        {"page": 1, "x": -0.1, "y": 0.1, "w": 0.2, "h": 0.2},
        {"page": 1, "x": "0.1", "y": 0.1, "w": 0.2, "h": 0.2},
        {"page": 1, "points": [[0.1, 0.1], [0.2, 0.1], [0.2, 0.3]], "x": 0.1},
    ],
)
def test_what_is_no_place_on_the_page_is_refused(raw):
    with pytest.raises(ValidationError):
        FocusRegion.model_validate(raw)


def test_the_server_says_it_reads_points_so_a_page_knows_to_send_them():
    assert POINTS_FIELD in ACCEPTED_CLIENT_FIELDS


def test_a_steer_carries_a_place_as_points_too():
    steer = CLIENT_MESSAGE.validate_python(
        {
            "v": 2,
            "type": "steer",
            "conversation_id": "c1",
            "turn_id": "t1",
            "steer_id": "s1",
            "text": "die hier",
            "focus_region": {"page": 3, "points": [[0.41, 0.22], [0.58, 0.22], [0.58, 0.4], [0.41, 0.4]]},
        }
    )
    assert steer.focus_region.box == pytest.approx((0.41, 0.22, 0.17, 0.18))
