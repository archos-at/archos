import math

import pytest

from cad_connector.attribute_names import closest_names
from cad_connector.element_details import leaves_of, line_length, same
from cad_connector.element_drafts import ElementDraft

GUID = "A1B2C3D4-0000-4000-8000-000000000009"
CORNERS = [{"x": 0.0, "y": 0.0}, {"x": 4.0, "y": 0.0}, {"x": 4.0, "y": 2.0}, {"x": 0.0, "y": 2.0}]


def detail(kind: str, **details) -> dict:
    return {"type": kind, "id": "X-1", "floorIndex": 0, "layerIndex": 1, "details": details}


def slab(**more) -> dict:
    fields = {"thickness": 0.3, "level": 0.0, "zCoordinate": 3.0, "polygonOutline": CORNERS}
    return detail("Slab", **{**fields, **more})


def wall(**more) -> dict:
    ends = {"begCoordinate": {"x": 0.0, "y": 0.0}, "endCoordinate": {"x": 4.0, "y": 0.0}}
    return detail("Wall", **{**ends, "zCoordinate": 0.0, "bottomOffset": 0.0, "flipped": False, **more})


def drafted(one: dict) -> ElementDraft:
    return ElementDraft.of(GUID, one)


def told(draft: ElementDraft) -> list[tuple]:
    return [(one.path, one.before, one.after) for one in draft.changes()]


def test_raising_a_slab_also_raises_its_level_which_is_no_surprise():
    draft = drafted(slab())
    draft.move((0.0, 0.0, 0.2))
    assert told(draft) == [("position.z", 3.0, 3.2)]
    now = leaves_of(slab(level=0.2, zCoordinate=3.2))
    assert draft.took("position.z", now)
    assert draft.surprises(now) == []


def test_a_slab_is_where_its_outline_is_whichever_corner_comes_first():
    draft = drafted(slab())
    draft.move((1.0, 0.0, 0.0))
    assert told(draft) == [("position.x", 0.0, 1.0)]
    moved = [{"x": one["x"] + 1, "y": one["y"]} for one in CORNERS]
    assert draft.took("position.x", leaves_of(slab(polygonOutline=[*moved[2:], *moved[:2]])))


def test_a_slab_that_also_got_thicker_is_a_surprise():
    draft = drafted(slab())
    draft.move((1.0, 0.0, 0.0))
    moved = [{"x": one["x"] + 1, "y": one["y"]} for one in CORNERS]
    now = leaves_of(slab(polygonOutline=moved, thickness=0.35))
    assert [(one.path, one.before, one.after) for one in draft.surprises(now)] == [("thickness", 0.3, 0.35)]


def test_a_move_that_did_not_happen_is_seen():
    draft = drafted(wall())
    draft.move((1.0, 0.0, 0.0))
    assert not draft.took("position.x", leaves_of(wall()))


def test_an_opening_has_no_place_of_its_own_so_its_shift_is_shown():
    draft = drafted(detail("Door", centerOffset=1.0, width=0.9))
    draft.move((0.5, 0.0, 0.0))
    assert told(draft) == [("moveVector.x", 0.0, 0.5)]
    now = leaves_of(detail("Door", centerOffset=1.5, width=0.9))
    assert draft.took("moveVector.x", now)
    assert draft.surprises(now) == []


def test_a_mirrored_wall_is_measured_by_its_ends():
    draft = drafted(wall())
    draft.mirror({"x": 0.0, "y": 1.0}, {"x": 5.0, "y": 1.0})
    ends = {"begCoordinate": {"x": 4.0, "y": 2.0}, "endCoordinate": {"x": 0.0, "y": 2.0}}
    assert told(draft) == [("mirrored", False, True)]
    assert draft.took("mirrored", leaves_of(wall(**ends, flipped=True)))
    assert draft.surprises(leaves_of(wall(**ends, flipped=True))) == []
    assert not draft.took("mirrored", leaves_of(wall()))


def test_a_property_that_is_also_a_detail_is_no_surprise():
    now = leaves_of(slab(thickness=0.2))
    assert drafted(slab()).surprises(now, ((0.3, 0.2),)) == []
    assert len(drafted(slab()).surprises(now, (("REI 60", "REI 90"),))) == 1


def test_a_field_archicad_does_not_show_is_neither_known_before_nor_verified():
    draft = drafted(detail("Morph"))
    draft.set({"elementId": {"guid": GUID}, "translation": {"x": 1.0, "y": 0.0}}, "modify")
    assert told(draft)[0] == ("translation.x", None, 1.0)
    assert not draft.took("translation.x", leaves_of(detail("Morph")))


def test_an_outline_is_the_same_wherever_it_begins_and_when_it_is_closed():
    turned = [*CORNERS[2:], *CORNERS[:2]]
    assert same(CORNERS, [*turned, turned[0]])
    assert same(CORNERS, CORNERS[::-1])
    assert not same(CORNERS, [CORNERS[0], CORNERS[2], CORNERS[1], CORNERS[3]])


def test_an_arc_is_as_long_as_it_runs():
    half_circle = line_length({"x": 0, "y": 0}, {"x": 2, "y": 0}, math.pi)
    assert half_circle == pytest.approx(math.pi)


def test_the_closest_names_share_words_and_numbers():
    names = ["IW 12cm HLZ", "Bodenaufbau 19cm", "AW 25 HLZ + 18 WDVS", "AW 38 HLZ + 14 WDVS-oP", "Decke"]
    assert set(closest_names("AW03", names)[:2]) == {"AW 25 HLZ + 18 WDVS", "AW 38 HLZ + 14 WDVS-oP"}
    assert closest_names("AW 38", names)[0] == "AW 38 HLZ + 14 WDVS-oP"
    assert closest_names("hlz", names)[-1] in ("Bodenaufbau 19cm", "Decke")


def test_a_full_turn_is_no_turn():
    column = {"origin": {"x": 1.0, "y": 1.0}, "axisRotationAngle": 2 * math.pi}
    draft = drafted(detail("Column", **column))
    assert draft.surprises(leaves_of(detail("Column", **column | {"axisRotationAngle": 0.0}))) == []
    turned = draft.surprises(leaves_of(detail("Column", **column | {"axisRotationAngle": 0.5})))
    assert [one.path for one in turned] == ["axisRotationAngle"]


def test_one_class_of_a_facade_is_told_and_read_back_by_itself():
    glass, panel = {"classIndex": 1, "thickness": 0.02}, {"classIndex": 2, "thickness": 0.02}
    draft = drafted(detail("CurtainWall", panelClasses=[glass, panel]))
    draft.set({"panelClasses": [{"classIndex": 1, "thickness": 0.045}]}, "modify")
    assert told(draft) == [("panelClasses.1.thickness", 0.02, 0.045)]
    now = leaves_of(detail("CurtainWall", panelClasses=[glass | {"thickness": 0.045}, panel]))
    assert draft.took("panelClasses.1.thickness", now)
    assert draft.surprises(now) == []


def test_where_an_opening_is_now_only_archicad_can_say():
    draft = drafted(detail("Opening", error="The details of an Opening are not returned here."))
    draft.move((0.25, 0.0, 0.0))
    now = leaves_of(detail("Opening", error="The details of an Opening are not returned here."))
    assert (draft.took("moveVector.x", now), draft.is_shown("moveVector.x", now)) == (False, False)


def test_every_place_of_a_turned_stair_turns_with_it():
    plane = {"origin": {"x": 0.0, "y": 0.0, "z": 0.0}, "axisX": {"x": 1.0, "y": 0.0, "z": 0.0}}
    draft = drafted(detail("Stair", baseLinePoints=CORNERS, basePlane=plane, flightWidth=1.2))
    draft.turn({"x": 1.0, "y": 0.0}, {"x": 0.0, "y": 1.0}, {"x": 5.0, "y": 0.0})
    turned = [{"x": -one["y"], "y": one["x"]} for one in CORNERS]
    plane = {"origin": {"x": 5.0, "y": -5.0, "z": 0.0}, "axisX": {"x": 0.0, "y": 1.0, "z": 0.0}}
    now = leaves_of(detail("Stair", baseLinePoints=turned, basePlane=plane, flightWidth=1.3))
    assert [one.path for one in draft.surprises(now)] == ["flightWidth"]


def test_the_text_of_a_dimension_goes_to_its_layer():
    draft = drafted(detail("Dimension", textBox={"layerId": {"guid": GUID}}))
    draft.set({"layerIndex": 5}, "modify")
    now = {**detail("Dimension", textBox={"layerId": {"guid": GUID.replace("A", "B")}}), "layerIndex": 5}
    assert draft.surprises(leaves_of(now)) == []
