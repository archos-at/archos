import math

import pytest

from cad_connector.composite_builds import CompositeBuild, Layer
from cad_connector.plan_shapes import SHAPE_POINTS, Outline, Track, faces_of, lies_on, odd_ones, outline_of
from cad_connector.story_elements import StoryElements
from cad_connector.wall_sections import section_after, section_of


def wall(length: float = 4.0, thickness: float = 0.45, outside: float = 0.185, flipped: bool = True, **more) -> dict:
    ends = {"begCoordinate.x": 0.0, "begCoordinate.y": 0.0, "endCoordinate.x": length, "endCoordinate.y": 0.0}
    sizes = {"begThickness": thickness, "endThickness": thickness, "offsetFromOutside": outside, "flipped": flipped}
    return {**ends, **sizes, "offset": 0.0, **more}


def test_a_wall_lies_on_the_side_its_flip_says_around_its_reference_line():
    assert set(outline_of("Wall", wall()).points) == {(0.0, -0.185), (4.0, -0.185), (4.0, 0.265), (0.0, 0.265)}
    assert faces_of(wall(flipped=False)) == (0.185, pytest.approx(-0.265))


def test_a_wall_of_unknown_thickness_is_its_reference_line():
    known = {name: value for name, value in wall().items() if name != "offsetFromOutside"}
    line = outline_of("Wall", known)
    assert (line.points, line.closed) == (((0.0, 0.0), (4.0, 0.0)), False)


def test_a_door_is_the_piece_of_its_wall_it_stands_in():
    door = outline_of("Door", {"centerOffset": 2.0, "width": 1.0}, wall())
    assert (min(x for x, _ in door.points), max(x for x, _ in door.points)) == (1.5, 2.5)
    assert outline_of("Door", {"centerOffset": 2.0, "width": 1.0}) is None


def test_a_bent_line_keeps_its_radius_and_bulges_to_its_right():
    half = Track((0.0, 0.0), (2.0, 0.0), math.pi)
    assert half.length == pytest.approx(math.pi)
    assert half.at(0.5) == pytest.approx((1.0, -1.0))
    assert half.at(0.5, 0.25) == pytest.approx((1.0, -0.75))
    assert Track((0.0, 0.0), (2.0, 0.0), -math.pi).at(0.5) == pytest.approx((1.0, 1.0))


def test_a_long_outline_is_thinned_and_a_closed_one_does_not_repeat_its_corner():
    circle = [{"x": 9 * math.cos(at / 200), "y": 9 * math.sin(at / 200)} for at in range(1200)]
    assert len(outline_of("Slab", {"polygonOutline": circle}).points) <= SHAPE_POINTS
    corners = [{"x": x, "y": y} for x, y in ((0, 0), (1, 0), (1, 1), (0, 0))]
    assert len(outline_of("Zone", {"polygonOutline": corners}).points) == 3


def test_an_element_whose_details_say_nothing_of_its_place_is_not_drawn():
    assert outline_of("Object", {"width": 1.0}) is None


@pytest.mark.parametrize(
    "line",
    [
        {"startCoordinate.x": 19, "startCoordinate.y": 18.8, "endCoordinate.x": 11, "endCoordinate.y": 18.8},
        {"mainCoordinates": [{"x": 19, "y": 18.8}, {"x": 11, "y": 18.8}]},
    ],
)
def test_a_new_section_is_drawn_as_its_line(line):
    assert outline_of("Section", line) == Outline(((19, 18.8), (11, 18.8)), closed=False)


def test_odd_is_what_differs_from_most_others_of_its_type():
    usual = {str(at): ("Wall", wall(id=f"AW-{at:02d}", compositeId="A")) for at in range(4)}
    others = {
        "thin": ("Wall", wall(thickness=0.2, id="AW-09", compositeId="A")),
        "bare": ("Wall", wall(id="AW-10")),
        "lift": ("Wall", wall(id="Lift-01", compositeId="A")),
        "door": ("Door", {"id": "T-01"}),
    }
    assert odd_ones(usual | others) == {"thin", "bare", "lift"}


def test_odd_is_a_wall_without_a_composite_among_walls_of_several():
    several = {str(at): ("Wall", wall(id=f"AW-{at}", compositeId="ABCD"[at])) for at in range(4)}
    assert odd_ones(several | {"bare": ("Wall", wall(id="AW-9"))}) == {"bare"}


def test_two_alike_and_two_other_ones_have_no_majority():
    kinds = {str(at): ("Wall", wall(id="W-1", compositeId="AB"[at % 2])) for at in range(4)}
    assert odd_ones(kinds) == set()


def test_a_zone_borders_the_face_it_runs_along_and_no_other():
    room = outline_of(
        "Zone", {"polygonOutline": [{"x": x, "y": y} for x, y in ((0, 0.265), (4, 0.265), (4, 3), (0, 3))]}
    )
    outer, inner = faces_of(wall())
    assert lies_on(room, wall(), inner)
    assert not lies_on(room, wall(), outer)


def build(name: str, *layers: tuple[float, bool]) -> CompositeBuild:
    return CompositeBuild(name, sum(one for one, _ in layers), tuple(Layer("", one, core) for one, core in layers))


BUILDS = {"OLD": build("OLD", (0.185, False), (0.265, True)), "NEW": build("NEW", (0.14, False), (0.38, True))}


def test_the_faces_after_a_new_composite_follow_from_its_layers():
    before = wall(referenceLineLocation="CoreOutside", structureType="Composite", compositeId="OLD")
    after = section_after(before, {**before, "compositeId": "NEW"}, BUILDS)
    assert section_of(before) == {"thickness": 0.45, "outerFace": 0.185, "innerFace": 0.265}
    assert after == {"thickness": 0.52, "outerFace": 0.14, "innerFace": 0.38}


@pytest.mark.parametrize(
    "unclear", [{"offset": 0.1}, {"offsetFromOutside": 0.2}, {"referenceLineLocation": "Elsewhere"}]
)
def test_faces_that_do_not_follow_the_rule_today_are_not_foretold(unclear):
    before = wall(referenceLineLocation="CoreOutside", structureType="Composite", compositeId="OLD") | unclear
    assert section_after(before, {**before, "compositeId": "NEW"}, BUILDS) == {"thickness": 0.52}


def test_an_unread_composite_foretells_nothing():
    before = wall(referenceLineLocation="Outside", structureType="Basic", offsetFromOutside=0.0)
    assert section_after(before, {**before, "structureType": "Composite", "compositeId": "NEW"}, {}) == {}


def test_a_profile_wall_is_drawn_as_its_line_because_its_thickness_does_not_say_where_its_body_lies():
    railing = wall(structureType="Profile", profileId="A", referenceLineLocation="Outside", outside=0.0)
    assert not outline_of("Wall", railing).closed
    assert section_of(railing) == {"thickness": 0.45}
    assert section_after(railing, {**railing, "profileId": "B"}, {}) == {}
    plain = {**railing, "structureType": "Basic", "profileId": None}
    assert section_after(plain, railing, {}) == {}
    assert section_after(railing, plain, {}) == {"thickness": 0.45}


def test_the_surroundings_kept_of_a_story_still_know_a_profile_wall():
    around = StoryElements(rows=())
    around.keep({"W": {"type": "Wall", "details": {"structureType": "Profile", "flipped": True, "contourPen": 6}}})
    assert around.details["W"]["details"] == {"structureType": "Profile", "flipped": True}
