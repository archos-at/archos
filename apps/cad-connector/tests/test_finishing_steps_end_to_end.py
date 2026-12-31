"""What saves, sends or files the model takes it as the whole change leaves it, wherever its values are named."""

import pytest

from cad_simulator import alone
from cad_simulator.archicad import CommandError, Interruption
from cad_simulator.attributes import WALL_LAYER
from cad_simulator.batch import BATCHABLE
from cad_simulator.building import FIRST_DOOR, PROPERTY, Element
from cad_simulator.commands import TAPIR
from change_requests import FIRE, RATED, change, fire_of, rehearsed, setting
from test_zone_updates_end_to_end import guids, office as with_rooms, outlines, rebuilt, rooms_beside_it

pytestmark = pytest.mark.e2e
SAVE = {"command": "project_save_project", "params": {}, "note": "Das Projekt wird gespeichert."}
FOLDER = {
    "command": "view_create_view_map_folder",
    "params": {"folderParameters": {"name": "Türen"}},
    "note": "Ordner.",
}
VALUES = "SetPropertyValuesOfElements"
COLUMN = "C0000000-0000-4000-8000-000000000001"
rooms_office = with_rooms


@pytest.fixture
def saved(monkeypatch) -> list[dict[str, Element]]:
    """The elements as each saving found them."""
    found = []

    def save(archicad, given):
        found.append(dict(archicad.elements))
        return alone.save_project(archicad, given)

    monkeypatch.setitem(TAPIR, "SaveProject", save)
    return found


def applied(office, wanted: dict) -> dict:
    return office.workspace.result("apply", rehearsed(office, wanted))


def test_values_are_written_before_the_project_is_saved(office, saved):
    answer = applied(office, change(setting(), steps=(SAVE,)))
    assert (answer["verified"], answer["unverified"], answer["answered"]) == (2, 0, 1)
    assert [one[FIRST_DOOR].values.get(PROPERTY[FIRE]) for one in saved] == [RATED]


def refuse_values(monkeypatch) -> None:
    def refused(archicad, given):
        raise CommandError("The door is reserved by a colleague.")

    monkeypatch.setitem(BATCHABLE, VALUES, refused)


def test_nothing_is_saved_where_archicad_refuses_the_values(office, saved, monkeypatch):
    wanted = rehearsed(office, change(setting(), steps=(FOLDER, SAVE)))
    refuse_values(monkeypatch)
    answer = office.workspace.result("apply", wanted)
    assert {one["note"] or one["message"] for one in answer["missed"]} >= {SAVE["note"]}
    assert (saved, fire_of(office)) == ([], None)


def test_a_value_archicad_refuses_is_told_in_the_preview_though_the_project_is_saved_after_it(office, monkeypatch):
    refuse_values(monkeypatch)
    error = office.workspace.error("rehearse", change(setting(), steps=(SAVE,)))
    assert (error["code"], error["changed"]) == ("archicad", "none")
    assert "reserved by a colleague" in error["message"]


def test_a_column_is_back_in_its_place_before_the_project_is_saved(office, saved):
    place = {"x": 2.0, "y": 3.0}
    details = {"origin": place, "coreAnchor": "MiddleRight", "contourPen": 3, "height": 2.5, "bottomOffset": 0.0}
    office.archicad.put(Element(COLUMN, "Column", "S-1", 0, WALL_LAYER, details | {"zCoordinate": 0.0}))
    items = [{"elementId": {"guid": COLUMN}, "height": 2.8}]
    higher = {"command": "elements_modify_columns", "params": {"columnsWithDetails": items}, "note": "Höher."}
    applied(office, change(steps=(higher, SAVE)))
    assert [(one[COLUMN].details["origin"], one[COLUMN].details["height"]) for one in saved] == [(place, 2.8)]


def test_the_rooms_beside_a_wall_are_brought_along_before_the_project_is_saved(rooms_office, saved):
    rooms, before = rooms_beside_it(rooms_office), outlines(rooms_office)
    answer = applied(rooms_office, {**rebuilt(rooms_office), "steps": [SAVE]})
    assert (answer["outdatedZones"], answer.get("zonesFollow")) == ([], None)
    assert guids(answer["alsoChanged"]) == rooms
    (then,) = saved
    assert {guid for guid, one in before.items() if then[guid].details["polygonOutline"] != one} == rooms
    assert rooms_office.workspace.result("undo", {"trail": answer["trail"]})["takenBack"] is True
    assert outlines(rooms_office) == before


def test_a_connection_lost_before_saving_says_the_change_may_have_come_through(office):
    wanted = rehearsed(office, change(setting(), steps=(SAVE,)))
    office.archicad.interruption = Interruption("SaveProject", "quit", after_running=False)
    error = office.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("unavailable", "unknown")


def test_an_archicad_that_closes_while_the_rooms_follow_says_so_too(rooms_office):
    wanted = rehearsed(rooms_office, {**rebuilt(rooms_office), "steps": [SAVE]})
    rooms_office.archicad.interruption = Interruption("UpdateZones", "quit", after_running=False)
    error = rooms_office.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("unavailable", "unknown")
