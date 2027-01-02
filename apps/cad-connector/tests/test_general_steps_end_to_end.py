import pytest

from cad_simulator.archicad import CommandError
from cad_simulator.batch import BATCHABLE
from cad_simulator.building import FIRST_DOOR, STORIES
from cad_simulator.commands import TAPIR
from change_requests import BRICK_WALL, change

pytestmark = pytest.mark.e2e
MODIFY_DOORS, GDL = "elements_modify_doors", "elements_set_gdl_parameters_of_elements"
COPY, FOLDER = "elements_copy_elements", "view_create_view_map_folder"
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
    archicad.saves.clear()


def step(command: str, params: dict, note: str | None = NOTE) -> dict:
    return {"command": command, "params": params, **({"note": note} if note else {})}


def widening(width: float = 1.0, guid: str = FIRST_DOOR, **more) -> dict:
    return step(MODIFY_DOORS, {"doorsWithDetails": [{"elementId": {"guid": guid}, "width": width, **more}]})


def filing(name: str, note: str, **more) -> dict:
    return step(FOLDER, {"folderParameters": {"name": name}, **more}, note)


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


def test_it_runs_and_is_read_back(open_office):
    result = applied(open_office, widening())
    assert (result["verified"], result["unverified"], result["rehearsed"]) == (1, 0, False)
    assert "answered" not in result
    assert result["undoName"] == ""
    assert open_office.archicad.element(FIRST_DOOR).details["width"] == 1.0


def test_a_reference_to_what_is_not_there_is_refused_before_anything_runs(open_office):
    later = {"resultOf": {"commandIndex": 1, "path": "createdFolderNavigatorItemId"}}
    wrong = filing("Grundrisse", "Ein Ordner.", parentNavigatorItemId=later)
    assert "an earlier step" in open_office.workspace.error("rehearse", change(steps=(wrong,)))["message"]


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


SAVE = "project_save_project"


def test_the_project_is_saved_where_it_is_after_the_change(open_office):
    archicad = open_office.archicad
    found, wanted = previewed(open_office, widening(), step(SAVE, {}, "Das Projekt wird gespeichert."))
    assert ([one["command"] for one in found["unrehearsed"]], archicad.saves) == ([MODIFY_DOORS, SAVE], [])
    result = open_office.workspace.result("apply", wanted)
    assert (result["verified"], result["unverified"], result["answered"]) == (2, 0, 1)
    assert archicad.saves == [archicad.project.path]


@pytest.mark.parametrize("params", [{"projectPath": "C:\\Büro\\Kopie.pln"}, {"overwrite": True}])
def test_the_project_is_saved_under_no_other_name(open_office, params):
    error = open_office.workspace.error("rehearse", change(steps=(step(SAVE, params),)))
    assert (error["code"], open_office.archicad.saves) == ("invalid", [])


def test_what_only_changes_the_view_runs_at_once(open_office):
    combination = {"attributeId": {"guid": "0B1C2D3E-0000-4000-8000-000000000001"}}
    asked = {"name": "attributes_activate_layer_combination", "params": combination}
    open_office.workspace.result("call", asked)
    assert open_office.archicad.layer_combination.upper() == combination["attributeId"]["guid"]
    refused = change(steps=(step(asked["name"], combination),))
    assert "run it by itself" in open_office.workspace.error("rehearse", refused)["message"]


def accepting(monkeypatch, command: str, **dry: object) -> None:
    for table in (BATCHABLE, TAPIR):
        monkeypatch.setitem(
            table, command, lambda archicad, given: {"success": True} | (dry if given.get("dryRun") else {})
        )


def test_a_story_that_goes_is_named_with_the_elements_that_go_with_it(open_office, monkeypatch):
    accepting(monkeypatch, "DeleteStory", dryRun=True, wouldDelete=True, elementCount=34)
    gone = step("project_delete_story", {"storyIndex": 1}, "Das Obergeschoss wird gelöscht.")
    rows = previewed(open_office, gone)[0]["changes"]
    name = next(one.name for one in STORIES if one.index == 1)
    told = [(one["action"], one["type"], one["elementId"], one["before"]) for one in rows]
    assert told == [("delete", "Story", name, {"elements": 34})]


def test_a_step_whose_rehearsal_names_nothing_needs_a_note_for_the_person(open_office, monkeypatch):
    accepting(monkeypatch, "DeleteIssue", dryRun=True, wouldDelete=True)
    bare = step("issues_delete_issue", {"issueId": {"guid": FIRST_DOOR}}, None)
    error = open_office.workspace.error("rehearse", change(steps=(bare,)))
    assert (error["code"], "Add `note`" in error["message"]) == ("invalid", True)
    (row,) = previewed(open_office, {**bare, "note": "Der Mangel an der Tür wird gelöscht."})[0]["changes"]
    assert row["field"] == "Der Mangel an der Tür wird gelöscht."


def test_one_value_for_many_elements_is_a_change_though_no_element_names_it(open_office, monkeypatch):
    accepting(monkeypatch, "ModifyPropertyValueOfElements")
    door = {"elementId": {"guid": FIRST_DOOR}}
    params = {"elements": [door], "propertyId": {"guid": FIRST_DOOR}, "propertyValue": {"value": "EI 30"}}
    found, _ = previewed(open_office, step("properties_modify_property_value_of_elements", params))
    assert [(one["guid"], one["field"]) for one in found["changes"]] == [(FIRST_DOOR, NOTE)]
