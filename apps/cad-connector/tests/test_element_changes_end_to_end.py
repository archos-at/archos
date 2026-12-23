import time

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
