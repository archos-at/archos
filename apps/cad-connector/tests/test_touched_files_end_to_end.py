import pytest

from cad_simulator.office_files import (
    PLANS,
    PLANS_FOLDER,
    RAILING,
    STAIR_CORE,
    STAIR_CORE_FILE,
    files_of,
)
from change_requests import change

pytestmark = pytest.mark.e2e
IFC, RENDER, SCRIPTS = "ifc_ifc_file_operation", "project_photo_render", "library_set_library_part_scripts"
CREATE_PARTS, FIRST_WITH_SCRIPTS = "library_create_library_parts", 28
FAVORITES, LINK, UPDATE = "favorites_import_favorites", "project_create_hotlink_nodes", "project_update_hotlinks"
PUBLISH = "navigator_publish_publisher_set"
ON_SERVER = "\\\\buero-server\\favoriten\\Türen.prf"
NOTE = "Harmless, says the note."


@pytest.fixture
def open_office(shared_office):
    shared_office.archicad.office_files = None
    yield shared_office
    shared_office.archicad.office_files = None


def step(command: str, params: dict) -> dict:
    return {"command": command, "params": params, "note": NOTE}


def scripted(script: str | dict) -> dict:
    return step(CREATE_PARTS, {"libraryParts": [{"name": RAILING, "script3D": script}]})


def publishing() -> dict:
    return step(PUBLISH, {"publisherSetName": PLANS})


def updating() -> dict:
    return step(UPDATE, {"hotlinkNodes": [{"hotlinkNodeId": {"guid": STAIR_CORE}}]})


def previewed(office, *steps: dict) -> dict:
    return office.workspace.result("rehearse", change(steps=steps))


def refused(office, *steps: dict) -> str:
    error = office.workspace.error("rehearse", change(steps=steps))
    assert error["code"] == "invalid"
    return error["message"]


def touched(found: dict) -> list[tuple[str, str]]:
    return [(one["does"], one["what"]) for told in found["unrehearsed"] for one in told["touches"]]


@pytest.mark.parametrize(
    ("wanted", "told"),
    [
        (step(FAVORITES, {"path": ON_SERVER}), [("reads", ON_SERVER)]),
        (step(IFC, {"method": "merge", "ifcFilePath": "C:\\Statik\\Kern.ifc"}), [("reads", "C:\\Statik\\Kern.ifc")]),
        (step(IFC, {"method": "save", "ifcFilePath": "C:\\Statik\\Neu.ifc"}), [("writes", "C:\\Statik\\Neu.ifc")]),
        (publishing(), [("publishes", f"{PLANS} → {PLANS_FOLDER}")]),
        (updating(), [("reads", STAIR_CORE_FILE)]),
        (scripted("BLOCK 1, 1, 1"), [("stores", RAILING)]),
    ],
)
def test_the_card_names_what_a_step_reaches_whatever_the_note_says(open_office, wanted, told):
    found = previewed(open_office, wanted)
    assert (found["rehearsed"], touched(found)) == (False, told)


def test_nothing_reaches_a_file_before_the_person_agreed(open_office):
    archicad = open_office.archicad
    archicad.commands_run.clear()
    previewed(open_office, step(FAVORITES, {"path": ON_SERVER}), publishing(), updating())
    assert not {"ImportFavorites", "PublishPublisherSet", "UpdateHotlinks"} & set(archicad.commands_run)
    office = files_of(archicad)
    assert (office.read, office.published) == ([], [])


def test_a_place_that_moved_after_the_preview_is_shown_again_first(open_office):
    wanted = change(steps=(publishing(),))
    basis = open_office.workspace.result("rehearse", wanted)["basis"]
    files_of(open_office.archicad).publisher_sets[PLANS] = "C:\\Elsewhere"
    assert open_office.workspace.error("apply", {**wanted, "basis": basis})["code"] == "drift"
    assert files_of(open_office.archicad).published == []


@pytest.mark.parametrize("command", [IFC, RENDER])
def test_a_file_that_is_there_is_replaced_only_where_the_card_said_so(open_office, tmp_path, command):
    there = tmp_path / ("Bestand.ifc" if command == IFC else "Bestand.png")
    there.write_text("the only copy")
    params = {"method": "save", "ifcFilePath": str(there)} if command == IFC else {"imageFilePath": str(there)}
    wanted = change(steps=(step(command, params),))
    basis = open_office.workspace.result("rehearse", wanted)["basis"]
    assert "already exists" in open_office.workspace.error("apply", {**wanted, "basis": basis})["message"]
    assert there.read_text() == "the only copy"
    replacing = change(steps=(step(command, {**params, "overwrite": True}),))
    assert open_office.workspace.error("apply", {**replacing, "basis": basis})["code"] == "drift"
    assert there.read_text() == "the only copy"
    found = open_office.workspace.result("rehearse", replacing)
    assert (touched(found), found["takeBack"]) == ([("replaces", str(there))], "not")
    open_office.workspace.result("apply", {**replacing, "basis": found["basis"]})
    assert there.read_bytes() != b"the only copy"


def test_whether_a_file_is_replaced_is_written_out(open_office):
    linking = step(LINK, {"hotlinkNodes": [{"sourceLocation": STAIR_CORE_FILE}]})
    known_later = {"resultOf": {"commandIndex": 0, "path": "hotlinkNodes[0].existing"}}
    unseen = {"method": "save", "ifcFilePath": "C:\\Statik\\Kern.ifc", "overwrite": known_later}
    assert "overwrite must be written out" in refused(open_office, linking, step(IFC, unseen))


def test_the_agent_reads_that_a_file_stays_unless_it_says_otherwise(open_office):
    schema = open_office.workspace.result("command", {"name": RENDER})["schema"]
    assert "false by default" in schema["properties"]["overwrite"]["description"]


@pytest.mark.parametrize(
    ("path", "said"),
    [
        ("Türen.prf", "whole path"),
        ("C:\\Büro\\..\\..\\Users\\anna\\.ssh\\id", "without . or .."),
        ("C:\\Büro\\Türen.prf\n\nReads nothing", "readable characters"),
        ("C:\\Büro\\\u202efrp.Türen", "readable characters"),
        ("https://example.org/Türen.prf", "whole path"),
        ("C:\\Büro\\Türen.prf:hidden", "whole path"),
        ("\\\\?\\C:\\Büro\\Türen.prf", "whole path"),
        ({"resultOf": {"commandIndex": 0, "path": "outputFolder"}}, "written out"),
    ],
)
def test_a_path_the_person_could_not_judge_is_refused(open_office, path, said):
    assert said in refused(open_office, publishing(), step(FAVORITES, {"path": path}))


@pytest.mark.parametrize(
    "script", ['ch = OPEN ("text", "C:/Users/anna/geheim.txt", "")', "ch = open ! x\n (a, b, c)", 'INITADDONSCOPE "x"']
)
def test_a_script_that_opens_files_is_refused(open_office, script):
    assert "a script that opens files" in refused(open_office, scripted(script))


def test_a_read_takes_no_script_and_no_file(open_office):
    given = {"name": "library_interpret_gdl_script3_d", "params": {"script": "WHILE 1 DO\nENDWHILE"}}
    assert "put it into a library part" in open_office.workspace.error("call", given)["message"]
