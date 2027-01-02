import re

import pytest
from multiconn_archicad.dicts.official import commands as of_archicad
from multiconn_archicad.dicts.tapir import commands as of_tapir
from pydantic import TypeAdapter

from cad_connector.command_answers import _paths, answer_paths
from cad_connector.command_policy import command_policy
from cad_connector.standing_settings import COUNTERPARTS, NAVIGATOR, RENAMINGS
from cad_simulator.layouts import layout_book
from change_requests import change
from test_general_steps_end_to_end import facts, previewed, step

NOTE = "Die Einstellung ändert sich."
LAYOUT = next(guid for guid, one in layout_book().items() if not one.reserved_by_another)


@pytest.fixture
def open_office(shared_office):
    archicad = shared_office.archicad
    yield shared_office
    for one in (archicad.story_changes, archicad.layout_changes, archicad.view_settings, archicad.project_notes):
        one.clear()


def params_of(title: str) -> tuple[str, ...]:
    typed = getattr(of_tapir, f"{title}Parameters", None) or getattr(of_archicad, f"{title}Parameters")
    schema = TypeAdapter(typed).json_schema()
    return tuple(_paths(schema, "", schema.get("$defs", {}), ()))


def under(paths: tuple[str, ...], *parts: str) -> set[str]:
    within = ".".join(filter(None, parts))
    return {re.split(r"[.\[]", one[len(within) :].lstrip("."))[0] for one in paths if one.startswith(within)}


def listed(name: str) -> str:
    return f"{name}[0]" if name else ""


@pytest.mark.parametrize("title", COUNTERPARTS)
def test_archicad_reads_what_the_command_sets_under_the_names_the_table_gives(title):
    way, policy = COUNTERPARTS[title], command_policy()
    read = policy.commands[way.read]
    assert read.access == "read"
    assert title in {one.title for one in policy.commands.values() if one.access == "change"}
    wanted, answer = params_of(title), answer_paths(read.title, read.official)
    assert under(wanted, listed(way.wanted)) >= {one for one in way.key.split("|") if one}
    if way.read == NAVIGATOR:
        assert under(answer, "navigatorItemTree") >= {*way.same.values(), "navigatorItemId", "name", "type"}
        return
    set_here = under(wanted, listed(way.wanted), way.fields) - set(way.key.split("|"))
    there = under(answer, listed(way.found), way.found_fields)
    assert there >= {one for one in (way.found_key, *way.same.values()) if one}
    assert way.name in ("", NAVIGATOR) or way.name in there
    assert {way.same.get(one, one) for one in set_here} & there


@pytest.mark.parametrize("title", RENAMINGS)
def test_a_renaming_names_the_old_name_beside_the_new_one(title):
    way = RENAMINGS[title]
    assert under(params_of(title), listed(way.wanted)) >= {way.old, way.new}


@pytest.mark.e2e
def test_a_story_shows_what_it_was_and_is_read_back(open_office):
    lower = step("project_modify_story", {"storyIndex": 1, "name": "Obergeschoss neu", "height": 2.8}, NOTE)
    found, wanted = previewed(open_office, lower)
    (renamed, lowered) = found["changes"]
    assert (renamed["type"], renamed["field"], renamed["after"]) == ("Story", "name", "Obergeschoss neu")
    assert (lowered["elementId"], lowered["before"], lowered["after"]) == (renamed["before"], 3.0, 2.8)
    assert (found["elements"], found["rehearsed"]) == (1, False)
    result = open_office.workspace.result("apply", wanted)
    assert (result["verified"], result["unverified"], result["confirmedElements"]) == (2, 0, 1)
    assert "answered" not in result


@pytest.mark.e2e
def test_what_archicad_did_not_take_over_is_said_with_what_it_says_instead(open_office):
    found, wanted = previewed(open_office, step("project_set_project_notes", {"client": "Bauherr A"}, NOTE))
    assert facts(found["changes"]) == [("modify", "client", "", "Bauherr A")]
    open_office.archicad.project_notes = Stubborn(client="")
    result = open_office.workspace.result("apply", wanted)
    (missing,) = result["notConfirmed"]
    assert (result["verified"], missing["field"], missing["found"]) == (0, "client", "")


class Stubborn(dict):
    def __ior__(self, other):
        return self


@pytest.mark.e2e
def test_a_setting_changed_since_the_preview_is_not_overwritten(open_office):
    _, wanted = previewed(open_office, step("project_set_project_notes", {"client": "Bauherr A"}, NOTE))
    open_office.archicad.project_notes["client"] = "Bauherr B"
    error = open_office.workspace.error("apply", wanted)
    assert error["code"] == "drift"
    assert "client" in error["message"]


@pytest.mark.e2e
def test_a_layout_is_named_and_only_what_differs_is_listed(open_office):
    larger = {"layoutDatabaseId": {"guid": LAYOUT}, "horizontalSize": 1189, "verticalSize": 594}
    found, _ = previewed(open_office, step("navigator_set_layout_settings", {"layoutsData": [larger]}, NOTE))
    (row,) = found["changes"]
    assert (row["type"], row["elementId"]) == ("Layout", layout_book()[LAYOUT].name)
    assert (row["field"], row["before"], row["after"]) == ("horizontalSize", 841, 1189)


@pytest.mark.e2e
def test_what_the_read_cannot_name_keeps_the_sentence_beside_the_values(open_office):
    settings = {"layerCombination": "Möblierung", "renovationFilterGuid": {"guid": LAYOUT}}
    item = {"navigatorItemId": {"guid": LAYOUT}, "viewSettings": settings}
    wanted = {"navigatorItemIdsWithViewSettings": [item]}
    found, _ = previewed(open_office, step("navigator_set_view_settings", wanted, NOTE))
    assert facts(found["changes"]) == [
        ("modify", "layerCombination", "Grundrisse", "Möblierung"),
        ("modify", NOTE, None, None),
    ]


@pytest.mark.e2e
def test_a_setting_that_stands_already_changes_nothing(open_office):
    found = open_office.workspace.result(
        "rehearse", change(steps=(step("project_set_project_notes", {"client": ""}, NOTE),))
    )
    assert found["changes"] == []


@pytest.mark.e2e
def test_a_renaming_shows_both_names(open_office):
    renames = {"renames": [{"oldName": "Außenwand alt", "newName": "Außenwand 38"}]}
    found, _ = previewed(open_office, step("favorites_rename_favorites", renames, NOTE))
    assert facts(found["changes"]) == [("modify", "name", "Außenwand alt", "Außenwand 38")]
