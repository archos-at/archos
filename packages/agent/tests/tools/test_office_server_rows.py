from __future__ import annotations

import pytest

from agent.citations.citation_keys import citation_key_of_path
from agent.citations.citation_keys import parse_citation_ref
from agent.common.estate_paths import MOUNT_SHELVES
from agent.common.estate_paths import OFFICE_ROOTS
from agent.common.estate_paths import SERVER_ROOT
from agent.common.estate_paths import mount_of_path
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
