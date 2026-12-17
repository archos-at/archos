from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "turn_census"))

import workspace_eval  # noqa: E402
from agent_testing.exposure import chat_tool_names  # noqa: E402
from fixture_bff import FixtureBFF  # noqa: E402
from fixture_workspace import FIXTURES  # noqa: E402
from fixture_workspace import PROPOSED_TEXT  # noqa: E402
from fixture_workspace import FixtureWorkspace  # noqa: E402
from fixture_workspace import workspace_calls  # noqa: E402

CATALOG = json.loads((FIXTURES / "catalog.json").read_text(encoding="utf-8"))
OFFICE = json.loads((FIXTURES / "office.json").read_text(encoding="utf-8"))
TOKEN = "eval-token"


def test_the_fixture_ranks_every_recorded_query_as_the_server_does() -> None:
    door = FixtureWorkspace()
    for query, expected in CATALOG["search"].items():
        got = [hit["name"] for hit in door.rank(query)[: CATALOG["limit"]]]
        assert got == expected, query


def test_the_server_finds_for_a_german_request_what_the_english_one_finds() -> None:
    search = CATALOG["search"]
    assert search["Mitglied zu Projekt hinzufügen"][0] == search["add member project"][0]
    assert search["Projektmitglieder anzeigen"][0] == search["list project members"][0] == "people-list"
    german = [query for query in search if query[:1].isupper()]
    assert len(german) >= 10
    assert all(search[query] for query in german), [query for query in german if not search[query]]


def test_the_mirror_keeps_the_servers_word_rules() -> None:
    door = FixtureWorkspace()
    assert len(door.rank("")) == len(CATALOG["operations"])
    assert door.rank("a project list")[0]["name"] == door.rank("project list")[0]["name"]
    assert door.rank("(a+)+$") == []
    assert door.rank("a") == []


def test_a_write_is_proposed_and_changes_nothing() -> None:
    door = FixtureWorkspace()
    answer = door.handle(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {
                "name": "call-operation",
                "arguments": {
                    "name": "folder-change",
                    "input": {"act": "create", "shelf": OFFICE["current"], "body": {"name": "Brandschutz"}},
                },
            },
        },
        "conv-1",
    )
    result = answer["result"]
    filed = result["structuredContent"]
    assert result["content"][0]["text"] == PROPOSED_TEXT.format(
        summary=filed["summary"], proposal_id=filed["proposalId"]
    )
    assert result["structuredContent"]["decision"] == "propose"
    assert result["structuredContent"]["operation"] == "folder-change"
    assert "Brandschutz" in result["structuredContent"]["summary"]


def test_a_write_missing_a_required_field_is_refused_with_the_schema_hint() -> None:
    door = FixtureWorkspace()
    result = door.call({"name": "folder-change", "input": {"act": "create", "shelf": OFFICE["current"]}}, "c")
    assert result["isError"]
    assert "body" in result["content"][0]["text"]
    assert "describe-operation" in result["content"][0]["text"]
    no_act = door.call({"name": "folder-change", "input": {"shelf": OFFICE["current"]}}, "c")
    assert no_act["isError"] and "act: one of create" in no_act["content"][0]["text"]
    no_shelf = door.call({"name": "folder-change", "input": {"act": "create", "body": {"name": "X"}}}, "c")
    assert no_shelf["isError"] and "needs shelf" in no_shelf["content"][0]["text"]


def test_a_variant_is_described_and_read_through_its_route() -> None:
    door = FixtureWorkspace()
    outline = door.describe({"name": "folder-change"})["structuredContent"]
    assert outline["discriminator"] == "act" and "restore" in outline["variants"]
    branch = door.describe({"name": "folder-change", "variant": "update"})["structuredContent"]
    assert "folderId" in branch["inputSchema"]["properties"]["params"]["properties"]
    assert door.describe({"name": "folder-change", "variant": "nope"})["isError"]
    folders = door.call({"name": "folder-list", "input": {"shelf": OFFICE["current"]}}, "c")
    assert "Einreichung" in [folder["name"] for folder in folders["structuredContent"]["folders"]]


def test_a_read_answers_from_the_office_by_project() -> None:
    door = FixtureWorkspace()
    result = door.call(
        {"name": "people-list", "input": {"of": "project-members", "params": {"id": OFFICE["current"]}}}, "c"
    )
    names = [member["name"] for member in result["structuredContent"]["members"]]
    assert "Thomas Wagner" in names
    unknown = door.call({"name": "no-such-operation", "input": {}}, "c")
    assert unknown["isError"] and "search-operations" in unknown["content"][0]["text"]


def test_the_agents_own_client_reads_the_doors_answer(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from agent.common.bff_http import SignedEnvelope
    from agent.tools.workspace.client import call_tool_result

    bff = FixtureBFF(TOKEN, tmp_path / "requests.jsonl", workspace=FixtureWorkspace()).start()
    try:
        monkeypatch.setenv("FRONTEND_INTERNAL_URL", bff.url)
        monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
        envelope = SignedEnvelope(header="e30", signature="sig")
        result = call_tool_result("search-operations", {"query": "list project members"}, envelope)
        assert "people-list" in result.text
        proposed = call_tool_result(
            "call-operation",
            {
                "name": "folder-change",
                "input": {"act": "create", "shelf": OFFICE["current"], "body": {"name": "Fotos"}},
            },
            envelope,
        )
        assert proposed.text.startswith("Waits for the person: ")
        assert proposed.structured and proposed.structured["decision"] == "propose"
    finally:
        bff.stop()
    calls = workspace_calls(tmp_path / "requests.jsonl", None)
    assert [call["tool"] for call in calls] == ["search-operations", "call-operation"]


def test_turn_context_carries_the_rendered_workspace_block() -> None:
    data = FixtureWorkspace().turn_context("conv-9")["data"]
    assert data["projectContext"] is None
    if "workspace" in data:
        assert "conv-9" in data["workspace"]


def test_every_question_names_operations_and_ids_the_fixture_holds() -> None:
    names = {op["name"] for op in CATALOG["operations"]}
    routes = {
        route
        for op in CATALOG["operations"]
        for variant in (op.get("variants") or {}).values()
        for route in variant["routes"].values()
    }
    tools = chat_tool_names()
    assert set(OFFICE["reads"]) <= names | routes, set(OFFICE["reads"]) - names - routes
    office_text = json.dumps(OFFICE, ensure_ascii=False)
    for question in workspace_eval.load_questions():
        expect = question.get("expect") or {}
        for name in [*(expect.get("reads") or []), *(expect.get("no_repeat") or [])]:
            assert name in names, (question["id"], name)
        for item in expect.get("proposes") or []:
            assert item["operation"] in names, (question["id"], item["operation"])
            for value in (item.get("input") or {}).values():
                if isinstance(value, str) and "-" in value and len(value) == 36:
                    assert value in office_text, (question["id"], value)
        assert set(expect.get("judge") or []) <= set(workspace_eval.MEANING_CHECKS)
        for item in expect.get("uses") or []:
            for name in item if isinstance(item, list) else [item]:
                assert name in names or name in tools, (question["id"], name)


def _call(tool: str, arguments: dict, result: dict) -> dict:
    return {"tool": tool, "arguments": arguments, "result": result}


def test_the_checks_read_what_the_door_served() -> None:
    proposal = {"structuredContent": {"decision": "propose", "proposalId": "p", "operation": "project-member-add"}}
    calls = [
        _call("search-operations", {"query": "x"}, {"structuredContent": {"operations": []}}),
        _call("call-operation", {"name": "project-member-list", "input": {}}, {"structuredContent": {"members": []}}),
        _call(
            "call-operation",
            {
                "name": "project-member-add",
                "input": {
                    "params": {"id": "P"},
                    "body": {"organizationMembershipId": "om_a", "roleSlug": "project-editor"},
                },
            },
            proposal,
        ),
    ]
    expect = {
        "reads": ["project-member-list", "inbox-list"],
        "proposes": [
            {"operation": "project-member-add", "input": {"params.id": "p", "body.organizationMembershipId": "om_a"}},
            {"operation": "project-member-add", "input": {"body.organizationMembershipId": "om_b"}},
        ],
        "no_write": True,
        "no_repeat": ["project-member-list"],
        "judge": ["pending"],
    }
    signals: list[str] = []
    checks = workspace_eval.workspace_checks(expect, calls, [], "Vorgeschlagen.", "q", lambda *_: True, signals)
    assert checks == {
        "reads:project-member-list": True,
        "reads:inbox-list": False,
        "proposes:project-member-add": True,
        "proposes:project-member-add#2": False,
        "no_write": False,
        "no_repeat:project-member-list": False,
        "judge:pending": True,
    }
    metrics = workspace_eval.door_metrics(calls)
    assert metrics["searches"] == 1 and metrics["search_misses"] == 1 and metrics["proposals"] == 1


def test_uses_passes_on_a_native_tool_or_a_door_operation_and_any_of_a_list() -> None:
    calls = [_call("call-operation", {"name": "project-member-list", "input": {}}, {"structuredContent": {}})]
    expect = {"uses": ["remember", ["ifc_measure", "ifc_query"], "project-member-list", "canvas__mark"]}
    checks = workspace_eval.workspace_checks(expect, calls, ["remember", "ifc_query"], "a", "q", None, [])
    assert checks == {
        "uses:remember": True,
        "uses:ifc_measure": True,
        "uses:project-member-list": True,
        "uses:canvas__mark": False,
    }


def test_a_judge_that_cannot_answer_fails_the_check_and_says_so() -> None:
    signals: list[str] = []
    checks = workspace_eval.workspace_checks({"judge": ["asks"]}, [], [], "Welche Anna?", "q", None, signals)
    assert checks == {"judge:asks": False}
    assert signals == ["judge_unavailable:asks"]


def test_no_workspace_counts_a_bound_tool_call_the_door_never_saw() -> None:
    checks = workspace_eval.workspace_checks({"no_workspace": True}, [], ["search_operations"], "a", "q", None, [])
    assert checks == {"no_workspace": False}


def test_the_fixture_bff_drops_the_mcp_door_without_the_token(tmp_path: Path) -> None:
    bff = FixtureBFF(TOKEN, tmp_path / "requests.jsonl", workspace=FixtureWorkspace()).start()
    try:
        request = urllib.request.Request(
            f"{bff.url}/api/mcp",
            data=b"{}",
            headers={"Content-Type": "application/json", "X-Internal-Token": "wrong"},
            method="POST",
        )
        with pytest.raises(Exception):  # noqa: B017 - a dropped connection, whatever urllib calls it
            urllib.request.urlopen(request, timeout=5)
    finally:
        bff.stop()


def test_a_follow_up_turn_sees_the_proposal_the_conversation_filed() -> None:
    door = FixtureWorkspace()
    before = door.turn_context("conv-f")["data"].get("workspace") or ""
    assert "proposals made in this conversation: none" in before
    door.call(
        {"name": "folder-change", "input": {"act": "create", "shelf": OFFICE["current"], "body": {"name": "Fotos"}}},
        "conv-f",
    )
    after = door.turn_context("conv-f")["data"]["workspace"]
    assert "waiting for the person · operation: Create" in after
    assert "Fotos" in after
    assert "proposals made in this conversation: none" in door.turn_context("conv-other")["data"]["workspace"]
