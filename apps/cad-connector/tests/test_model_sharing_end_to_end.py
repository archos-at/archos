import os
import time

import pytest

from cad_connector.wire import TAKES_CLASSIFICATIONS
from cad_simulator.archicad import Archicad, Project
from cad_simulator.building import FIRST_DOOR
from cad_simulator.server import start_server
from change_requests import change, rehearsed, setting

pytestmark = pytest.mark.e2e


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
    door_class = {"system": "Kostengruppen", "edition": "2018", "code": "344", "name": "Innentüren"}
    assert (elements[FIRST_DOOR]["classifications"], slab["classifications"]) == ([door_class], [])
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


def test_the_copy_carries_classifications_only_once_the_workspace_takes_them(office):
    office.workspace.takes = None
    office.workspace.share()
    first = office.workspace.elements_of(office.workspace.wait_for_state())
    assert first.keys() == office.archicad.elements.keys()
    assert not any("classifications" in one for one in first.values())
    settled = office.workspace.wait_for(lambda request: request.instances[0].state_hash is not None)
    office.workspace.takes = [TAKES_CLASSIFICATIONS]
    office.workspace.share()
    office.workspace.wait_for(
        lambda request: request.instances[0].state_hash not in (None, settled.request.instances[0].state_hash)
    )
    classified = [one for one in office.workspace.pieces.values() if "classifications" in one]
    assert {one["guid"] for one in classified} == first.keys()


def test_a_change_taken_back_reaches_the_project_under_its_own_name(office):
    office.workspace.share()
    first = office.workspace.wait_for_state()
    trail = office.workspace.result("apply", rehearsed(office, change(setting())))["trail"]
    changed = office.workspace.wait_for_state(2)
    assert (changed["occasion"], changed["message"]) == ("change", "Türen EG")
    assert office.workspace.result("undo", {"trail": trail})["takenBack"] is True
    back = office.workspace.wait_for_state(3)
    assert (back["occasion"], back["message"]) == ("change", "↩ Türen EG")
    assert differing(first, back) == set()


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


def test_a_broken_connection_in_the_middle_loses_nothing_and_sends_nothing_twice(office):
    office.workspace.refusals = [("/states/missing", 503), ("/states/pieces", 502), ("/states", 503)]
    office.workspace.share()
    state = office.workspace.wait_for_state()
    assert state["elements"].keys() == office.archicad.elements.keys()
    assert office.workspace.refusals == []


def test_no_name_or_value_of_the_model_is_logged(office):
    office.workspace.share()
    office.workspace.wait_for_state()
    ends = time.monotonic() + 15
    while "The state of a model reached its project" not in office.connector.log():
        assert time.monotonic() < ends, office.connector.log()
        time.sleep(0.2)
    log = office.connector.log()
    assert not any(word in log for word in ("Lindengasse", "Schlafzimmer", "REI 60", FIRST_DOOR))


def test_a_layer_somebody_hides_changes_the_state_though_no_element_did(office):
    office.workspace.share()
    office.workspace.wait_for_state()
    told = office.workspace.wait_for(lambda request: request.instances[0].state_hash is not None)
    pieces = len(office.workspace.pieces)
    before = told.request.instances[0].state_hash
    office.archicad.person_hides(FIRST_DOOR)
    office.workspace.wait_for(lambda request: request.instances[0].state_hash not in (None, before), 60)
    assert len(office.workspace.pieces) == pieces


def test_an_element_on_a_hidden_layer_is_sent_and_named_as_hidden(office):
    office.archicad.person_hides(FIRST_DOOR)
    office.workspace.share()
    state = office.workspace.wait_for_state()
    assert FIRST_DOOR in state["elements"]
    assert state["frame"]["hidden"] == [FIRST_DOOR]


def test_a_second_window_says_how_old_the_file_is_that_it_opened(office, tmp_path):
    file = tmp_path / "Haus.pln"
    file.write_text("saved")
    an_hour_ago = time.time() - 3600
    os.utime(file, (an_hour_ago, an_hour_ago))
    office.archicad.person_opens(Project("Haus", str(file)))
    office.archicad.person_edits(FIRST_DOOR, width=1.1)
    office.workspace.wait_for(lambda request: [one.project_name for one in request.instances] == ["Haus"])
    office.workspace.share()
    first = office.workspace.wait_for_state()
    second_window = Archicad(project=Project("Haus", str(file)))
    server = start_server(second_window)
    try:
        second = office.workspace.wait_for_state(2)
    finally:
        server.stop()
    assert (second["projectKey"], second["occasion"], differing(first, second)) == (
        first["projectKey"],
        "opened",
        {FIRST_DOOR, office.archicad.elements[FIRST_DOOR].details["ownerElementId"]["guid"]},
    )
    assert 3600 <= second["fileAgeSeconds"] < 3700


def test_the_age_of_the_file_goes_only_to_a_workspace_that_takes_it(office, tmp_path):
    file = tmp_path / "Haus.pln"
    file.write_text("saved")
    office.archicad.person_opens(Project("Haus", str(file)))
    office.workspace.wait_for(lambda request: [one.project_name for one in request.instances] == ["Haus"])
    office.workspace.takes = [TAKES_CLASSIFICATIONS]
    office.workspace.share()
    assert "fileAgeSeconds" not in office.workspace.wait_for_state()
