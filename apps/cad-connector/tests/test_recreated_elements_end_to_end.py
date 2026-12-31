import pytest

from cad_simulator.building import FIRST_DOOR
from change_requests import change, rehearsed
from drawing_requests import placing

pytestmark = pytest.mark.e2e
RECREATE = "elements_recreate_doors"
NOTE = "Die Tür kommt in eine andere Wand."


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps, window = archicad.elements, list(archicad.undo_steps), archicad.window
    yield shared_office
    archicad.elements, archicad.undo_steps, archicad.window = elements, steps, window


def other_wall(office) -> str:
    own = office.archicad.elements[FIRST_DOOR].details["ownerElementId"]["guid"]
    return next(one.guid for one in office.archicad.elements.values() if one.kind == "Wall" and one.guid != own)


def recreating(wall: str, note: str | None = NOTE, **more) -> dict:
    item = {"elementId": {"guid": FIRST_DOOR}, "ownerWallId": {"guid": wall}, **more}
    step = {"command": RECREATE, "params": {"doors": [item]}, **({"note": note} if note else {})}
    return change(steps=(step,))


def labelled(office) -> str:
    office.archicad.window = "FloorPlan"
    wanted = placing(FIRST_DOOR, text="T-01")
    before = set(office.archicad.elements)
    office.workspace.result("apply", rehearsed(office, wanted))
    (label,) = set(office.archicad.elements) - before
    return label


def test_the_preview_shows_the_label_that_goes_with_the_door(open_office):
    label = labelled(open_office)
    before = open_office.archicad.elements
    found = open_office.workspace.result("rehearse", recreating(other_wall(open_office)))
    rows = [(one["action"], one["type"], one["guid"]) for one in found["changes"]]
    assert ("delete", "Label", label) in rows
    assert ("modify", "Door", FIRST_DOOR) in rows
    (told,) = found["unrehearsed"]
    assert (found["rehearsed"], told["note"]) == (False, NOTE)
    assert "shows only when it makes them" in told["reason"]
    assert open_office.archicad.elements is before


def test_the_door_is_made_anew_and_its_label_is_gone(open_office):
    label, wall = labelled(open_office), other_wall(open_office)
    wanted = recreating(wall)
    open_office.workspace.result("apply", rehearsed(open_office, wanted))
    elements = open_office.archicad.elements
    assert not {FIRST_DOOR, label} & elements.keys()
    assert any(one.kind == "Door" and one.details["ownerElementId"]["guid"] == wall for one in elements.values())


def test_what_archicad_would_refuse_is_refused_before_the_person_is_asked(open_office):
    error = open_office.workspace.error("rehearse", recreating(FIRST_DOOR))
    assert "The new owner is not a wall." in error["message"]


def test_without_a_sentence_for_the_person_it_is_not_prepared(open_office):
    error = open_office.workspace.error("rehearse", recreating(other_wall(open_office), note=None))
    assert "Add `note`" in error["message"]
