import pytest

from cad_connector.plan_shapes import faces_of, odd_ones, outline_of


def wall(length: float = 4.0, thickness: float = 0.45, outside: float = 0.185, flipped: bool = True, **more) -> dict:
    ends = {"begCoordinate.x": 0.0, "begCoordinate.y": 0.0, "endCoordinate.x": length, "endCoordinate.y": 0.0}
    sizes = {"begThickness": thickness, "endThickness": thickness, "offsetFromOutside": outside, "flipped": flipped}
    return {**ends, **sizes, "offset": 0.0, **more}


def test_a_wall_lies_on_the_side_its_flip_says_around_its_reference_line():
    assert set(outline_of("Wall", wall()).points) == {(0.0, -0.185), (4.0, -0.185), (4.0, 0.265), (0.0, 0.265)}
    assert faces_of(wall(flipped=False)) == (0.185, pytest.approx(-0.265))


def test_odd_is_what_differs_from_most_others_of_its_type():
    usual = {str(at): ("Wall", wall(id=f"AW-{at:02d}", compositeId="A")) for at in range(4)}
    others = {
        "thin": ("Wall", wall(thickness=0.2, id="AW-09", compositeId="A")),
        "bare": ("Wall", wall(id="AW-10")),
        "lift": ("Wall", wall(id="Lift-01", compositeId="A")),
        "door": ("Door", {"id": "T-01"}),
    }
    assert odd_ones(usual | others) == {"thin", "bare", "lift"}


def test_two_alike_and_two_other_ones_have_no_majority():
    kinds = {str(at): ("Wall", wall(id="W-1", compositeId="AB"[at % 2])) for at in range(4)}
    assert odd_ones(kinds) == set()
