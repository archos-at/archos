from dataclasses import dataclass

import pytest

from cad_simulator.drawing import draw_ground_floor
from change_requests import rehearsed, setting
from drawing_requests import NOTE, rewriting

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


@pytest.mark.parametrize("walls", [2, 1])
def test_a_story_with_nothing_to_draw_is_named_beside_the_one_that_is_drawn(drawn, walls):
    upstairs = [one for one in drawn.archicad.elements.values() if (one.kind, one.story) == ("Wall", 1)][:walls]
    labels = rewriting((drawn.drawn["typed label"], "EI2 60-C"), (drawn.drawn["lost label"], "siehe Detail 5"))
    wanted = labels | {"properties": [setting("EI 90", guid=one.guid) for one in upstairs]}
    found = drawn.preview(wanted)
    assert [one["guid"] for one in found["plan"]["shapes"] if one["role"] == "changed"] == [
        one.guid for one in upstairs
    ]
    assert found["furtherPlans"] == [{"story": 0, "storyName": "Erdgeschoss", "shapes": []}]
