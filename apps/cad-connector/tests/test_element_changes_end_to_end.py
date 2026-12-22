import time

import pytest

from cad_simulator.building import FIRST_DOOR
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
