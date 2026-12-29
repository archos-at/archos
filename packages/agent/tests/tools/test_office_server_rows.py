from __future__ import annotations

import pytest
from agent_testing.deep_turn import settle
from langchain_core.messages import ToolMessage

from agent.citations.citation_keys import citation_key_of_path
from agent.citations.citation_keys import parse_citation_ref
from agent.citations.registry import SourceRegistry
from agent.citations.session import reset_session_registry
from agent.citations.session import set_session_registry
from agent.common.estate_paths import MOUNT_SHELVES
from agent.common.estate_paths import OFFICE_ROOTS
from agent.common.estate_paths import SERVER_ROOT
from agent.common.estate_paths import mount_of_path
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import with_facts
from agent.core.deep.middleware.grounding import GroundingMiddleware
from agent.core.deep.middleware.grounding import _hand_over_links
from agent.knowledge import files_door
from agent.tools import measuring_rows
from agent.tools.workspace.client import ToolResult

FOLDER = "/server/Projekte/2019 Schulzubau"
LETTER = f"{FOLDER}/Schriftverkehr/Zusage.pdf"


def _row(emitted):
    return [step for step in emitted.steps if step.kind == "action"][-1]


@pytest.mark.parametrize(
    ("given", "shown"),
    [
        ({"how": "list", "path": f"{FOLDER}/"}, {"verb": "list", "target": "Projekte/2019 Schulzubau"}),
        (
            {"how": "list", "path": f"{FOLDER}/", "name_contains": "Zusage"},
            {"verb": "list", "target": "Projekte/2019 Schulzubau"},
        ),
        ({"how": "glob", "path": f"{FOLDER}/", "pattern": "*.dwg"}, {"verb": "list", "query": "*.dwg"}),
        (
            {"how": "grep", "path": f"{FOLDER}/", "pattern": "Traglast"},
            {"verb": "search", "query": "Traglast", "mode": "exact"},
        ),
        ({"how": "read", "path": LETTER}, {"verb": "read", "title": "Zusage.pdf", "target": None}),
        (
            {"how": "read", "paths": [f"{FOLDER}/{name}" for name in ("a.md", "b.pdf", "c.pdf", "d.pdf")]},
            {"verb": "read", "title": "a.md, b.pdf, c.pdf, …", "target": None},
        ),
    ],
)
def test_a_row_says_the_office_s_server_was_asked(given, shown, emitted) -> None:
    files_door.files_row(given).finish()

    row = _row(emitted)
    assert row.mount == "server"
    assert {key: getattr(row, key) for key in shown} == shown


def test_a_look_at_a_file_on_the_server_names_it_without_naming_a_document(emitted) -> None:
    measuring_rows.look_row({"document": LETTER, "page": 2}).finish()

    row = _row(emitted)
    assert (row.mount, row.title, row.target, row.pages) == ("server", "Zusage.pdf", None, "2")


async def test_what_the_door_read_on_the_server_settles_the_row_and_becomes_no_source() -> None:
    read = {"status": "ok", "counts": {"hits": 3, "documents": 2, "searched": 40}, "incomplete": True}
    result = ToolResult(text="2 files hold it.", is_error=False, records={"read": read})
    observed: dict[str, object] = {}

    text = await files_door.present_files(
        result, {"input": {"how": "grep", "path": f"{FOLDER}/", "pattern": "Traglast"}}, observed
    )

    assert text == "2 files hold it."
    assert observed["placed"] == {"incomplete": True}
    assert (observed["hits"], observed["counts"]) == (3, {"documents": 2, "searched": 40})


def test_a_path_on_the_server_is_never_the_key_of_a_filed_document() -> None:
    cited = "/server/Buero/project/Zusage.pdf"

    assert mount_of_path(cited) == "server"
    assert SERVER_ROOT not in OFFICE_ROOTS
    assert "server" not in MOUNT_SHELVES
    assert citation_key_of_path(cited) is None
    assert parse_citation_ref(f"{cited}, S. 3")[1] is None


READ_URL = "https://office.example.org/app/projects/p1/files/server/2019%20Schulzubau/Zusage.pdf?page=1"


async def _read_on_the_server() -> ToolMessage:
    result = ToolResult(text="1 file.", is_error=False, structured={"files": [{"path": LETTER, "url": READ_URL}]})
    with collecting_facts() as facts:
        await files_door.present_files(result, {"input": {"how": "read", "path": LETTER}}, {})
    return ToolMessage("1 file.", tool_call_id="c1", name="call_operation", artifact=with_facts(None, facts))


@pytest.mark.parametrize("from_a_script", [False, True])
async def test_an_answer_keeps_its_link_to_a_file_read_on_the_server(from_a_script: bool) -> None:
    message, registry = await _read_on_the_server(), SourceRegistry()
    token = set_session_registry(registry)
    try:
        if from_a_script:
            await GroundingMiddleware(frozenset()).ground_nested(message, frozenset())
        else:
            _hand_over_links([message])
    finally:
        reset_session_registry(token)
    answer = f"Die Zusage steht im [Schreiben]({READ_URL}&highlight=Traglast)."

    settled = await settle(answer, registry)

    assert settled.content == answer
    assert settled.final.rests_on_records is True
    assert settled.final.lookup_found_nothing is False


async def test_an_answer_that_opens_no_file_does_not_rest_on_one() -> None:
    settled = await settle("Die Zusage gilt.", SourceRegistry())

    assert settled.final.rests_on_records is False
