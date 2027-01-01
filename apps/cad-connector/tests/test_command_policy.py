import asyncio
import json
import re
from collections.abc import AsyncIterator, Iterator, Mapping

import pytest
import pytest_asyncio

from cad_connector.command_policy import Command, Policy, command_policy, policy_under, schema_hash
from cad_connector.official_server import OfficialServer, start_official_server
from cad_connector.step_schema import requiring, resolved, withholding
from cad_connector.step_touches import OVERWRITE
from cad_connector.wire import CallFailed
from cad_simulator.schema_check import DEFINITIONS, SCHEMA_PINS, TAPIR_VERSION, available_since, input_schema

CATALOGUE = """
import json, sys
import tapir_archicad_mcp.server
from tapir_archicad_mcp.tools.tool_registry import COMMAND_REGISTRY, TOOL_DISCOVERY_CATALOG
rows = {name: [one["title"], one["description"], (COMMAND_REGISTRY[name].identity or [""])[0] == "official"]
        for name, one in TOOL_DISCOVERY_CATALOG.items()}
json.dump(rows, sys.stdout)
"""
SOUNDS_LIKE_A_PLACE = re.compile(r"path|(?<!pro)file(?!s$)|folders?$|directory|location", re.IGNORECASE)
PLACES_IN_THE_PROJECT = {
    "attributes_create_attribute_folders attributeFolders.path",
    "attributes_delete_attribute_folders attributeFolders.path",
    "attributes_get_attribute_folder_structure path",
    "attributes_move_attributes_and_folders attributeFolders.path",
    "attributes_move_attributes_and_folders targetFolder.path",
    "favorites_create_favorite folder",
    "favorites_create_favorite_folder parentPath",
    "favorites_create_favorites_from_elements favoritesFromElements.folder",
    "favorites_delete_favorite_folder path",
    "favorites_delete_favorites_with_manager favorites.folderPath",
    "favorites_get_favorite_contents folderPath",
    "favorites_import_favorites targetFolder",
    "favorites_move_favorite_folder folder",
    "favorites_move_favorite_folder targetFolder",
    "favorites_move_favorites targetPath",
    "favorites_rename_favorite_folder path",
    "ifc_set_ifc_classification_references_of_elements elementIFCClassificationReferences.location",
    "ifc_set_ifc_classification_references_of_elements elementIFCClassificationReferences.referencedSource.location",
    "project_get_hotlinks sourceLocation",
}
OLDER_TAPIR = [one for one in SCHEMA_PINS if one != TAPIR_VERSION]
REPLACES = re.compile(r"^overwrite", re.IGNORECASE)


@pytest_asyncio.fixture(loop_scope="module", scope="module")
async def server() -> AsyncIterator[OfficialServer]:
    running = await start_official_server()
    yield running
    await running.stop()


@pytest.fixture(scope="module")
def catalogue(tmp_path_factory) -> dict[str, list]:
    import os
    import subprocess
    import sys

    home = os.environ | {"HOME": str(tmp_path_factory.mktemp("home"))}
    ran = subprocess.run([sys.executable, "-c", CATALOGUE], env=home, capture_output=True, text=True, check=True)
    return json.loads(ran.stdout)


def test_the_policy_names_the_pinned_server():
    from importlib.metadata import requires

    assert command_policy().server in requires("cad-connector")


def test_every_command_of_the_server_is_classified(catalogue):
    commands = command_policy().commands
    assert sorted(catalogue.keys() - commands.keys()) == [], "commands the policy does not know"
    assert sorted(commands.keys() - catalogue.keys()) == [], "commands the server no longer has"


@pytest.mark.asyncio(loop_scope="module")
async def test_no_command_changed_since_its_review(server):
    async def moved(name: str) -> str | None:
        answer = await server.call_tool("archicad_get_command_schema", {"command_name": name})
        now, reviewed = schema_hash(answer.content["input_schema"]), command_policy().commands[name].reviewed
        return None if now == reviewed else f"{name}: review it again, then set reviewed to {now}"

    assert [one for one in await asyncio.gather(*map(moved, command_policy().commands)) if one] == []


def test_exactly_the_commands_a_batch_can_roll_back_may_change_the_model():
    changing = [one for one in command_policy().commands.values() if one.access == "change"]
    assert {one.title for one in changing if one.rehearsed} == set(DEFINITIONS["BatchCommandName"]["enum"])


def test_exactly_the_creators_of_attributes_that_can_be_deleted_again_make_something():
    making = {one.title: one.makes for one in command_policy().commands.values() if one.makes}
    assert all(title.startswith("Create") and title.endswith("s") for title in making)
    assert set(making.values()) <= set(DEFINITIONS["AttributeType"]["enum"])
    assert not any(command_policy().commands[name].rehearsed for name in named(making))


def named(titles) -> list[str]:
    return [name for name, one in command_policy().commands.items() if one.title in titles]


def test_what_runs_at_once_for_the_screen_makes_and_deletes_nothing():
    writers = re.compile(r"^(Create|Modify|Delete|Move|Import|Export|Publish|Save|Remove|Add|Insert)")
    screen = [one for one in command_policy().commands.values() if one.access == "screen"]
    assert screen
    assert [one.name for one in screen if writers.match(one.title)] == []


def fields_of(
    schema: Mapping, definitions: Mapping, path: str = "", inside: tuple = ()
) -> Iterator[tuple[str, Mapping]]:
    if (named := schema.get("$ref")) in inside:
        return
    inside, schema = (*inside, named) if named else inside, resolved(schema, definitions)
    if schema.get("not") == {}:
        return
    yield path, schema
    items = [schema["items"]] if "items" in schema else []
    for one in (*schema.get("anyOf", ()), *schema.get("oneOf", ()), *items):
        yield from fields_of(one, definitions, path, inside)
    for name, one in schema.get("properties", {}).items():
        yield from fields_of(one, definitions, f"{path}.{name}".lstrip("."), inside)


@pytest_asyncio.fixture(loop_scope="module", scope="module")
async def offered(server) -> dict[str, dict[str, list[Mapping]]]:
    """The fields that every offered command takes, as an agent sees them."""

    async def taken(command: Command) -> dict[str, list[Mapping]]:
        answer = await server.call_tool("archicad_get_command_schema", {"command_name": command.name})
        schema = withholding(answer.content["input_schema"], command.withheld)
        found: dict[str, list[Mapping]] = {}
        for path, kind in fields_of(schema["properties"].get("params", {}), schema.get("$defs", {})):
            found.setdefault(path, []).append(kind)
        return found

    commands = [one for one in command_policy().commands.values() if one.access != "refused"]
    return dict(zip((one.name for one in commands), await asyncio.gather(*map(taken, commands)), strict=True))


def is_text(kinds: list[Mapping]) -> bool:
    return any(one.get("type") == "string" and "enum" not in one for one in kinds)


def test_every_file_a_command_takes_is_told_to_the_person(offered):
    untold = {
        f"{name} {path}"
        for name, fields in offered.items()
        for path, kinds in fields.items()
        if is_text(kinds) and SOUNDS_LIKE_A_PLACE.search(path.split(".")[-1])
        if path not in command_policy().commands[name].touches
    }
    assert untold == PLACES_IN_THE_PROJECT


def test_what_reaches_a_file_waits_for_the_person_and_names_fields_there_are(offered):
    reaching = [one for one in command_policy().commands.values() if one.touches or one.presets]
    assert reaching
    assert [one.name for one in reaching if one.access != "change" or one.rehearsed or one.undo] == []
    assert [one.name for one in reaching if one.touches.keys() - offered[one.name].keys()] == []


def test_what_puts_the_model_into_a_file_runs_after_what_changes_it():
    commands = command_policy().commands.values()
    of_the_library = [one.name for one in commands if one.name.startswith("library_")]
    filing = [one for one in commands if {"writes", "publishes"} & {*one.touches.values()}]
    assert [one.name for one in filing if not one.finishes and one.name not in of_the_library] == []
    assert [one.name for one in commands if one.finishes and (one.rehearsed or one.access != "change")] == []


def test_only_an_export_whose_card_names_the_file_offers_to_replace_what_is_there(offered):
    reaching = [one for one in command_policy().commands.values() if one.touches]
    said = {one.name: [path for path in offered[one.name] if REPLACES.match(path)] for one in reaching}
    commands = command_policy().commands
    assert (offering := {name: paths for name, paths in said.items() if paths})
    assert {tuple(paths) for paths in offering.values()} == {(OVERWRITE,)}
    assert [name for name in offering if commands[name].presets.get(OVERWRITE) is not False] == []
    assert [name for name in offering if set(commands[name].touches.values()) != {"writes"}] == []
    assert [name for name in offering if not any(OVERWRITE in one for one in commands[name].described.values())] == []


def test_a_script_is_run_only_after_the_person_agreed_and_only_where_it_is_searched_for_files(offered):
    scripted = [name for name, fields in offered.items() if any(re.search("script", one, re.I) for one in fields)]
    given = [
        command_policy().commands[name]
        for name in scripted
        if any(is_text(kinds) and re.search(r"script(2D|3D)?$", path, re.I) for path, kinds in offered[name].items())
    ]
    assert given
    assert [one.name for one in given if not (one.access == "change" and one.touches)] == []
    assert [one.name for one in given if "LibraryPart" not in one.title] == []


def test_only_what_changes_the_project_says_what_undo_makes_of_it():
    told = [one for one in command_policy().commands.values() if one.undo]
    assert {one.undo for one in told} == {"restores", "fails"}
    assert {one.access for one in told} == {"change"}


def test_every_refusal_gives_a_reason():
    policy = command_policy()
    refused = [one for one in policy.commands.values() if one.access == "refused"]
    assert {one.reason for one in refused} == policy.reasons.keys()


def test_a_refusal_names_only_commands_that_are_offered():
    policy = command_policy()
    named_there = [one for reason in policy.reasons.values() for one in re.findall(r"\b[a-z]+(?:_[a-z]+)+\b", reason)]
    assert named_there
    assert [one for one in named_there if policy.commands[one].access == "refused"] == []


@pytest.mark.parametrize(
    ("name", "access", "version", "said"),
    [
        ("nothing_like_it", ("read",), 30, "not a reviewed"),
        ("app_execute_commands", ("read", "change"), 30, "runs batches"),
        ("elements_move_elements", ("read",), 30, "access change"),
        ("ifc_get_ifc_spatial_structure", ("read",), 25, "needs Archicad 28 or later; this is Archicad 25"),
        ("project_save_current_window_as_image", ("read", "screen"), 25, "access change"),
        ("mep_get_mep_preference_table_containers", ("read",), 28, "exists only up to Archicad 27"),
    ],
)
def test_a_command_off_the_list_is_refused(name, access, version, said):
    with pytest.raises(CallFailed, match=said) as refused:
        command_policy().allowed(name, access, version)
    assert refused.value.code == "refused"


def test_a_command_is_offered_only_where_it_runs():
    policy = Policy("server", {}, {"new": Command("new", "read", "New", "0" * 16, since=28)})
    assert [version for version in range(25, 31) if policy.why_not_offered("new", version) is None] == [28, 29, 30]


def test_a_read_tapir_lacks_is_offered_where_its_stand_in_runs():
    policy = Policy(
        "server",
        {},
        {
            "new": Command("new", "read", "New", "0" * 16, since=28, stand_in="old"),
            "old": Command("old", "change", "Old", "0" * 16, since=26),
        },
    )
    offered = [version for version in range(25, 31) if policy.why_not_offered("new", version) is None]
    assert offered == [26, 27, 28, 29, 30]
    assert [version for version in range(25, 31) if policy.stands_in(policy.commands["new"], version)] == [26, 27]


def test_the_view_image_is_offered_on_every_archicad_and_stood_in_for_where_tapir_lacks_it():
    policy = command_policy()
    look = policy.commands["project_get_current_view_image"]
    offered = [version for version in range(25, 31) if policy.why_not_offered(look.name, version) is None]
    assert offered == [25, 26, 27, 28, 29, 30]
    assert [version for version in range(25, 31) if policy.stands_in(look, version)] == [25, 26, 27, 28, 29]


def of_tapir(version: str) -> list[Command]:
    offered = [one for one in policy_under(version).commands.values() if one.access != "refused" and not one.official]
    return [one for one in offered if one.name != "elements_query"]


@pytest.mark.parametrize("tapir", SCHEMA_PINS)
def test_a_command_is_offered_only_where_the_installed_tapir_has_it(tapir):
    offered = {one.title: one for one in of_tapir(tapir)}
    had = {title: available_since(title, tapir) for title in offered}
    assert {title for title, one in offered.items() if one.needs_tapir} == {
        one for one, since in had.items() if not since
    }
    early = {title: one.since for title, one in offered.items() if had[title] and one.since < had[title]}
    assert early == {}


@pytest.mark.parametrize("tapir", OLDER_TAPIR)
@pytest.mark.asyncio(loop_scope="module")
async def test_an_older_tapir_is_offered_only_what_it_takes(server, tapir):
    """An older Tapir would ignore a field it does not know, a dry run above all, and change the model."""

    async def untaken(command: Command) -> list[str]:
        answer = await server.call_tool("archicad_get_command_schema", {"command_name": command.name})
        whole = requiring(withholding(answer.content["input_schema"], command.withheld), command.needs)
        offered = shape_of(whole["properties"].get("params", {}), whole.get("$defs", {}))
        assert not filled_in_though_withheld(answer.content["input_schema"], command)
        published = input_schema(command.title, tapir)
        return [f"{command.name} {one}" for one in untold(offered, shape_of(published, published["$defs"]))]

    found = await asyncio.gather(*(untaken(one) for one in of_tapir(tapir) if not one.needs_tapir))
    assert [one for some in found for one in some] == []


def shape_of(schema: Mapping, definitions: Mapping) -> dict[str, tuple[set, set]]:
    """The choices of each field, and the fields that are always sent with it: the server fills in a default."""
    found: dict[str, tuple[set, set]] = {}
    for path, kind in fields_of(schema, definitions):
        choices, required = found.setdefault(path, (set(), set()))
        choices.update(kind.get("enum", ()))
        filled = [name for name, one in kind.get("properties", {}).items() if one.get("default") is not None]
        required.update(kind.get("required", ()), filled)
    return found


def filled_in_though_withheld(schema: Mapping, command: Command) -> list[str]:
    kinds = {kind: schema["$defs"][kind].get("properties", {}) for kind in command.withheld}
    given = [(kind, name) for kind, names in command.withheld.items() for name in names if name in kinds[kind]]
    return [f"{kind}.{name}" for kind, name in given if kinds[kind][name].get("default") is not None]


def untold(offered: Mapping, taken: Mapping) -> Iterator[str]:
    for path, (choices, required) in offered.items():
        if path not in taken:
            yield f"{path}: not taken"
            continue
        if taken[path][0] and choices - taken[path][0]:
            yield f"{path}: choices {sorted(choices - taken[path][0])}"
        if taken[path][1] - required:
            yield f"{path}: requires {sorted(taken[path][1] - required)}"


def test_a_command_the_installed_tapir_lacks_names_the_one_that_has_it():
    with pytest.raises(CallFailed, match="needs Tapir 3.2.0 or later; Tapir 3.1.0 is installed"):
        policy_under("3.1.0").allowed("elements_create_wall_ends", ("change",), 30)
    for tapir in ("3.2.0", "3.2.1", "3.10.0"):
        assert policy_under(tapir).allowed("elements_create_wall_ends", ("change",), 30)
