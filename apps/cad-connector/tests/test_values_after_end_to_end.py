"""Measured on Archicad 30 AUT with Tapir 3 (2026-12-23): a property dry run last in a batch shows in `oldValue` the
value after the steps before it, derived values too; a read-only item fails alone but fails a whole batch; 3,672 items
took 0.50 s. The simulator answers so (read-inside-dry-run.md)."""

import pytest

from change_requests import change, setting

pytestmark = pytest.mark.e2e
SILL, HEAD, BEARING = "WindowDoor_SillHeightFromAnchor", "Öffnungen/Sturzhöhe", "Category_StructuralFunction"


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


def test_the_rehearsal_changes_nothing_and_leaves_no_undo_step(open_office):
    window, steps = first(open_office, "Window"), list(open_office.archicad.undo_steps)
    open_office.workspace.result("rehearse", raised(open_office, window))
    assert open_office.archicad.elements[window.guid].details["sillHeight"] == 0.9
    assert open_office.archicad.undo_steps == steps
