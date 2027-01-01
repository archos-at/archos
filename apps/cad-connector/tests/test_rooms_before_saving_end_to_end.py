import pytest

import test_finishing_steps_end_to_end as finishing
import test_zone_updates_end_to_end as zone_updates
from cad_simulator.archicad import CommandError, Interruption
from cad_simulator.commands import TAPIR
from change_requests import rehearsed
from test_finishing_steps_end_to_end import SAVE, applied
from test_zone_updates_end_to_end import guids, outlines, rebuilt, rooms_beside_it

pytestmark = pytest.mark.e2e
rooms_office, saving = zone_updates.office, finishing.saved


def test_the_rooms_beside_a_wall_are_brought_along_before_the_project_is_saved(rooms_office, saving):
    rooms, before = rooms_beside_it(rooms_office), outlines(rooms_office)
    answer = applied(rooms_office, {**rebuilt(rooms_office), "steps": [SAVE]})
    assert (answer["outdatedZones"], answer.get("zonesFollow")) == ([], None)
    assert guids(answer["alsoChanged"]) == rooms
    (then,) = saving
    assert {guid for guid, one in before.items() if then[guid].details["polygonOutline"] != one} == rooms
    assert rooms_office.workspace.result("undo", {"trail": answer["trail"]})["takenBack"] is True
    assert outlines(rooms_office) == before


def test_rooms_updated_without_an_answer_do_not_cost_the_way_back(rooms_office, saving, monkeypatch):
    archicad, before, read, failed = rooms_office.archicad, outlines(rooms_office), TAPIR["GetDetailsOfElements"], []

    def unread_once(archicad, given):
        if archicad.zone_updates and not failed:
            failed.append(given)
            raise CommandError("The rooms could not be read.")
        return read(archicad, given)

    wanted = rehearsed(rooms_office, {**rebuilt(rooms_office), "steps": [SAVE]})
    monkeypatch.setitem(TAPIR, "GetDetailsOfElements", unread_once)
    answer = rooms_office.workspace.result("apply", wanted)
    assert (len(failed), len(saving), len(archicad.zone_updates), answer["takeBack"]) == (1, 1, 1, "partly")
    assert rooms_office.workspace.result("undo", {"trail": answer["trail"]})["takenBack"] is True
    assert outlines(rooms_office) == before


def test_an_archicad_that_closes_while_the_rooms_follow_says_so_too(rooms_office):
    wanted = rehearsed(rooms_office, {**rebuilt(rooms_office), "steps": [SAVE]})
    rooms_office.archicad.interruption = Interruption("UpdateZones", "quit", after_running=False)
    error = rooms_office.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("unavailable", "unknown")
