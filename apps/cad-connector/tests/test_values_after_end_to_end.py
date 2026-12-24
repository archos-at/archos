"""Measured on Archicad 30 AUT with Tapir 3 (2026-12-23): a property dry run last in a batch shows in `oldValue` the
value after the steps before it, derived values too; a read-only item fails alone but fails a whole batch; 3,672 items
took 0.50 s. The simulator answers so (read-inside-dry-run.md)."""

import pytest

from cad_simulator import batch, writing
from cad_simulator.archicad import CommandError
from change_requests import FIRE, change, setting

pytestmark = pytest.mark.e2e
SILL, HEAD, BEARING = "WindowDoor_SillHeightFromAnchor", "Öffnungen/Sturzhöhe", "Category_StructuralFunction"
ELEVATIONS = {"General_ElevationToProjectZero", "Positioning_ElevationToProjectZero"}


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps = archicad.elements, list(archicad.undo_steps)
    yield shared_office
    archicad.elements, archicad.undo_steps = elements, steps


def first(office, kind: str, story: int = 0):
    return next(one for one in office.archicad.elements.values() if (one.kind, one.story) == (kind, story))


def applied(office, wanted: dict) -> tuple[dict, dict]:
    preview = office.workspace.result("rehearse", wanted)
    return preview, office.workspace.result("apply", {**wanted, "basis": preview["basis"]})


def rows(result: dict) -> list[tuple]:
    return [(one["field"], one["before"], one["after"], one.get("follows")) for one in result["changes"]]


def raised(office, *windows, sill: float = 1.2) -> dict:
    return change(*(setting(sill, SILL, one.guid) for one in windows))


def test_a_raised_sill_shows_the_head_height_archicad_computed(open_office):
    window = first(open_office, "Window")
    preview, found = applied(open_office, raised(open_office, window))
    assert rows(preview) == [(SILL, 0.9, 1.2, None), (HEAD, 2.3, 2.6, True)]
    assert [one["unit"] for one in preview["changes"]] == ["m", "m"]
    assert {one["part"] for one in preview["changes"]} == {"Fenster 29"}
    assert preview["elements"] == 1
    assert preview["fields"][HEAD] == {"name": HEAD, "measure": "length"}
    assert "valuesRead" not in preview
    assert found["unverified"] == 0
    assert open_office.archicad.elements[window.guid].details["sillHeight"] == 1.2


def test_a_value_archicad_shows_twice_under_one_name_is_one_row(open_office):
    preview = open_office.workspace.result("rehearse", raised(open_office, first(open_office, "Window", 1)))
    shown = [(one["before"], one["after"]) for one in preview["changes"] if one["field"] in ELEVATIONS]
    assert shown == [(3.9, 4.2)]


def test_a_sill_height_says_what_it_is_measured_from(open_office):
    preview = open_office.workspace.result("rehearse", raised(open_office, first(open_office, "Window", 1)))
    measured = {one["field"]: one.get("measuredFrom") for one in preview["changes"]}
    assert measured.pop(SILL) == {"point": "wallBase"}
    assert measured.pop(HEAD) is None
    assert list(measured.values()) == [{"point": "projectZero"}]


def test_the_rehearsal_changes_nothing_and_leaves_no_undo_step(open_office):
    window, steps = first(open_office, "Window"), list(open_office.archicad.undo_steps)
    open_office.workspace.result("rehearse", raised(open_office, window))
    assert open_office.archicad.elements[window.guid].details["sillHeight"] == 0.9
    assert open_office.archicad.undo_steps == steps


def test_a_computed_value_is_counted_once_however_many_windows(open_office):
    windows = [one for one in open_office.archicad.elements.values() if (one.kind, one.story) == ("Window", 0)][:3]
    preview = open_office.workspace.result("rehearse", raised(open_office, *windows))
    assert preview["elements"] == 3
    assert [one for one in rows(preview) if one[3]] == [(HEAD, 2.3, 2.6, True)] * 3


def test_what_an_element_is_comes_from_archicad(open_office):
    wall = first(open_office, "Wall")
    preview = open_office.workspace.result("rehearse", change(setting("EI 90", FIRE, wall.guid)))
    assert preview["identities"][wall.guid] == {
        BEARING: "Nicht definiert",
        "Category_Position": "Außen",
        "Category_RenovationStatus": "Neubau",
    }
    assert preview["fields"][BEARING] == {"name": "Tragfunktion", "measure": None}


def test_a_value_archicad_refuses_only_after_the_steps_costs_only_itself(open_office, monkeypatch):
    def refused_after_the_steps(archicad, given):
        answered = writing.set_property_values(archicad, given)
        if not given.get("dryRun"):
            return answered
        named = [writing.property_for(one["propertyId"]["guid"]).name for one in given["elementPropertyValues"]]
        failed = {"success": False, "error": {"code": 1, "message": "Property value is read-only for element"}}
        results = answered["executionResults"]
        return answered | {
            "executionResults": [
                failed if "Projekt-Nullpunkt" in one else result for one, result in zip(named, results, strict=True)
            ]
        }

    monkeypatch.setitem(batch.BATCHABLE, "SetPropertyValuesOfElements", refused_after_the_steps)
    preview = open_office.workspace.result("rehearse", raised(open_office, first(open_office, "Window", 1)))
    assert (HEAD, 2.3, 2.6, True) in rows(preview)
    assert not [one for one in preview["changes"] if one["field"] in ELEVATIONS]
    assert "valuesRead" not in preview


def test_a_read_back_archicad_refuses_in_the_rehearsal_leaves_the_card_as_asked(open_office, monkeypatch):
    def refused(archicad, given):
        if given.get("dryRun"):
            raise CommandError("Not inside a batch.")
        return writing.set_property_values(archicad, given)

    monkeypatch.setitem(batch.BATCHABLE, "SetPropertyValuesOfElements", refused)
    window = first(open_office, "Window")
    preview, found = applied(open_office, raised(open_office, window))
    assert rows(preview) == [(SILL, 0.9, 1.2, None)]
    assert preview["valuesRead"] == {"elements": 0, "of": 1}
    assert (preview["changes"][0]["part"], preview["identities"][window.guid]["Category_Position"]) == (
        "Fenster 29",
        "Nicht definiert",
    )
    assert found["unverified"] == 0
