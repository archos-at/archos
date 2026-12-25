import hashlib

import pytest

from cad_connector.wire import RESULT_BYTES
from cad_simulator.building import FIRST_DOOR, PROPERTY

pytestmark = pytest.mark.e2e
FIRE, ANGLE, WIDTH = "Brandschutz/Feuerwiderstand", "Türen/Öffnungswinkel", "General_Width"
NARROW = {"property": WIDTH, "operator": "lt", "value": 0.85}
NOWHERE = "FFFFFFFF-0000-4000-8000-000000000001"


def doors(office) -> list:
    return [one for one in office.archicad.elements.values() if one.kind == "Door"]


def guids(result: dict) -> set[str]:
    return {one["guid"] for one in result["rows"]}


def test_an_overview_shows_the_open_project(shared_office):
    shared_office.archicad.person_selects(FIRST_DOOR)
    found = shared_office.workspace.result("overview")
    assert found["projectName"] == "Wohnhaus Lindengasse"
    assert found["stories"][1] == {"index": 0, "name": "Erdgeschoss", "elevation": 0.0}
    assert found["elementCounts"]["Door"] == len(doors(shared_office))
    selected = {"guid": FIRST_DOOR, "type": "Door", "elementId": "T-21", "story": 0, "values": {}}
    assert found["selection"] == {"count": 1, "rows": [selected]}


def test_a_filtered_read_answers_the_columns_asked_for(shared_office):
    asked = {"types": ["Door"], "stories": [0], "where": [NARROW], "columns": [WIDTH, FIRE, ANGLE], "limit": 200}
    found = shared_office.workspace.result("elements", asked)
    expected = {one.guid for one in doors(shared_office) if one.story == 0 and one.details["width"] < 0.85}
    assert guids(found) == expected != set()
    assert found["total"] == len(expected)
    assert found["unknownColumns"] == []
    assert found["columns"] == [
        {"key": WIDTH, "type": "length", "unit": "m", "editable": False, "calculated": False},
        {"key": FIRE, "type": "string", "unit": None, "editable": True, "calculated": False},
        {"key": ANGLE, "type": "angle", "unit": "deg", "editable": True, "calculated": False},
    ]
    row = next(one for one in found["rows"] if one["guid"] == FIRST_DOOR)
    assert row["values"] == {WIDTH: 0.8, FIRE: None, ANGLE: 90.0}


def test_pages_cover_everything_once(shared_office):
    everything = shared_office.workspace.result("elements", {"limit": 500})
    pages = [shared_office.workspace.result("elements", {"limit": 30, "offset": at}) for at in range(0, 90, 30)]
    assert [one["guid"] for page in pages for one in page["rows"]] == [one["guid"] for one in everything["rows"]]
    assert {page["total"] for page in pages} == {len(shared_office.archicad.elements)}


def test_showing_highlights_selects_and_clears(shared_office):
    archicad, ask = shared_office.archicad, shared_office.workspace.result
    archicad.window = "3DModel"
    second = doors(shared_office)[1]
    groups = [{"color": "#d92d20", "guids": [FIRST_DOOR, NOWHERE]}, {"ifcGlobalIds": [second.ifc_global_id]}]
    steps_before = list(archicad.undo_steps)
    shown = ask("show", {"groups": groups})
    plan = shown.pop("plan")
    marked = {one["guid"] for one in plan["shapes"] if one["role"] == "changed"}
    assert shown == {"shown": 2, "found": 2, "notFound": [NOWHERE], "window": "3d"}
    assert marked == {one for one in (FIRST_DOOR, second.guid) if archicad.elements[one].story == plan["story"]}
    assert archicad.highlight.colors[FIRST_DOOR][:3] == (217, 45, 32)
    assert ask("show", {"mode": "select", "groups": groups, "zoom": False})["shown"] == 2
    assert set(archicad.selection) == {FIRST_DOOR, second.guid}
    assert ask("show", {"mode": "clear"}) == {"shown": 0, "notFound": []}
    assert archicad.highlight.colors == {}
    assert archicad.undo_steps == steps_before


def test_publishing_sends_the_ifc_and_keeps_no_file(shared_office):
    call = shared_office.workspace.place("publish", {"fileName": "Wohnhaus Lindengasse.ifc", "translator": None})
    assert call.done.wait(60)
    assert call.file.startswith(b"ISO-10303-21;")
    assert call.file_type == "application/x-step"
    result = call.outcome["result"]
    assert (result["bytes"], result["sha256"]) == (len(call.file), hashlib.sha256(call.file).hexdigest())
    assert list(shared_office.connector.folder.rglob("*.ifc")) == []


def test_publishing_files_the_entire_model_whatever_the_person_has_selected(shared_office):
    asked = {"fileName": "Wohnhaus Lindengasse.ifc", "translator": None}
    whole = shared_office.workspace.place("publish", asked)
    assert whole.done.wait(60)
    shared_office.archicad.person_selects(FIRST_DOOR)
    try:
        call = shared_office.workspace.place("publish", asked)
        assert call.done.wait(60)
        assert call.file.count(b"=IFCDOOR(") == whole.file.count(b"=IFCDOOR(") > 1
        there = len(doors(shared_office))
        assert {"type": "Door", "inModel": there, "inFile": there} in call.outcome["result"]["coverage"]
    finally:
        shared_office.archicad.person_selects()


def test_in_demo_mode_nothing_is_filed_instead_of_a_part(shared_office):
    shared_office.archicad.demo_mode = True
    try:
        error = shared_office.workspace.error("publish", {"fileName": "x.ifc", "translator": None})
    finally:
        shared_office.archicad.demo_mode = False
    assert (error["code"], error["changed"]) == ("unlicensed", "none")
    assert "demo mode" in error["message"]


def test_a_command_newer_than_this_archicad_is_refused(shared_office):
    outcome = shared_office.workspace.ask("call", {"name": "ifc_get_ifc_spatial_structure", "params": {}})
    if shared_office.archicad.version == 30:
        assert "result" in outcome, outcome
        return
    assert outcome["error"]["code"] == "refused"
    assert "needs Archicad 28 or later; this is Archicad 25" in outcome["error"]["message"]


def test_an_answer_over_the_limit_is_refused_not_cut(shared_office):
    archicad = shared_office.archicad
    whole = archicad.elements
    archicad.person_sets(FIRST_DOOR, PROPERTY[FIRE], "x" * (RESULT_BYTES + 1))
    error = shared_office.workspace.error("elements", {"guids": [FIRST_DOOR], "columns": [FIRE]})
    archicad.elements = whole
    assert error["code"] == "invalid"
    assert "Ask for less" in error["message"]
