import time

import pytest

from cad_simulator.archicad import Project
from cad_simulator.building import FIRST_DOOR, apartment_building
from cad_simulator.ifc_export import FIRE_RATING

pytestmark = pytest.mark.e2e
LARGE_MODEL_SECONDS = 120


def of_kind(elements: dict, kind: str) -> dict:
    return {guid: one for guid, one in elements.items() if one["type"] == kind}


def differing(before: dict, after: dict) -> set[str]:
    both = before["elements"].keys() | after["elements"].keys()
    return {guid for guid in both if before["elements"].get(guid) != after["elements"].get(guid)}


def test_a_linked_model_reaches_its_project_by_itself_and_then_only_what_changed(office, tmp_path):
    file = tmp_path / "Haus.pln"
    file.write_text("saved")
    office.archicad.person_opens(Project("Haus", str(file)))
    office.workspace.wait_for(lambda request: [one.project_name for one in request.instances] == ["Haus"])
    office.workspace.share()
    first = office.workspace.wait_for_state()
    elements = office.workspace.elements_of(first)
    assert first["occasion"] == "opened"
    assert elements.keys() == office.archicad.elements.keys()
    assert [one["name"] for one in first["frame"]["storeys"]][1] == "Erdgeschoss"
    assert first["frame"]["surfaces"].keys() == {one for piece in elements.values() for one in piece["surfaces"]}
    slab = next(iter(of_kind(elements, "Slab").values()))
    assert {
        key: value
        for one in slab["properties"]
        if one["set"] == "Brandschutz"
        for key, value in one.items()
        if key != "enumerated"
    } == {"set": "Brandschutz", "name": "Feuerwiderstand", "valueType": "IfcLabel", "value": "REI 60"}
    settled = office.workspace.wait_for(lambda request: request.instances[0].state_hash is not None)
    pieces = len(office.workspace.pieces)

    office.archicad.person_edits(FIRST_DOOR, width=1.1)
    office.workspace.wait_for(
        lambda request: request.instances[0].state_hash not in (None, settled.request.instances[0].state_hash)
    )
    assert len(office.workspace.states) == 1
    file.write_text("saved again, with the wider door")
    second = office.workspace.wait_for_state(2)
    wall = office.archicad.elements[FIRST_DOOR].details["ownerElementId"]["guid"]
    assert second["occasion"] == "saved"
    assert differing(first, second) == {FIRST_DOOR, wall}
    assert len(office.workspace.pieces) == pieces + 2


def test_what_is_on_a_hidden_layer_is_named_as_hidden(office):
    office.archicad.person_hides(FIRST_DOOR)
    office.workspace.share()
    first = office.workspace.wait_for_state()
    assert first["frame"]["hidden"] == [FIRST_DOOR]
    assert FIRST_DOOR in first["elements"]
    other = next(guid for guid, one in office.archicad.elements.items() if one.kind == "Slab")
    assert other not in first["frame"]["hidden"]


def test_a_change_applied_here_is_a_state_with_its_title(office):
    office.workspace.share()
    first = office.workspace.wait_for_state()
    change = {
        "title": "Brandschutz der Tür",
        "properties": [{"guid": FIRST_DOOR, "property": "Brandschutz/Feuerwiderstand", "value": "EI2 30-C"}],
    }
    basis = office.workspace.result("rehearse", change)["basis"]
    office.workspace.result("apply", {**change, "basis": basis})
    second = office.workspace.wait_for_state(2)
    assert (second["occasion"], second["message"]) == ("change", "Brandschutz der Tür")
    assert differing(first, second) == {FIRST_DOOR}
    assert office.archicad.elements[FIRST_DOOR].values[FIRE_RATING] == "EI2 30-C"


def test_nothing_is_read_or_sent_for_a_model_nobody_linked_or_somebody_paused(office):
    office.workspace.share(on=False)
    office.workspace.wait_for(lambda request: request.instances[0].model_revision is not None)
    time.sleep(3)
    assert "Get3DGeometryOfElements" not in office.archicad.commands_run
    assert office.workspace.pieces == {}
    office.workspace.share()
    office.workspace.wait_for_state()
    office.workspace.share(on=False)
    time.sleep(2)
    office.archicad.commands_run.clear()
    office.archicad.person_edits(FIRST_DOOR, width=1.2)
    time.sleep(5)
    assert "Get3DGeometryOfElements" not in office.archicad.commands_run


def test_reading_stops_while_the_person_draws_and_goes_on_afterwards(office):
    office.archicad.person_draws()
    office.workspace.share()
    time.sleep(4)
    assert office.workspace.pieces == {}
    office.archicad.person_finishes_drawing()
    assert office.workspace.wait_for_state()["elements"].keys() == office.archicad.elements.keys()


def test_a_broken_connection_in_the_middle_loses_nothing_and_sends_nothing_twice(office):
    office.workspace.refusals = [("/states/missing", 503), ("/states/pieces", 502), ("/states", 503)]
    office.workspace.share()
    state = office.workspace.wait_for_state()
    assert state["elements"].keys() == office.archicad.elements.keys()
    assert office.workspace.refusals == []


def test_the_last_state_is_told_when_the_program_closes(office):
    office.workspace.share()
    office.workspace.wait_for_state()
    before = office.workspace.wait_for(lambda request: request.instances[0].state_hash is not None)
    office.archicad.person_edits(FIRST_DOOR, width=1.3)
    office.workspace.wait_for(
        lambda request: request.instances[0].state_hash not in (None, before.request.instances[0].state_hash)
    )
    office.connector.stop()
    assert office.workspace.wait_for_state(2)["occasion"] == "closing"


def test_no_name_or_value_of_the_model_is_logged(office):
    office.workspace.share()
    office.workspace.wait_for_state()
    ends = time.monotonic() + 15
    while "The state of a model reached its project" not in office.connector.log():
        assert time.monotonic() < ends, office.connector.log()
        time.sleep(0.2)
    log = office.connector.log()
    assert not any(word in log for word in ("Lindengasse", "Schlafzimmer", "REI 60", FIRST_DOOR))


def test_a_large_model_arrives_in_slices_and_nobody_waits_for_them(office):
    with office.archicad.main_thread:
        office.archicad.elements = apartment_building(700)
    office.workspace.share()
    office.workspace.wait_for(lambda request: office.workspace.pieces)
    waits, ends = [], time.monotonic() + LARGE_MODEL_SECONDS
    while not office.workspace.states:
        started = time.monotonic()
        assert started < ends, f"{len(office.workspace.pieces)} of {len(office.archicad.elements)} elements arrived"
        office.workspace.result("elements", {"types": ["Door"], "limit": 5})
        waits.append(time.monotonic() - started)
        time.sleep(2)
    assert max(waits) < 3
    assert len(waits) > 2
    assert office.workspace.states[0]["elements"].keys() == office.archicad.elements.keys()
