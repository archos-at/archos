from dataclasses import dataclass, replace

import pytest

from cad_simulator.building import FIRST_DOOR
from cad_simulator.drawing import FIRE_AUTOTEXT, draw_ground_floor
from change_requests import NOWHERE, change, moving, rehearsed, setting
from drawing_requests import (
    DELETE,
    measuring,
    placing,
    renaming,
    rewriting,
    texting,
)

pytestmark = pytest.mark.e2e


@dataclass
class DrawnOffice:
    office: object
    drawn: dict[str, str]

    def __post_init__(self):
        self.archicad = self.office.archicad
        self.workspace = self.office.workspace

    def named(self, element_id: str) -> str:
        return next(one.guid for one in self.archicad.elements.values() if one.element_id == element_id)

    def layout(self, name: str) -> str:
        return next(guid for guid, one in self.archicad.layouts.items() if one.name == name)

    def preview(self, wanted: dict) -> dict:
        return self.workspace.result("rehearse", wanted)

    def apply(self, wanted: dict) -> dict:
        return self.workspace.result("apply", rehearsed(self.office, wanted))

    def refused(self, wanted: dict) -> str:
        error = self.workspace.error("rehearse", wanted)
        assert (error["code"], error["changed"]) == ("invalid", "none")
        return error["message"]

    def take_back(self, applied: dict) -> dict:
        return self.apply(change(steps=tuple(applied["inverse"])))

    def raw(self, guid: str) -> str:
        return self.archicad.elements[guid].details["rawText"]

    def hide(self, guid: str) -> None:
        self.archicad.person_hides(guid)


@pytest.fixture
def drawn(shared_office):
    archicad = shared_office.archicad
    before = archicad.elements, archicad.layouts, list(archicad.undo_steps), archicad.window
    archicad.window = "FloorPlan"
    archicad.commands_run.clear()
    yield DrawnOffice(shared_office, draw_ground_floor(archicad))
    archicad.elements, archicad.layouts, archicad.undo_steps, archicad.window = before


def test_a_preview_of_a_label_shows_both_texts_and_sends_nothing(drawn):
    label, before = drawn.drawn["typed label"], drawn.archicad.elements
    found = drawn.preview(rewriting((label, "EI2 60-C"), (drawn.drawn["lost label"], "siehe Detail 4")))
    row = {"guid": label, "type": "Label", "elementId": "T-24", "story": 0, "action": "set", "field": "labelText"}
    assert found["changes"] == [{**row, "before": "EI2 30-C", "after": "EI2 60-C"}]
    assert (found["unchanged"], found["rehearsed"]) == (1, False)
    assert drawn.archicad.elements is before
    assert "ModifyLabels" not in drawn.archicad.commands_run


def test_a_rewritten_label_is_one_undo_step_read_back_and_taken_back(drawn):
    label = drawn.drawn["typed label"]
    found = drawn.apply(rewriting((label, "EI2 60-C")))
    assert (found["verified"], found["unverified"], found["missed"]) == (1, 0, [])
    assert found["undoName"] == "ModifyLabels" == drawn.archicad.undo_steps[-1].name
    assert drawn.raw(label) == "EI2 60-C"
    assert drawn.take_back(found)["verified"] == 1
    assert drawn.raw(label) == "EI2 30-C"


def test_a_label_can_be_made_to_follow_the_model(drawn):
    label = drawn.drawn["typed label"]
    found = drawn.apply(rewriting((label, FIRE_AUTOTEXT)))
    assert (found["verified"], found["changes"][0]["after"]) == (1, "EI2 30-C")
    assert drawn.raw(label) == FIRE_AUTOTEXT
    assert drawn.take_back(found)["verified"] == 1
    assert drawn.raw(label) == "EI2 30-C"


@pytest.mark.parametrize(
    ("name", "said"),
    [
        ("label of T-21", "follows the model by itself"),
        ("label of F-21", "library part"),
        ("whole chain", "not a label"),
    ],
)
def test_a_text_that_is_not_typed_is_not_overwritten(drawn, name, said):
    assert said in drawn.refused(rewriting((drawn.drawn[name], "EI2 60-C")))


def test_a_label_that_cannot_be_edited_is_named_and_the_others_stay_written(drawn):
    locked, free = drawn.drawn["typed label"], drawn.drawn["lost label"]
    drawn.hide(locked)
    found = drawn.apply(rewriting((locked, "EI2 60-C"), (free, "siehe Detail 5")))
    assert (found["verified"], found["unverified"]) == (1, 1)
    assert [(one["guid"], "layer is hidden" in one["message"]) for one in found["missed"]] == [(locked, True)]
    assert found["changes"][1]["after"] == "siehe Detail 5"
    assert drawn.take_back(found)["verified"] == 1
    assert (drawn.raw(locked), drawn.raw(free)) == ("EI2 30-C", "siehe Detail 4")


def test_a_change_archicad_refused_whole_is_no_change(drawn):
    label = drawn.drawn["typed label"]
    drawn.hide(label)
    error = drawn.workspace.error("apply", rehearsed(drawn.office, rewriting((label, "EI2 60-C"))))
    assert (error["code"], error["changed"]) == ("archicad", "none")
    assert "layer is hidden" in error["message"]


def test_a_drawing_that_changed_since_the_preview_is_not_written(drawn):
    label = drawn.drawn["typed label"]
    wanted = rehearsed(drawn.office, rewriting((label, "EI2 60-C")))
    drawn.archicad.person_edits(label, rawText="EI2 90-C")
    error = drawn.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("drift", "none")
    assert drawn.raw(label) == "EI2 90-C"


def test_new_labels_belong_to_their_elements_and_can_be_taken_back(drawn):
    windows = [drawn.named(one) for one in ("F-25", "F-26")]
    wanted = placing(*windows, text="Fenster")
    assert [one["guid"] for one in drawn.preview(wanted)["changes"]] == windows
    before = drawn.archicad.elements
    found = drawn.apply(wanted)
    created = [drawn.archicad.elements[one["guid"]] for one in found["changes"]]
    assert [one.details["ownerElementId"]["guid"] for one in created] == windows
    assert (found["verified"], found["undoName"]) == (2, "Create Label")
    assert [one["command"] for one in found["inverse"]] == [DELETE]
    drawn.take_back(found)
    assert drawn.archicad.elements == before


def test_a_new_label_from_a_favorite_shows_the_value_of_its_element(drawn):
    found = drawn.apply(placing(FIRST_DOOR, favoriteName="Türschild"))
    assert (found["changes"][0]["field"], found["verified"]) == ("labelFavorite", 1)
    assert drawn.raw(found["changes"][0]["guid"]) == FIRE_AUTOTEXT


def test_one_new_label_that_failed_does_not_hide_the_other(drawn):
    free, locked = drawn.named("F-25"), drawn.named("F-26")
    drawn.hide(locked)
    found = drawn.apply(placing(free, locked, text="Fenster"))
    assert (found["verified"], found["unverified"]) == (1, 1)
    assert found["changes"][1]["guid"] is None
    assert len(found["inverse"][0]["params"]["elements"]) == 1


@pytest.mark.parametrize(
    ("given", "said"),
    [
        ({}, "needs a text or a favorite"),
        ({"favoriteName": "Fenster"}, "There are: Türschild"),
        ({"text": "T", "layerIndex": 99}, "no layer with the index 99"),
    ],
)
def test_a_new_label_whose_look_is_a_guess_is_refused(drawn, given, said):
    assert said in drawn.refused(placing(FIRST_DOOR, **given))


def test_a_label_with_a_look_of_its_own_is_placed_as_any_other_step(drawn):
    wanted = placing(FIRST_DOOR, text="T", leaderLine={"framed": True})
    wanted["steps"][0]["note"] = "Ein gerahmtes Etikett an der Tür."
    found = drawn.apply(wanted)
    assert (found["verified"], found["unverified"]) == (1, 0)
    assert drawn.raw(found["changes"][0]["guid"]) == "T"


def test_a_typed_dimension_measures_again_and_can_be_taken_back(drawn):
    chain = drawn.drawn["loose chain"]
    wanted = texting(chain, index=2, content="MeasuredValue")
    preview = drawn.preview(wanted)["changes"][0]
    assert (preview["field"], preview["before"], preview["after"]) == ("dimensionText", "6,05", 6.0)
    found = drawn.apply(wanted)
    assert (found["verified"], found["undoName"]) == (1, "Modify Associative Dimensions")
    drawn.take_back(found)
    assert drawn.archicad.elements[chain].details["points"][2]["customText"] == "6,05"


def test_a_new_dimension_is_predicted_and_then_measured(drawn):
    walls = [(0.0, drawn.named("W-24")), (6.0, drawn.named("W-25")), (12.0, drawn.named("W-22"))]
    wanted = measuring(*walls)
    row = drawn.preview(wanted)["changes"][0]
    assert (row["guid"], row["field"], row["after"]) == (None, "dimensionChain", [6.0, 6.0])
    before = drawn.archicad.elements
    found = drawn.apply(wanted)
    assert (found["verified"], found["changes"][0]["after"]) == (1, [6.0, 6.0])
    drawn.take_back(found)
    assert drawn.archicad.elements == before


def test_a_dimension_attached_to_an_element_follows_it(drawn):
    chain, wall = drawn.drawn["whole chain"], drawn.named("W-25")
    drawn.apply(change(steps=(moving(wall, 0.5),)))
    found = drawn.preview(texting(chain, index=1, content="CustomText", customText="ca. 6,50"))
    assert found["changes"][0]["before"] == 6.5


@pytest.mark.parametrize(
    ("points", "floor", "said"),
    [
        ([(6.0, None), (0.0, None)], 0, "in its direction"),
        ([(0.0, None), (6.0, NOWHERE)], 0, "is not in the model"),
        ([(0.0, None), (6.0, None)], 9, "no story 9"),
    ],
)
def test_a_dimension_that_cannot_measure_what_it_says_is_refused(drawn, points, floor, said):
    assert said in drawn.refused(measuring(*points, floor=floor))


def test_layout_names_leave_no_undo_step_and_can_be_taken_back(drawn):
    layout, before = drawn.layout("Ansichten neu"), drawn.archicad.layouts
    steps = len(drawn.archicad.undo_steps)
    found = drawn.apply(renaming((layout, {"newName": "E-04 Ansichten"})))
    row = found["changes"][0]
    assert (row["guid"], row["before"], row["after"]) == (layout, "Ansichten neu", "E-04 Ansichten")
    assert (found["verified"], found["undoName"], len(drawn.archicad.undo_steps)) == (1, "", steps)
    assert drawn.archicad.layouts[layout].name == "E-04 Ansichten"
    drawn.take_back(found)
    assert drawn.archicad.layouts == before


def test_a_layout_someone_else_holds_is_named_and_the_others_are_renamed(drawn):
    held, free = drawn.layout("Ansichten neu"), drawn.layout("E-03 Schnitte")
    layouts = drawn.archicad.layouts
    drawn.archicad.layouts = layouts | {held: replace(layouts[held], reserved_by_another=True)}
    found = drawn.apply(renaming((held, {"newName": "E-04 Ansichten"}), (free, {"newName": "E-03 Schnitt A-A"})))
    assert [one["guid"] for one in found["missed"]] == [held]
    assert [one["params"]["navigatorItemId"]["guid"] for one in found["inverse"]] == [free]


def test_only_a_number_given_by_hand_can_be_changed(drawn):
    assert "place in the layout book" in drawn.refused(renaming((drawn.layout("E-03 Schnitte"), {"newId": "A.09"})))
    found = drawn.apply(renaming((drawn.layout("Grundriss EG"), {"newId": "P-7"})))
    assert (found["verified"], found["changes"][0]["field"]) == (1, "layoutNumber")


@pytest.mark.parametrize("extra", ["property", "model step", "other drawing step"])
def test_a_drawing_change_together_with_another_runs_step_by_step(drawn, extra):
    label = drawn.drawn["typed label"]
    wanted = rewriting((label, "EI2 60-C"))
    if extra == "property":
        wanted["properties"] = [setting()]
    else:
        step = moving() if extra == "model step" else placing(FIRST_DOOR, text="T")["steps"][0]
        wanted["steps"].append(step)
    assert "Add `note`" in drawn.refused(wanted)
    wanted["steps"] = [{**one, "note": "Die Beschriftung der Tür."} for one in wanted["steps"]]
    found = drawn.apply(wanted)
    assert (found["unverified"], found["rehearsed"]) == (0, False)
    assert drawn.raw(label) == "EI2 60-C"


def test_an_autotext_label_takes_a_fixed_text_only_when_told_to_stop_following(drawn):
    label = drawn.drawn["label of T-21"]
    wanted = rewriting((label, "EI2 60-C"))
    wanted["steps"][0]["params"]["labelsWithDetails"][0]["stopsFollowing"] = True
    found = drawn.apply(wanted)
    assert (found["verified"], drawn.raw(label)) == (1, "EI2 60-C")
    drawn.take_back(found)
    assert drawn.raw(label) == FIRE_AUTOTEXT


def test_a_drawing_read_names_what_no_longer_follows_the_model(drawn):
    found = drawn.workspace.result("drawing", {"stories": [0]})
    by_kind = {}
    for one in found["findings"]:
        by_kind.setdefault(one["kind"], []).append(one)
    named = {guid: name for name, guid in drawn.drawn.items()}
    assert {kind: [named.get(one["guid"]) for one in ones] for kind, ones in by_kind.items()} == {
        "labelWithoutElement": ["lost label"],
        "labelTextTyped": ["typed label"],
        "dimensionPointLoose": ["loose chain"],
        "dimensionTextTyped": ["loose chain"],
        "textsOverlap": ["lost label"],
        "elementWithoutLabel": [None, None],
        "layoutNameOffPattern": [None],
    }
    assert {one["elementId"] for one in by_kind["elementWithoutLabel"]} == {"F-25", "F-26"}
    assert by_kind["dimensionTextTyped"][0]["detail"] == {"index": 2, "text": "6,05", "measured": 6.0}
    assert by_kind["layoutNameOffPattern"][0]["detail"]["layoutName"] == "Ansichten neu"
    assert (found["total"], found["looked"]["Label"]) == (8, 10)


def test_a_drawing_read_can_be_narrowed(drawn):
    wanted = {"kinds": ["elementWithoutLabel"], "limit": 1}
    found = drawn.workspace.result("drawing", wanted)
    assert (len(found["findings"]), found["total"], found["counts"]) == (1, 2, {"elementWithoutLabel": 2})
    assert drawn.workspace.result("drawing", {"layers": ["Räume"], "stories": [1]})["counts"] == {
        "layoutNameOffPattern": 1
    }
    assert "no layer Plan" in drawn.workspace.error("drawing", {"layers": ["Plan"]})["message"]


def test_a_stamp_that_stands_in_another_room_and_a_number_used_twice_are_found(drawn):
    kitchen, room = drawn.named("R-21"), drawn.named("R-22")
    drawn.archicad.person_edits(kitchen, stampPosition={"x": 8.0, "y": 2.0}, numberStr="22")
    found = {one["kind"]: one for one in drawn.workspace.result("drawing", {"stories": [0]})["findings"]}
    stamp = found["zoneStampInOtherZone"]
    assert (stamp["guid"], stamp["related"], stamp["detail"]["standsIn"]) == (kitchen, [room], ["Zimmer"])
    assert found["zoneNumberTwice"]["detail"]["number"] == "22"
