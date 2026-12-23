import time
from dataclasses import replace

import pytest

from cad_simulator.archicad import CommandError
from cad_simulator.building import FIRST_DOOR
from cad_simulator.commands import TAPIR
from change_requests import change
from fake_workspace import FakeWorkspace

pytestmark = pytest.mark.e2e
FURTHER_LOOKS = 8


def revision_other_than(workspace: FakeWorkspace, *known: str | None) -> str:
    found = workspace.wait_for(lambda request: request.instances[0].model_revision not in (None, *known))
    return found.request.instances[0].model_revision


def panels(office, count: int) -> list[str]:
    """As many panels of a facade, of which the wall gave up the last: Archicad crashes when its details are read."""
    door = office.archicad.elements[FIRST_DOOR]
    made = [f"C0000000-0000-4000-8000-{at:012X}" for at in range(count)]
    for guid in made:
        office.archicad.put(replace(door, guid=guid, kind="CurtainWallPanel", former=guid == made[-1]))
    return made


def test_a_panel_the_facade_gave_up_is_watched_without_asking_for_its_details(office):
    made = panels(office, 3)
    office.archicad.restless = {FIRST_DOOR, *made}
    first = revision_other_than(office.workspace)
    office.archicad.person_edits(made[0], width=1.4)
    revision_other_than(office.workspace, first)
    assert office.archicad.running


@pytest.mark.parametrize("asked", [{}, {"fields": ["id", "details"]}])
def test_the_details_of_a_panel_the_facade_gave_up_are_missing_in_their_place(office, asked):
    made = [FIRST_DOOR, *panels(office, 230)]
    params = {"elements": [{"elementId": {"guid": one}} for one in made], **asked}
    found = office.workspace.result("call", {"name": "elements_get_details_of_elements", "params": params})
    details = found["answer"]["detailsOfElements"]
    assert ["details" in one for one in details] == [True] * 230 + [False]
    assert "error" in details[-1]
    assert office.archicad.running


def test_an_element_archicad_always_calls_changed_is_a_change_only_when_it_is_one(office):
    door, other = FIRST_DOOR, next(guid for guid, one in office.archicad.elements.items() if one.kind == "Slab")
    office.archicad.restless = {door}
    first = revision_other_than(office.workspace)
    time.sleep(FURTHER_LOOKS)
    office.archicad.person_selects(other)
    seen = office.workspace.wait_for(lambda request: request.instances[0].selection.count == 1)
    assert seen.request.instances[0].model_revision == first

    office.archicad.person_edits(door, width=1.4)
    second = revision_other_than(office.workspace, first)
    office.archicad.person_edits(other, thickness=0.31)
    assert revision_other_than(office.workspace, first, second)


def test_a_change_does_not_name_elements_archicad_always_calls_changed(office):
    slab = next(guid for guid, one in office.archicad.elements.items() if one.kind == "Slab")
    office.archicad.restless = {slab}
    revision_other_than(office.workspace)
    folder = {"command": "view_create_view_map_folder", "params": {"folderParameters": {"name": "Brandschutz"}}}
    wanted = change(steps=({**folder, "note": "Legt den Ordner Brandschutz an."},))
    found = office.workspace.result("rehearse", wanted)
    assert office.workspace.result("apply", {**wanted, "basis": found["basis"]})["alsoChanged"] == []


def test_a_refused_step_changed_nothing_though_archicad_always_calls_an_element_changed(office, monkeypatch):
    def refused(archicad, given):
        raise CommandError("The door is reserved by a colleague.")

    office.archicad.restless = {next(guid for guid, one in office.archicad.elements.items() if one.kind == "Slab")}
    revision_other_than(office.workspace)
    monkeypatch.setitem(TAPIR, "ModifyDoors", refused)
    door = {"elementId": {"guid": FIRST_DOOR}, "width": 1.0}
    step = {"command": "elements_modify_doors", "params": {"doorsWithDetails": [door]}, "note": "Verbreitert die Tür."}
    wanted = change(steps=(step,))
    basis = office.workspace.result("rehearse", wanted)["basis"]
    error = office.workspace.error("apply", {**wanted, "basis": basis})
    assert (error["code"], error["changed"]) == ("archicad", "none")
