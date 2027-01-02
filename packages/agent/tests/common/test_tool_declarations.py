from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from agent_testing.measured_child import measured_once
from agent_testing.measured_child import run_python
from declaration_inputs import declaring_files

from agent.common.tool_declaration import INDEX_PATH
from agent.common.tool_declaration import RETIRED_TOOL_NAMES
from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declared_member
from agent.common.tool_declaration import declared_tool
from agent.common.tool_declaration import declared_tools
from agent.common.tool_declaration import from_record
from agent.common.tool_declaration import model_tool_name
from agent.common.tool_declaration import to_record
from scripts.generate.tool_declarations import TS_PATH

ROOT = Path(__file__).resolve().parents[4]

_RENDER = (
    "import json, sys\n"
    "from agent.common import tool_declaration\n"
    "from scripts.generate.tool_declarations import load_declarations, render_ts\n"
    "declare, declaring = tool_declaration.declare, set()\n"
    "def recorded(declaration):\n"
    "    frame = sys._getframe(1)\n"
    "    while frame.f_code.co_name != '<module>':\n"
    "        frame = frame.f_back\n"
    "    declaring.add(frame.f_code.co_filename)\n"
    "    return declare(declaration)\n"
    "tool_declaration.declare = recorded\n"
    "declarations = load_declarations()\n"
    "index = tool_declaration.render_index(declarations)\n"
    "print(json.dumps({'index': index, 'ts': render_ts(declarations), 'declaring': sorted(declaring)}))\n"
)


def _complete() -> dict:
    return {
        "name": "dummy_tool",
        "nat_type": "dummy_tool",
        "chat": True,
        "evidence": NotASource("a dummy proves the declaration's shape"),
        "corpus": None,
        "status": "status.action.dummy",
        "step": "dummy",
        "writes_project_state": False,
        "needs": frozenset({Needs.PERSON}),
        "scripts": Scripts.NOT_CALLABLE,
        "restricted": Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "a dummy reads nothing"),
    }


@measured_once
def _rendered_in_a_clean_interpreter() -> dict[str, Any]:
    done = run_python(["-c", _RENDER], cwd=ROOT, capture_output=True, text=True, check=True, timeout=600)
    return json.loads(done.stdout.strip().splitlines()[-1])


@pytest.fixture
def rendered() -> dict[str, Any]:
    return _rendered_in_a_clean_interpreter()


def test_the_committed_index_is_what_the_tools_declare(rendered: dict[str, Any]) -> None:
    assert INDEX_PATH.read_text(encoding="utf-8") == rendered["index"], (
        f"{INDEX_PATH.relative_to(ROOT)} is stale: run `task generate` and commit it."
    )


def test_the_committed_ui_module_is_what_the_tools_declare(rendered: dict[str, Any]) -> None:
    assert TS_PATH.read_text(encoding="utf-8") == rendered["ts"], (
        f"{TS_PATH.relative_to(ROOT)} is stale: run `task generate` and commit it."
    )


def test_the_commit_hook_knows_every_file_that_declares_a_tool(rendered: dict[str, Any]) -> None:
    assert {Path(path).relative_to(ROOT).as_posix() for path in rendered["declaring"]} == declaring_files(ROOT)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("status", "draftPresented"),
        ("step", "thinking.stepName.draft"),
        ("name", "Present-Draft"),
    ],
)
def test_a_malformed_key_fails_where_it_is_written(field: str, value: str) -> None:
    with pytest.raises(ValueError):
        ToolDeclaration(**{**_complete(), field: value})


def test_a_call_is_phrased_as_a_search_or_an_action_never_both() -> None:
    with pytest.raises(ValueError, match="not both"):
        ToolDeclaration(**{**_complete(), "corpus": "documents"})


def test_a_tool_that_reports_what_it_read_names_the_test_that_proves_it() -> None:
    with pytest.raises(ValueError, match="path::test"):
        Restricted(RestrictedKind.REPORTS, "it reports, trust me")


def test_a_declaration_survives_the_index() -> None:
    group = ToolDeclaration(
        **{
            **_complete(),
            "members": (
                Member(
                    name="dummy_member",
                    status=None,
                    step="dummy",
                    writes_project_state=True,
                    scripts=Scripts.IN_THE_RUN,
                ),
            ),
        }
    )

    assert from_record(to_record(group)) == group


def test_a_member_that_returns_evidence_survives_the_index_and_one_that_does_not_writes_no_key() -> None:
    cited = Member(
        name="cited_member",
        status="status.action.dummy",
        step="dummy",
        writes_project_state=False,
        scripts=Scripts.IN_THE_RUN,
        evidence=Source(source="knowledge_layer", records=True),
    )
    plain = Member(name="plain_member", status=None, step=None, writes_project_state=False, scripts=Scripts.IN_THE_RUN)
    group = ToolDeclaration(**{**_complete(), "members": (cited, plain)})

    record = to_record(group)

    assert from_record(record) == group
    assert record["members"][0]["evidence"] == {"source": "knowledge_layer", "records": True}
    assert "evidence" not in record["members"][1]


def test_every_name_is_declared_once() -> None:
    names = [declaration.name for declaration in declared_tools()]
    members = [member.name for declaration in declared_tools() for member in declaration.members]

    assert len(names) == len(set(names))
    assert not set(names) & set(members)


def test_a_script_may_call_every_bound_tool_but_these() -> None:
    from agent.common.tool_declaration import after_the_run
    from agent.common.tool_declaration import not_script_callable

    assert not_script_callable() == {"execute", "ask_user", "write_todos", "delegate"}
    assert after_the_run() == {"present_draft"}


def test_every_retired_name_reaches_a_tool_that_is_still_declared() -> None:
    for retired, current in RETIRED_TOOL_NAMES.items():
        assert model_tool_name(retired) == current
        assert declared_tool(current) is not None or declared_member(current) is not None, retired
