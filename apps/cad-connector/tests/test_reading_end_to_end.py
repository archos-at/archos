import base64
import hashlib
import io
from dataclasses import replace

import pytest
from PIL import Image

from cad_connector.model_publish import covered, general_translator
from cad_connector.wire import RESULT_BYTES, ElementRow
from cad_simulator.attributes import COMPOSITES, ZONE_CATEGORIES, attribute_guid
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


def test_a_height_says_what_it_is_measured_from(shared_office):
    sill, elevation = "WindowDoor_SillHeightFromAnchor", "General_ElevationToProjectZero"
    asked = {"types": ["Window"], "stories": [0], "columns": [sill, elevation, WIDTH], "limit": 5}
    rows = shared_office.workspace.result("elements", asked)["rows"]
    measured = {sill: {"point": "wallBase"}, elevation: {"point": "projectZero"}}
    assert [one["measuredFrom"] for one in rows] == [measured] * len(rows) != []
    widths = shared_office.workspace.result("elements", {"types": ["Window"], "columns": [WIDTH]})["rows"]
    assert "measuredFrom" not in widths[0]


def test_pages_cover_everything_once(shared_office):
    everything = shared_office.workspace.result("elements", {"limit": 500})
    pages = [shared_office.workspace.result("elements", {"limit": 30, "offset": at}) for at in range(0, 90, 30)]
    assert [one["guid"] for page in pages for one in page["rows"]] == [one["guid"] for one in everything["rows"]]
    assert {page["total"] for page in pages} == {len(shared_office.archicad.elements)}


@pytest.mark.parametrize(
    ("operator", "value", "holds"),
    [
        ("empty", None, lambda value: not value),
        ("notEmpty", None, bool),
        ("eq", "EI2 30-C", lambda value: value == "EI2 30-C"),
        ("contains", "30", lambda value: value and "30" in value),
    ],
)
def test_a_text_condition_selects(shared_office, operator, value, holds):
    condition = {"property": FIRE, "operator": operator, "value": value}
    found = shared_office.workspace.result("elements", {"types": ["Door"], "where": [condition], "limit": 500})
    kept = {one.guid for one in doors(shared_office) if holds(one.values.get(PROPERTY[FIRE]))}
    assert guids(found) == kept != set()


def test_what_archicad_cannot_evaluate_counts_as_empty(shared_office):
    walls = [one for one in shared_office.archicad.elements.values() if one.kind == "Wall"]
    layered = {one.guid for one in walls if one.details["structureType"] == "Composite"}
    plain = {one.guid for one in walls} - layered

    def found(operator: str, **more) -> dict:
        where = [{"property": "Construction_CompositeName", "operator": operator}]
        return shared_office.workspace.result("elements", {"types": ["Wall"], "where": where, "limit": 500} | more)

    assert guids(found("empty")) == plain != set()
    assert guids(found("notEmpty")) == layered
    pages = [found("empty", limit=5, offset=at) for at in range(0, len(plain), 5)]
    assert ({one["total"] for one in pages}, set().union(*map(guids, pages))) == ({len(plain)}, plain)


def _kinds_of_walls(office, limit: int) -> dict:
    asked = {"types": ["Wall"], "stories": [2], "limit": limit}
    groups = office.workspace.result("elements", asked)["groups"]
    return {(one["idPrefix"], one["composite"], one["thickness"]): one["count"] for one in groups}


def test_a_read_groups_all_it_matched_by_what_they_are_now(shared_office):
    archicad, before = shared_office.archicad, shared_office.archicad.elements
    odd = next(one for one in before.values() if one.kind == "Wall" and one.story == 2)
    layered = {"structureType": "Composite", "compositeId": {"guid": attribute_guid("Composite", 2)}}
    archicad.put(replace(odd, element_id="AW_Lift_01", details=dict(odd.details) | layered))
    try:
        expected = {("W", None, 0.38): 3, ("W", None, 0.12): 3, ("AW_Lift", COMPOSITES[2], 0.38): 1}
        assert _kinds_of_walls(shared_office, 100) == expected
        assert _kinds_of_walls(shared_office, 2) == expected
    finally:
        archicad.elements = before


def test_a_walk_goes_on_over_the_pages_and_takes_any_direction(shared_office):
    def walked(**asked) -> list[str]:
        walk = {"startAt": FIRST_DOOR, "direction": asked.pop("direction", "clockwise")}
        found = shared_office.workspace.result("elements", {"types": ["Door"], "stories": [0], "walk": walk, **asked})
        assert found["total"] == 4
        return [one["guid"] for one in found["rows"]]

    everything = walked()
    assert everything[0] == FIRST_DOOR
    assert walked(limit=3) + walked(limit=3, offset=3) == everything
    assert walked(direction="counterclockwise") == [FIRST_DOOR, *reversed(everything[1:])]


def test_elements_are_found_by_ifc_id_guid_and_selection(shared_office):
    first, second = doors(shared_office)[:2]
    ask = shared_office.workspace.result
    assert guids(ask("elements", {"ifcGlobalIds": [first.ifc_global_id], "guids": [second.guid]})) == {
        first.guid,
        second.guid,
    }
    shared_office.archicad.person_selects(second.guid)
    assert guids(ask("elements", {"selected": True})) == {second.guid}
    shared_office.archicad.person_selects()
    assert ask("elements", {"selected": True})["rows"] == []


def test_properties_are_searched(shared_office):
    found = shared_office.workspace.result("properties", {"search": "fluchtweg"})
    assert found["total"] == 1
    assert found["properties"][0]["key"] == "Brandschutz/Fluchtweg"
    assert found["properties"][0]["type"] == "singleEnum"
    assert len(found["properties"][0]["options"]) > 1


def test_the_words_of_an_option_find_its_property(shared_office):
    first = shared_office.workspace.result("properties", {"search": "Außen"})["properties"][0]
    assert (first["key"], first["label"]) == ("Category_Position", "Kategorie/Position")
    assert first["options"] == ["Außen", "Innen", "Nicht definiert"]


def test_an_overview_names_what_a_change_can_choose_from(shared_office):
    found = shared_office.workspace.result("overview")
    assert set(found["composites"]) == set(COMPOSITES.values())
    assert found["compositeThicknesses"]["AW 25 HLZ + 18 WDVS"] == 0.43
    assert found["compositeThicknesses"].keys() == set(found["composites"])
    assert set(found["zoneCategories"]) == set(ZONE_CATEGORIES.values())
    on_layers = {one["name"]: one["elements"] for one in found["layers"]}
    assert on_layers["Räume"] == found["elementCounts"]["Zone"]
    assert found["choices"]["Category_Position"] == ["Außen", "Innen", "Nicht definiert"]
    assert "Abbruch" in found["choices"]["Category_RenovationStatus"]


def test_commands_are_listed_with_a_short_word_on_each(shared_office):
    found = shared_office.workspace.result("commands", {"keywords": ["stairs"]})["commands"]
    offered = [one for one in found if one["access"] != "refused"]
    assert {one["access"] for one in offered} <= {"read", "change"}
    assert offered and all(one["description"] for one in found)


def test_a_refused_command_is_listed_with_its_reason(shared_office):
    found = shared_office.workspace.result("commands", {"keywords": ["save project"]})["commands"]
    saving = next(one for one in found if one["name"] == "project_save_project")
    assert saving["access"] == "refused"
    assert "is refused: it opens, closes or saves the project: ask the person to do it" in saving["description"]


def test_a_command_shows_the_schema_of_one_step(shared_office):
    found = shared_office.workspace.result("command", {"name": "elements_move_elements"})
    assert found["access"] == "change"
    assert "elementsWithMoveVectors" in found["schema"]["properties"]
    assert "answers" not in found


def test_a_command_shows_what_a_later_step_can_name_of_its_answer(shared_office):
    found = shared_office.workspace.result("command", {"name": "navigator_create_layout"})
    assert found["answers"] == ["databases[0].databaseId.guid"]


def test_what_archicad_refuses_a_command_is_said_in_its_schema(shared_office):
    found = shared_office.workspace.result("command", {"name": "navigator_create_sections"})
    name = found["schema"]["$defs"]["SectionData"]["properties"]["name"]
    assert name["not"] == {} and "navigator_modify_sections" in name["description"]


def test_a_read_command_answers_its_whole_list_at_once(shared_office):
    ask = shared_office.workspace.result
    assert len(ask("call", {"name": "project_get_stories"})["answer"]["stories"]) == 4
    given = [{"elementId": {"guid": one}} for one in shared_office.archicad.elements]
    many = (given * (450 // len(given) + 1))[:450]
    found = ask("call", {"name": "elements_get_details_of_elements", "params": {"elements": many, "fields": ["id"]}})
    known = [shared_office.archicad.elements[one["elementId"]["guid"]].element_id for one in many]
    assert [one.get("id") for one in found["answer"]["detailsOfElements"]] == known
    assert found["answer"]["pagination"] == {"total": 450, "returned": 450, "truncated": False}
    assert found["nextPageToken"] is None
    assert "next_page_token" not in found["answer"]


def test_a_read_command_answers_with_the_unit_of_what_it_measures(shared_office):
    asked = {"elements": [{"elementId": {"guid": FIRST_DOOR}}], "properties": []}
    asked["properties"] = [{"propertyId": {"guid": PROPERTY[one]}} for one in ("Allgemein/Breite", ANGLE, FIRE)]
    typed = {"name": "properties_get_typed_property_values_of_elements", "params": asked}
    found = shared_office.workspace.result("call", typed)
    [door] = found["answer"]["propertyValuesForElements"]
    assert [one["propertyValue"].get("unit") for one in door["propertyValues"]] == ["m", "rad", None]
    assert found["units"] == {"length": "m", "area": "m2", "volume": "m3", "angle": "rad"}


def test_a_command_that_changes_the_view_says_so(shared_office):
    ask = shared_office.workspace.result
    assert ask("call", {"name": "app_change_window", "params": {"windowType": "FloorPlan"}})["screen"] is True
    assert "screen" not in ask("call", {"name": "project_get_stories"})


def test_a_picture_comes_as_one_and_no_larger_than_it_can_be_looked_at(shared_office):
    asked = {"elementId": {"guid": FIRST_DOOR}, "imageType": "3D", "width": 3000, "height": 2000}
    found = shared_office.workspace.result("call", {"name": "elements_get_element_preview_image", "params": asked})
    [picture] = found["answer"]["images"]
    with Image.open(io.BytesIO(base64.b64decode(picture["base64"]))) as image:
        assert image.size == (1600, 1067)
    assert picture["mimeType"] == "image/png"
    assert found["answer"]["previewImage"] == "returned as MCP image content #1"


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


def test_what_the_file_leaves_out_is_counted():
    guids = ["68D179FF-F31D-4390-B282-42B43895CA41", "17B59B33-632C-4253-ACAB-2F3D64E797EB", NOWHERE]
    building = [ElementRow(guid=one, type="Wall", element_id=None, story=0) for one in guids]
    ifc = b"#1=IFCWALL('1eqNd$ynr3aBA2GhGubSf1',#2,'W1');#2=IFCWALL('0',#2,'17b59b33-632c-4253-acab-2f3d64e797eb');"
    assert covered(ifc, building) == [{"type": "Wall", "inModel": 3, "inFile": 2}]


def test_the_general_translator_is_taken_whatever_the_office_added():
    names = ["STRAKON", "Allgemeiner Übersetzer IFC4-reduziert", "IFC4 Reference View", "Allgemeiner Übersetzer IFC2x3"]
    assert general_translator([*names, "Allgemeiner Übersetzer IFC4"]) == "Allgemeiner Übersetzer IFC4"
    assert general_translator(["Solibri", "General Translator IFC2x3"]) == "General Translator IFC2x3"
    assert general_translator(["Büro"]) == "Büro"


@pytest.mark.parametrize(
    ("kind", "asked", "code", "said"),
    [
        ("elements", {"columns": ["Brandschutz/Feuerwiederstand"]}, "invalid", FIRE),
        ("elements", {"where": [{"property": "Breite", "operator": "lt", "value": 1}]}, "invalid", "Breite"),
        ("elements", {"where": [{**NARROW, "operator": "less"}]}, "invalid", "where.0.operator"),
        ("elements", {"where": [{"property": FIRE, "operator": "lt", "value": 1}]}, "invalid", "not a number"),
        (
            "elements",
            {"where": [{"property": "Category_Position", "operator": "eq", "value": "Exterior"}]},
            "invalid",
            "Außen, Innen, Nicht definiert",
        ),
        ("elements", {"limit": 501}, "invalid", "limit"),
        ("elements", {"walk": {}, "types": ["Door"]}, "invalid", "startRoom"),
        ("elements", {"walk": {"startAt": NOWHERE}, "types": ["Door"]}, "invalid", "walk.startAt"),
        ("elements", {"kolumns": []}, "invalid", "kolumns"),
        ("fly", {}, "invalid", "fly"),
        ("publish", {"fileName": "x.ifc", "translator": "Keiner"}, "invalid", "Keiner"),
        ("call", {"name": "elements_get_details_of_elements", "params": {"elements": 7}}, "invalid", "elements"),
        ("call", {"name": "elements_move_elements"}, "refused", "access change"),
        ("call", {"name": "app_quit_archicad"}, "refused", "app_quit_archicad"),
        ("call", {"name": "archicad_call_tool"}, "refused", "not a reviewed"),
        ("command", {"name": "app_execute_commands"}, "refused", "runs batches"),
    ],
)
def test_what_does_not_fit_is_said_plainly(shared_office, kind, asked, code, said):
    error = shared_office.workspace.error(kind, asked)
    assert error["code"] == code, error
    assert said in error["message"]
    assert error["changed"] == "none"


def test_a_command_newer_than_this_archicad_is_refused(shared_office):
    asked = {"name": "project_get_current_view_image", "params": {"source": "3DWindow"}}
    outcome = shared_office.workspace.ask("call", asked)
    if shared_office.archicad.version == 30:
        assert outcome["result"]["answer"]["images"][0]["mimeType"] == "image/png"
        return
    assert outcome["error"]["code"] == "refused"
    assert "needs Archicad 30 or later; this is Archicad 25" in outcome["error"]["message"]


def test_an_answer_over_the_limit_is_refused_not_cut(shared_office):
    archicad = shared_office.archicad
    whole = archicad.elements
    archicad.person_sets(FIRST_DOOR, PROPERTY[FIRE], "x" * (RESULT_BYTES + 1))
    error = shared_office.workspace.error("elements", {"guids": [FIRST_DOOR], "columns": [FIRE]})
    archicad.elements = whole
    assert error["code"] == "invalid"
    assert "Ask for less" in error["message"]
