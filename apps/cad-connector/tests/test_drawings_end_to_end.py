from dataclasses import dataclass

import pytest

from cad_simulator.building import FIRST_DOOR
from cad_simulator.drawing import FIRE_AUTOTEXT, draw_ground_floor
from change_requests import moving, rehearsed, setting
from drawing_requests import NOTE, measuring, placing, renaming, rewriting, texting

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


def test_the_card_shows_both_texts_of_a_label_and_nothing_is_sent(drawn):
    label, before = drawn.drawn["typed label"], drawn.archicad.elements
    found = drawn.preview(rewriting((label, "EI2 60-C"), (drawn.drawn["lost label"], "siehe Detail 4")))
    row = {"guid": label, "type": "Label", "elementId": None, "story": 0, "action": "modify", "field": "text"}
    assert found["changes"] == [{**row, "before": "EI2 30-C", "after": "EI2 60-C"}]
    assert (found["unchanged"], found["rehearsed"], found["unrehearsed"][0]["note"]) == (1, False, NOTE)
    assert drawn.archicad.elements is before
    assert "ModifyLabels" not in drawn.archicad.commands_run


def test_a_rewritten_label_is_read_back_without_naming_what_follows_its_text(drawn):
    label = drawn.drawn["typed label"]
    found = drawn.apply(rewriting((label, "EI2 60-C, siehe Detail 4")))
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (1, 0, [])
    assert drawn.raw(label) == "EI2 60-C, siehe Detail 4"


def test_a_label_can_be_made_to_follow_the_model(drawn):
    label = drawn.drawn["typed label"]
    found = drawn.apply(rewriting((label, FIRE_AUTOTEXT)))
    assert (found["verified"], found["unverified"], found["alsoChanged"]) == (1, 0, [])
    assert drawn.raw(label) == FIRE_AUTOTEXT


@pytest.mark.parametrize(("text", "after"), [("EI2 60-C", "own"), (f"{FIRE_AUTOTEXT} geprüft", "calculated")])
def test_the_card_says_when_a_label_stops_to_follow_the_model(drawn, text, after):
    (row,) = drawn.preview(rewriting((drawn.drawn["label of T-21"], text)))["changes"]
    assert (row["beforeStatus"], row["afterStatus"]) == ("calculated", after)


def test_a_label_that_cannot_be_edited_is_named_and_the_others_stay_written(drawn):
    locked, free = drawn.drawn["typed label"], drawn.drawn["lost label"]
    drawn.hide(locked)
    found = drawn.apply(rewriting((locked, "EI2 60-C"), (free, "siehe Detail 5")))
    assert (found["verified"], found["unverified"]) == (1, 1)
    assert [(one["guid"], "layer is hidden" in one["message"]) for one in found["missed"]] == [(locked, True)]
    assert (drawn.raw(locked), drawn.raw(free)) == ("EI2 30-C", "siehe Detail 5")


def test_a_change_archicad_refused_whole_is_no_change(drawn):
    label = drawn.drawn["typed label"]
    drawn.hide(label)
    error = drawn.workspace.error("apply", rehearsed(drawn.office, rewriting((label, "EI2 60-C"))))
    assert (error["code"], error["changed"]) == ("archicad", "none")
    assert "layer is hidden" in error["message"]


def test_a_label_that_changed_since_the_preview_is_not_written(drawn):
    label = drawn.drawn["typed label"]
    wanted = rehearsed(drawn.office, rewriting((label, "EI2 60-C")))
    drawn.archicad.person_edits(label, rawText="EI2 90-C")
    error = drawn.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("drift", "none")
    assert drawn.raw(label) == "EI2 90-C"


def test_new_labels_belong_to_their_elements_and_bear_their_names_on_the_card(drawn):
    windows = [drawn.named(one) for one in ("F-25", "F-26")]
    wanted = placing(*windows, text="Fenster")
    rows = drawn.preview(wanted)["changes"]
    assert [(one["elementId"], one["story"], one["after"]["text"]) for one in rows] == [
        ("F-25", 0, "Fenster"),
        ("F-26", 0, "Fenster"),
    ]
    found = drawn.apply(wanted)
    created = [drawn.archicad.elements[one["guid"]] for one in found["changes"]]
    assert [one.details["ownerElementId"]["guid"] for one in created] == windows
    assert (found["verified"], found["unverified"]) == (2, 0)


def test_the_card_says_what_a_new_label_takes_from_the_tool(drawn):
    (typed,) = drawn.preview(placing(FIRST_DOOR, text="T"))["changes"]
    (favorite,) = drawn.preview(placing(FIRST_DOOR, favoriteName="Türschild"))["changes"]
    assert typed["after"]["fromToolSettings"] == ["ModelView_LayerName"]
    assert "fromToolSettings" not in (favorite["after"] or {})


def test_labels_for_two_stories_take_a_step_each_and_land_where_their_elements_are(drawn):
    below = FIRST_DOOR
    above = next(guid for guid, one in drawn.archicad.elements.items() if one.kind == "Door" and one.story == 1)
    assert "one step for each story" in drawn.refused(placing(below, above, text="Tür"))
    wanted = placing(below, text="Tür")
    wanted["steps"] += placing(above, text="Tür")["steps"]
    found = drawn.apply(wanted)
    assert (found["verified"], [one["story"] for one in found["changes"]]) == (2, [0, 1])


def test_a_typed_dimension_measures_again_and_the_card_says_so_in_words(drawn):
    chain = drawn.drawn["loose chain"]
    wanted = texting(chain, index=2, content="MeasuredValue")
    (row,) = drawn.preview(wanted)["changes"]
    assert (row["guid"], row["field"], row["before"], row["after"]) == (chain, NOTE, None, None)
    found = drawn.apply(wanted)
    assert (found["verified"], found["unverified"]) == (1, 0)
    assert drawn.archicad.elements[chain].details["points"][2]["customText"] is None


def test_a_new_dimension_hangs_on_the_walls_it_was_given(drawn):
    walls = [(0.0, drawn.named("W-24")), (6.0, drawn.named("W-25")), (12.0, drawn.named("W-22"))]
    wanted = measuring(*walls)
    (row,) = drawn.preview(wanted)["changes"]
    assert (row["guid"], row["type"], row["story"]) == (None, "Dimension", 0)
    found = drawn.apply(wanted)
    assert (found["verified"], found["unverified"]) == (1, 0)
    assert drawn.archicad.elements[found["changes"][0]["guid"]].kind == "Dimension"


def test_layouts_are_renamed_one_by_one_in_the_words_of_the_step(drawn):
    layout = drawn.layout("Ansichten neu")
    wanted = renaming((layout, {"newName": "E-04 Ansichten"}), note="Ansichten neu heißt dann E-04 Ansichten.")
    (row,) = drawn.preview(wanted)["changes"]
    assert (row["elementId"], row["field"]) == ("E-04 Ansichten", "Ansichten neu heißt dann E-04 Ansichten.")
    found = drawn.apply(wanted)
    assert (found["verified"], found["undoName"]) == (1, "")
    assert drawn.archicad.layouts[layout].name == "E-04 Ansichten"


@pytest.mark.parametrize("extra", ["property", "model step", "other drawing step"])
def test_a_drawing_change_goes_together_with_any_other(drawn, extra):
    label = drawn.drawn["typed label"]
    wanted = rewriting((label, "EI2 60-C"))
    if extra == "property":
        wanted["properties"] = [setting()]
    else:
        wanted["steps"].append(moving() if extra == "model step" else placing(FIRST_DOOR, text="T")["steps"][0])
    found = drawn.apply(wanted)
    assert (found["unverified"], found["rehearsed"]) == (0, False)
    assert drawn.raw(label) == "EI2 60-C"
