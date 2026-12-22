import math

import pytest

from cad_connector.layout_names import off_pattern, pattern, repeated
from cad_connector.text_boxes import TextBox, is_inside, overlapping, text_box

STYLE = {"anchor": "LeftBottom", "angle": 0.0, "fixedSize": True, "boxWidth": 10.0, "boxHeight": 4.0}
SQUARE = [(0.0, 0.0), (4.0, 0.0), (4.0, 4.0), (0.0, 4.0)]


def label(x: float = 0.0, y: float = 0.0, **style) -> dict:
    place = {"x": x, "y": y}
    far = {"x": x + 5, "y": y}
    return {
        "text": "EI2 30-C",
        "style": STYLE | style,
        "begCoordinate": place,
        "endCoordinate": far,
        "hasLeaderLine": False,
    }


def corners(details: dict, scale: float = 100) -> set[tuple[float, float]]:
    return {(round(x, 3) + 0.0, round(y, 3) + 0.0) for x, y in text_box("A", details, scale).corners}


def test_a_text_sized_on_paper_grows_with_the_scale():
    assert corners(label()) == {(0, 0), (1, 0), (1, 0.4), (0, 0.4)}
    assert corners(label(), 50) == {(0, 0), (0.5, 0), (0.5, 0.2), (0, 0.2)}
    assert corners(label(fixedSize=False, boxWidth=1000, boxHeight=400)) == corners(label())


def test_a_text_hangs_from_its_anchor_and_turns_around_it():
    assert corners(label(anchor="MiddleTop")) == {(-0.5, -0.4), (0.5, -0.4), (0.5, 0), (-0.5, 0)}
    assert corners(label(angle=math.pi / 2)) == {(0, 0), (0, 1), (-0.4, 1), (-0.4, 0)}


def test_the_text_of_a_leader_line_stands_at_its_end():
    assert min(x for x, _ in corners(label() | {"hasLeaderLine": True})) == 5


@pytest.mark.parametrize("details", [label() | {"text": " "}, label(boxWidth=0), {"text": "A"}])
def test_a_text_without_a_size_has_no_box(details):
    assert text_box("A", details, 100) is None


def test_texts_overlap_by_the_share_of_the_smaller_one():
    big, small = TextBox("A", tuple(SQUARE)), TextBox("B", ((3.0, 0.0), (5.0, 0.0), (5.0, 1.0), (3.0, 1.0)))
    touching = TextBox("C", ((4.0, 2.0), (6.0, 2.0), (6.0, 3.0), (4.0, 3.0)))
    assert [(one.guid, other.guid, share) for one, other, share in overlapping([touching, small, big])] == [
        ("A", "B", 0.5)
    ]


def test_a_place_is_inside_an_outline_that_repeats_its_first_corner_too():
    assert is_inside((1, 1), SQUARE) and is_inside((1, 1), [*SQUARE, SQUARE[0]])
    assert not is_inside((5, 1), SQUARE)


@pytest.mark.parametrize(
    ("one", "other", "alike"),
    [
        ("E-01 Grundriss EG", "E-02 Schnitt durch das Stiegenhaus", True),
        ("E-01 Grundriss EG", "Grundriss EG", False),
        ("03.1 Grundrisse", "3.1 Grundrisse", False),
        ("01.1 VORENTWURF", "02.1 Entwurf", False),
    ],
)
def test_names_of_one_habit_share_a_pattern(one, other, alike):
    assert (pattern(one) == pattern(other)) is alike


def test_only_a_clear_habit_makes_another_name_stand_out():
    habit = ["E-01 Grundriss", "E-02 Schnitt", "E-03 Ansicht"]
    assert off_pattern([*habit, "Lageplan neu"]) == {3: habit}
    assert off_pattern(habit) == off_pattern(["A", "b 1", "3.1 C"]) == off_pattern([]) == {}


def test_empty_numbers_are_not_the_same_number():
    assert repeated(["A.01", "", "", "A.01", "A.02"]) == {"A.01"}
