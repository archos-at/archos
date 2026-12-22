import asyncio
import re
from collections.abc import AsyncIterator

import pytest
import pytest_asyncio

from cad_connector import drawing_run
from cad_connector.command_policy import Command, Policy, command_policy, schema_hash
from cad_connector.official_server import OfficialServer, start_official_server
from cad_connector.wire import CallFailed
from cad_simulator.schema_check import DEFINITIONS
from drawing_requests import UNREHEARSED

CATALOGUE = """
import json, sys
import tapir_archicad_mcp.server
from tapir_archicad_mcp.tools.tool_registry import TOOL_CALLABLE_REGISTRY, TOOL_DISCOVERY_CATALOG
rows = {name: [one["title"], one["description"], TOOL_CALLABLE_REGISTRY[name].pagination_field]
        for name, one in TOOL_DISCOVERY_CATALOG.items()}
json.dump(rows, sys.stdout)
"""
SINCE = (
    r"Available from Archicad (\d\d)",
    r"Needs Archicad (\d\d) or later",
    r"(?:the command r|R)equires Archicad (\d\d) or later",
    r"Only for Archicad (\d\d)",
)


@pytest_asyncio.fixture(loop_scope="module", scope="module")
async def server() -> AsyncIterator[OfficialServer]:
    running = await start_official_server()
    yield running
    await running.stop()


@pytest.fixture(scope="module")
def catalogue(tmp_path_factory) -> dict[str, list]:
    import json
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


def test_titles_pages_and_versions_are_the_server_s(catalogue):
    wrong = []
    for name, command in command_policy().commands.items():
        title, description, pages = catalogue[name]
        since = next((int(found[1]) for one in SINCE if (found := re.search(one, description))), 25)
        if (command.title, command.pages) != (title, pages):
            wrong.append(name)
        if command.access != "refused" and command.since != since:
            wrong.append(f"{name}: since {since}")
    assert wrong == []


def test_exactly_the_commands_a_batch_can_roll_back_may_change_the_model():
    changing = [one for one in command_policy().commands.values() if one.access == "change"]
    assert {one.title for one in changing if one.rehearsed} == set(DEFINITIONS["BatchCommandName"]["enum"])


def test_exactly_the_drawing_changes_are_written_without_a_rehearsal():
    unrehearsed = {one.name for one in command_policy().commands.values() if not one.rehearsed}
    assert unrehearsed == UNREHEARSED == drawing_run.CHANGES.keys()
    assert all(command_policy().commands[one].access == "change" for one in unrehearsed)


def test_no_readable_command_sounds_like_a_writer():
    writers = re.compile(
        r"^(Create|Modify|Delete|Set|Change|Move|Save|Open|Close|Publish|Run|Execute|Import|Export|Print|Reserve"
        r"|Release|Send|Receive|Zoom|Highlight|Select|Deselect|Undo|Redo|Update|Add|Remove|Load|Reload|Capture)"
    )
    readable = [one for one in command_policy().commands.values() if one.access == "read"]
    assert [one.name for one in readable if writers.match(one.title.removeprefix("API."))] == []


def test_every_refusal_gives_a_reason():
    policy = command_policy()
    refused = [one for one in policy.commands.values() if one.access == "refused"]
    assert [one.name for one in refused if one.reason not in policy.reasons] == []


@pytest.mark.parametrize(
    ("name", "access", "version", "said"),
    [
        ("nothing_like_it", ("read",), 30, "not a reviewed"),
        ("app_execute_commands", ("read", "change"), 30, "runs batches"),
        ("elements_move_elements", ("read",), 30, "access change"),
        ("project_get_current_view_image", ("read",), 25, "needs Archicad 30 or later; this is Archicad 25"),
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
