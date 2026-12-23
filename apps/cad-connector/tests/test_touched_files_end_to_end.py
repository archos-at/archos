import pytest

from cad_simulator.office_files import (
    LIBRARY,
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


def applied(office, *steps: dict) -> dict:
    wanted = change(steps=steps)
    return office.workspace.result("apply", {**wanted, "basis": previewed(office, *steps)["basis"]})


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


def test_a_library_part_is_named_by_the_file_it_is_in(open_office):
    given = {"libraryParts": [{"name": RAILING, "scripts": {"3d": "BLOCK 1, 1, 1"}}]}
    if open_office.archicad.version < FIRST_WITH_SCRIPTS:
        assert (
            "needs Archicad 28"
            in open_office.workspace.error("rehearse", change(steps=(step(SCRIPTS, given),)))["message"]
        )
        return
    assert touched(previewed(open_office, step(SCRIPTS, given))) == [("changes", f"{LIBRARY}{RAILING}.gsm")]
    applied(open_office, step(SCRIPTS, given))
    assert files_of(open_office.archicad).library_parts == {RAILING: {"3d": "BLOCK 1, 1, 1"}}


def test_a_part_the_project_keeps_itself_is_named_by_its_place_in_the_project(open_office):
    if open_office.archicad.version < FIRST_WITH_SCRIPTS:
        return
    files_of(open_office.archicad).library = "C:\\Users\\anna\\AutoSave\\Emb_2138789750\\content\\Büro\\"
    given = {"libraryParts": [{"name": RAILING, "scripts": {"3d": "BLOCK 1, 1, 1"}}]}
    assert touched(previewed(open_office, step(SCRIPTS, given))) == [("changes", f"Büro\\{RAILING}.gsm")]


def test_an_ifc_file_is_written_with_the_general_translator_when_none_is_named(open_office, tmp_path):
    building = tmp_path / "Neu.ifc"
    saving = {"method": "save", "ifcFilePath": str(building)}
    assert applied(open_office, step(IFC, saving))["verified"] == 1
    assert building.read_bytes().startswith(b"ISO-10303-21")
    assert "There is no IFC translator Statik" in refused(
        open_office, step(IFC, {**saving, "translatorName": "Statik"})
    )


def test_nothing_reaches_a_file_before_the_person_agreed(open_office):
    archicad = open_office.archicad
    archicad.commands_run.clear()
    previewed(open_office, step(FAVORITES, {"path": ON_SERVER}), publishing(), updating())
    assert not {"ImportFavorites", "PublishPublisherSet", "UpdateHotlinks"} & set(archicad.commands_run)
    office = files_of(archicad)
    assert (office.read, office.published) == ([], [])


def test_what_was_agreed_runs_and_says_so(open_office):
    result = applied(open_office, step(FAVORITES, {"path": ON_SERVER}), publishing())
    assert (result["verified"], result["unverified"], result["answered"], result["undoName"]) == (2, 0, 2, "")
    office = files_of(open_office.archicad)
    assert (office.read, office.published) == ([ON_SERVER], [PLANS_FOLDER])


def test_a_place_that_moved_after_the_preview_is_shown_again_first(open_office):
    wanted = change(steps=(publishing(),))
    basis = open_office.workspace.result("rehearse", wanted)["basis"]
    files_of(open_office.archicad).publisher_sets[PLANS] = "C:\\Elsewhere"
    assert open_office.workspace.error("apply", {**wanted, "basis": basis})["code"] == "drift"
    assert files_of(open_office.archicad).published == []


@pytest.mark.parametrize("command", [IFC, RENDER])
def test_a_file_that_is_there_is_never_written_over(open_office, tmp_path, command):
    there = tmp_path / ("Bestand.ifc" if command == IFC else "Bestand.png")
    there.write_text("the only copy")
    params = {"method": "save", "ifcFilePath": str(there)} if command == IFC else {"imageFilePath": str(there)}
    wanted = change(steps=(step(command, params),))
    basis = open_office.workspace.result("rehearse", wanted)["basis"]
    assert "already exists" in open_office.workspace.error("apply", {**wanted, "basis": basis})["message"]
    assert there.read_text() == "the only copy"
    assert "never written over" in refused(open_office, step(command, {**params, "overwrite": True}))


def test_a_new_file_is_written_where_the_card_said(open_office, tmp_path):
    picture = tmp_path / "Straße.png"
    result = applied(open_office, step(RENDER, {"imageFilePath": str(picture)}))
    assert (result["verified"], picture.read_bytes()[:4]) == (1, b"\x89PNG")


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


def test_only_a_file_archicad_makes_is_written(open_office):
    startup = "C:\\Users\\anna\\Startup\\run.bat"
    assert "must end like a file" in refused(open_office, step(RENDER, {"imageFilePath": startup}))


def test_what_an_import_would_replace_or_open_is_not_offered(open_office):
    replacing = step(FAVORITES, {"path": ON_SERVER, "conflictPolicy": "Overwrite"})
    assert "must be one of Error, Skip, Append, RenameNew" in refused(open_office, replacing)
    opening = step(IFC, {"method": "open", "ifcFilePath": "C:\\Statik\\Kern.ifc"})
    assert "must be one of save, merge" in refused(open_office, opening)


@pytest.mark.parametrize(
    "script", ['ch = OPEN ("text", "C:/Users/anna/geheim.txt", "")', "ch = open ! x\n (a, b, c)", 'INITADDONSCOPE "x"']
)
def test_a_script_that_opens_files_is_refused(open_office, script):
    assert "a script that opens files" in refused(open_office, scripted(script))


def test_a_script_from_an_earlier_step_is_refused(open_office):
    earlier = {"resultOf": {"commandIndex": 0, "path": "outputFolder"}}
    assert "without resultOf" in refused(open_office, publishing(), scripted(earlier))


def test_what_is_not_there_is_said_with_what_is(open_office):
    unknown = step(PUBLISH, {"publisherSetName": "Polierpläne"})
    assert f"no publisher set Polierpläne. There are: {PLANS}." in refused(open_office, unknown)
    nowhere = {"guid": "FFFFFFFF-0000-4000-8000-000000000001"}
    assert "is no hotlink" in refused(open_office, step(UPDATE, {"hotlinkNodes": [{"hotlinkNodeId": nowhere}]}))


def test_a_new_hotlink_can_be_updated_in_the_same_change(open_office):
    made = {"resultOf": {"commandIndex": 0, "path": "hotlinkNodes[0].hotlinkNodeId"}}
    linking = step(LINK, {"hotlinkNodes": [{"sourceLocation": "C:\\Module\\Bad.mod"}]})
    steps = linking, step(UPDATE, {"hotlinkNodes": [{"hotlinkNodeId": made}]})
    result = applied(open_office, *steps)
    assert (result["verified"], result["unverified"]) == (2, 0)
    assert files_of(open_office.archicad).read == ["C:\\Module\\Bad.mod"]


def test_a_read_takes_no_script_and_no_file(open_office):
    given = {"name": "library_interpret_gdl_script3_d", "params": {"script": "WHILE 1 DO\nENDWHILE"}}
    assert "put it into a library part" in open_office.workspace.error("call", given)["message"]
