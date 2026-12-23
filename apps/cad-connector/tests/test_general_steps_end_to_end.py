import math
from dataclasses import replace

import pytest

from cad_simulator.archicad import CommandError
from cad_simulator.attributes import BLACK_PAINT, named_guid
from cad_simulator.building import FIRST_DOOR
from cad_simulator.commands import TAPIR
from cad_simulator.library_settings import ANGLE, FRAME, FRAME_SURFACE, LAST_CHANGED, WIDTH
from change_requests import BRICK_WALL, change, moving, setting

pytestmark = pytest.mark.e2e
MODIFY_DOORS, GDL = "elements_modify_doors", "elements_set_gdl_parameters_of_elements"
COPY, FOLDER = "elements_copy_elements", "view_create_view_map_folder"
INFO = "project_set_project_info_field"
RUN, PIECE = "D0000000-0000-4000-8000-000000000001", "D0000000-0000-4000-8000-000000000002"
NOTE = "Die Tür EG wird breiter."


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    elements, steps = archicad.elements, list(archicad.undo_steps)
    yield shared_office
    archicad.elements, archicad.undo_steps = elements, steps
    archicad.gdl_parameters.clear()
    archicad.project_info.clear()
    archicad.view_folders.clear()


def step(command: str, params: dict, note: str | None = NOTE) -> dict:
    return {"command": command, "params": params, **({"note": note} if note else {})}


def widening(width: float = 1.0, guid: str = FIRST_DOOR, **more) -> dict:
    return step(MODIFY_DOORS, {"doorsWithDetails": [{"elementId": {"guid": guid}, "width": width, **more}]})


def filing(name: str, note: str, **more) -> dict:
    return step(FOLDER, {"folderParameters": {"name": name}, **more}, note)


def turning(value: float | str = math.pi / 4, name: str = ANGLE, guid: str = FIRST_DOOR) -> dict:
    given = [{"name": name, "value": value}]
    return step(GDL, {"elementsWithGDLParameters": [{"elementId": {"guid": guid}, "gdlParameters": given}]}, None)


def previewed(office, *steps: dict, properties: tuple[dict, ...] = ()) -> tuple[dict, dict]:
    wanted = change(*properties, steps=steps)
    found = office.workspace.result("rehearse", wanted)
    return found, {**wanted, "basis": found["basis"]}


def applied(office, *steps: dict, properties: tuple[dict, ...] = ()) -> dict:
    return office.workspace.result("apply", previewed(office, *steps, properties=properties)[1])


def facts(rows: list[dict]) -> list[tuple]:
    return [(one["action"], one["field"], one["before"], one["after"]) for one in rows]


def test_a_command_that_cannot_be_rehearsed_shows_what_it_will_do_and_says_so(open_office):
    before = open_office.archicad.elements
    found, _ = previewed(open_office, widening())
    assert facts(found["changes"]) == [("modify", "width", 0.8, 1.0)]
    (open_step,) = found["unrehearsed"]
    assert (found["rehearsed"], open_step["step"], open_step["command"], open_step["note"]) == (
        False,
        0,
        MODIFY_DOORS,
        NOTE,
    )
    assert "cannot rehearse" in open_step["reason"]
    assert open_office.archicad.elements is before


def test_without_a_note_for_the_person_it_is_not_prepared(open_office):
    bare = {**widening()}
    del bare["note"]
    error = open_office.workspace.error("rehearse", change(steps=(bare,)))
    assert error["code"] == "invalid"
    assert "Add `note`" in error["message"]


def test_what_archicad_is_known_to_refuse_is_said_before_anybody_approves_it(open_office):
    line = {"startCoordinate": {"x": 1, "y": 1}, "endCoordinate": {"x": 9, "y": 1}, "name": "Stiegenhaus"}
    step = {"command": "navigator_create_sections", "params": {"sectionsData": [line]}, "note": "Cuts the stairs."}
    error = open_office.workspace.error("rehearse", change(steps=(step,)))
    assert error["code"] == "invalid"
    assert "sectionsData[0].name: Archicad 30 refuses" in error["message"]
    del line["name"]
    assert open_office.workspace.result("rehearse", change(steps=(step,)))["rehearsed"] is False


def test_it_runs_and_is_read_back(open_office):
    result = applied(open_office, widening())
    assert (result["verified"], result["unverified"], result["rehearsed"]) == (1, 0, False)
    assert "answered" not in result
    assert result["undoName"] == ""
    assert open_office.archicad.element(FIRST_DOOR).details["width"] == 1.0


def test_steps_of_both_kinds_run_in_their_order(open_office):
    archicad = open_office.archicad
    archicad.commands_run.clear()
    result = applied(open_office, moving(), widening(), turning(), properties=(setting(),))
    ran = [
        one for one in archicad.commands_run if one in ("ExecuteCommands", "ModifyDoors", "SetGDLParametersOfElements")
    ]
    assert ran[-5:] == [
        *("ExecuteCommands", "ModifyDoors", "SetGDLParametersOfElements", "ExecuteCommands"),
        "SetGDLParametersOfElements",
    ]
    assert (result["unverified"], result["alsoChanged"]) == (0, [])


def test_a_dry_run_of_its_own_names_the_values_it_would_change(open_office):
    found, wanted = previewed(open_office, turning())
    assert facts(found["changes"]) == [("modify", "Öffnungswinkel", 90.0, 45.0)]
    assert "unrehearsed" not in found
    result = open_office.workspace.result("apply", wanted)
    assert (result["verified"], "answered" in result) == (1, False)
    assert open_office.archicad.gdl_parameters[FIRST_DOOR][ANGLE] == math.pi / 4


def test_a_setting_that_did_not_take_is_named_with_what_there_is_instead(open_office, monkeypatch):
    plain = TAPIR["SetGDLParametersOfElements"]
    monkeypatch.setitem(
        TAPIR, "SetGDLParametersOfElements", lambda archicad, given: plain(archicad, {**given, "dryRun": True})
    )
    result = applied(open_office, turning())
    assert (result["verified"], result["unverified"], "answered" in result) == (0, 1, False)
    assert [(one["field"], one["after"], one["found"]) for one in result["notConfirmed"]] == [
        ("Öffnungswinkel", 45.0, 90.0)
    ]


def test_what_follows_from_a_parameter_is_told_with_it(open_office):
    result = applied(open_office, turning(1.1, WIDTH))
    assert facts(result["changes"]) == [("modify", "Nominalbreite", 0.8, 1.1)]
    assert result["alsoChanged"] == []


def test_a_surface_is_told_by_its_name(open_office):
    found, _ = previewed(open_office, turning(BLACK_PAINT, FRAME_SURFACE))
    assert facts(found["changes"]) == [
        ("modify", "Türrahmen Oberflächenmaterial außen", "Putz weiß", "Farbe schwarz"),
    ]


def test_a_setting_archicad_has_no_name_for_is_told_where_it_was_asked_for(open_office):
    found, _ = previewed(open_office, turning("mine", LAST_CHANGED))
    assert [(one["field"], one["before"]) for one in found["changes"]] == [(LAST_CHANGED, "")]


def test_the_marker_of_a_changed_door_is_no_surprise(open_office):
    archicad = open_office.archicad
    door, owner = archicad.element(FIRST_DOOR), {"ownerElementId": {"guid": FIRST_DOOR}, "ownerElementType": "Door"}
    archicad.put(replace(door, guid=named_guid("marker"), kind="Object", element_id="", details=owner))
    result = applied(open_office, turning())
    assert (result["verified"], result["alsoChanged"]) == (1, [])


def test_a_dry_run_that_refuses_ends_the_preview(open_office):
    error = open_office.workspace.error("rehearse", change(steps=(turning(name="nothing"),)))
    assert "has no parameter nothing" in error["message"]


def test_a_step_uses_what_an_unrehearsed_step_before_it_makes(open_office):
    inside = {"resultOf": {"commandIndex": 0, "path": "createdFolderNavigatorItemId"}}
    folders = (
        filing("Einreichung", "Ein Ordner."),
        filing("Grundrisse", "Darin noch einer.", parentNavigatorItemId=inside),
    )
    found, wanted = previewed(open_office, *folders)
    assert [one["field"] for one in found["changes"]] == ["Ein Ordner.", "Darin noch einer."]
    result = open_office.workspace.result("apply", wanted)
    assert (result["verified"], result["answered"]) == (2, 2)
    assert list(open_office.archicad.view_folders.values()) == ["Einreichung", "Grundrisse"]


def test_a_reference_to_what_is_not_there_is_refused_before_anything_runs(open_office):
    later = {"resultOf": {"commandIndex": 1, "path": "createdFolderNavigatorItemId"}}
    wrong = filing("Grundrisse", "Ein Ordner.", parentNavigatorItemId=later)
    assert "an earlier step" in open_office.workspace.error("rehearse", change(steps=(wrong,)))["message"]


def test_a_reference_the_answer_cannot_hold_is_refused_with_what_it_does_hold(open_office):
    guessed = {"resultOf": {"commandIndex": 0, "path": "layouts[0].layoutDatabaseId"}}
    steps = (filing("Einreichung", "Ein Ordner."), filing("Pläne", "Noch einer.", parentNavigatorItemId=guessed))
    message = open_office.workspace.error("rehearse", change(steps=steps))["message"]
    assert "step 1, view_create_view_map_folder, does not answer layouts[0].layoutDatabaseId" in message
    assert "It answers createdFolderNavigatorItemId.guid." in message


def test_copies_are_found_in_the_model(open_office):
    params = {"elements": [{"elementId": {"guid": FIRST_DOOR}}], "offset": {"x": 1, "y": 0, "z": 0}, "count": 3}
    found, wanted = previewed(open_office, step(COPY, params, "Drei Kopien der Tür."))
    assert [(one["action"], one["type"]) for one in found["changes"]] == [("create", "Door")]
    result = open_office.workspace.result("apply", wanted)
    assert (len(result["changes"]), result["verified"], result["alsoChanged"]) == (3, 3, [])
    assert all(one["guid"] in open_office.archicad.elements for one in result["changes"])


def test_a_refused_item_is_told_and_what_came_after_is_not_tried(open_office, monkeypatch):
    other = next(one for one in open_office.archicad.elements.values() if one.kind == "Door" and one.guid != FIRST_DOOR)
    open_office.archicad.person_hides(other.guid)
    both = widening()
    both["params"]["doorsWithDetails"].append({"elementId": {"guid": other.guid}, "width": 1.0})
    result = applied(open_office, both, filing("Einreichung", "Ein Ordner."))
    assert (result["verified"], result["unverified"], result["notConfirmed"]) == (1, 2, [])
    assert {one["guid"]: one["message"] for one in result["missed"]} == {
        other.guid: "The element cannot be edited: its layer is hidden.",
        None: "This was not carried out.",
    }
    assert {one["guid"]: one["note"] for one in result["missed"]}[None] == "Ein Ordner."
    assert open_office.archicad.view_folders == {}


def test_a_first_step_that_is_refused_changes_nothing(open_office, monkeypatch):
    _, wanted = previewed(open_office, widening())

    def refused(archicad, given):
        raise CommandError("The door is reserved by a colleague.")

    monkeypatch.setitem(TAPIR, "ModifyDoors", refused)
    error = open_office.workspace.error("apply", wanted)
    assert (error["code"], error["changed"]) == ("archicad", "none")
    assert "reserved by a colleague" in error["message"]


def test_what_a_step_changes_besides_is_told(open_office, monkeypatch):
    other = next(one for one in open_office.archicad.elements.values() if one.kind == "Slab")
    plain = TAPIR["ModifyDoors"]

    def with_side_effect(archicad, given):
        archicad.put(other.with_details(thickness=0.3))
        return plain(archicad, given)

    monkeypatch.setitem(TAPIR, "ModifyDoors", with_side_effect)
    result = applied(open_office, widening())
    assert [(one["guid"], one["action"]) for one in result["alsoChanged"]] == [(other.guid, "modify")]


def test_the_pieces_of_a_changed_duct_are_no_surprise_and_a_slab_beside_it_is(open_office, monkeypatch):
    slab = next(one for one in open_office.archicad.elements.values() if one.kind == "Slab")
    run, piece = (replace(slab, guid=guid, kind="Unknown") for guid in (RUN, PIECE))
    for one in (run, piece):
        open_office.archicad.put(one)
    plain = TAPIR["ModifyDoors"]

    def with_side_effects(archicad, given):
        archicad.put(piece.with_details(thickness=0.3))
        archicad.put(slab.with_details(thickness=0.3))
        return plain(archicad, given)

    monkeypatch.setitem(TAPIR, "ModifyDoors", with_side_effects)
    result = applied(open_office, moving(RUN, 1.0), widening())
    assert [one["guid"] for one in result["alsoChanged"]] == [slab.guid]


def test_a_value_the_details_do_not_tell_rests_on_the_answer_of_archicad(open_office):
    result = applied(open_office, widening(pen=5))
    assert ("modify", "pen", None, 5) in facts(result["changes"])
    assert (result["verified"], result["unverified"], result["answered"]) == (2, 0, 1)


def test_a_change_of_the_project_itself(open_office):
    info = step(INFO, {"projectInfoId": "client", "projectInfoValue": "Familie Huber"}, "Bauherr: Familie Huber.")
    result = applied(open_office, info)
    assert (result["verified"], result["answered"]) == (1, 1)
    assert open_office.archicad.project_info == {"client": "Familie Huber"}


def test_a_batch_that_rests_on_what_was_not_rehearsed_waits_for_the_real_run(open_office, monkeypatch):
    archicad = open_office.archicad
    wall = {**BRICK_WALL, "begCoordinate": {"x": 100, "y": 0}, "endCoordinate": {"x": 105, "y": 0}, "floorIndex": 0}
    named = {**wall, "id": {"resultOf": {"commandIndex": 0, "path": "createdFolderNavigatorItemId.guid"}}}
    walls = {"command": "elements_create_walls", "params": {"wallsData": [named]}}
    found, wanted = previewed(open_office, filing("Neue Wände", "Ein Ordner."), walls)
    assert [one["step"] for one in found["unrehearsed"]] == [0, 1]
    assert "what step 1 makes" in found["unrehearsed"][1]["reason"]
    result = open_office.workspace.result("apply", wanted)
    assert (result["verified"], result["unverified"]) == (2, 0)
    (made,) = (one for one in result["changes"] if one["type"] == "Wall")
    assert archicad.elements[made["guid"]].element_id in archicad.view_folders


def test_what_only_changes_the_view_runs_at_once(open_office):
    combination = {"attributeId": {"guid": "0B1C2D3E-0000-4000-8000-000000000001"}}
    asked = {"name": "attributes_activate_layer_combination", "params": combination}
    open_office.workspace.result("call", asked)
    assert open_office.archicad.layer_combination.upper() == combination["attributeId"]["guid"]
    refused = change(steps=(step(asked["name"], combination),))
    assert "run it by itself" in open_office.workspace.error("rehearse", refused)["message"]


def test_the_list_says_which_commands_cannot_be_rehearsed(open_office):
    listed = open_office.workspace.result("commands", {"keywords": ["modify doors"]})["commands"]
    assert next(one for one in listed if one["name"] == MODIFY_DOORS)["rehearsed"] is False


def test_frames_of_the_door_keep_their_size(open_office):
    assert facts(previewed(open_office, turning(0.05, FRAME))[0]["changes"]) == []
