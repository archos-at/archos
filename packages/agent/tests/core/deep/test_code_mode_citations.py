from __future__ import annotations

import json
from typing import Any

import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.deep_turn import run_deep_turn
from agent_testing.deep_turn import tool_call
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain.agents.middleware import ToolErrorMiddleware
from langchain_core.callbacks import AsyncCallbackHandler
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.store.memory import InMemoryStore

from agent.common.action_rows import ActionRow
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.common.licensed_text import LicenceTerms
from agent.common.tool_facts import note_evidence
from agent.common.workspace_records import FAILURE_SAID
from agent.core.deep.middleware.guards import _tool_error
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.execute import run
from agent.tools.execute import runner_client
from nat.plugin_api import Context

CONVERSATION = "conv-code-mode"

LAWS = {
    "Wien": ("Bauordnung für Wien, § 106", "§ 106. Die Fluchtweglänge darf höchstens 40 m betragen."),
    "Steiermark": ("Steiermärkisches Baugesetz, § 30", "§ 30. Die Fluchtweglänge darf höchstens 35 m betragen."),
}

LICENSED = "4.3 Brüstungen. Die Höhe von Absturzsicherungen beträgt mindestens 100 cm über der Standfläche."


def _hit(key: str, body: str, *, licence: LicenceTerms | None = None) -> GroundingHit:
    work, locus = key.split(", ")
    return GroundingHit(
        citation_key=key,
        file_name=f"{work}.pdf",
        page=1,
        shelf="base",
        collection="ris/LrKons",
        doc_class=None,
        display_title=work,
        folder_path=None,
        clause=locus,
        score=1.0,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=body,
        licence=licence,
    )


def _block(hit: GroundingHit, name: str) -> str:
    return render_grounding_block(
        GroundingBlock(preamble="Found 1 result.", degraded_banner="", hits=(hit,), lanes=(), tool=name)
    )


@tool(description="Look up a provision of building law.")
def law_lookup(question: str, jurisdiction: str = "") -> str:
    key, body = LAWS[jurisdiction]
    return _block(_hit(key, body), "law_lookup")


@tool(description="Search the office's norms.")
def knowledge_search(query: str) -> str:
    terms = LicenceTerms(licence_class="licensed", quote_max_chars=120, ai_processing=True)
    return _block(_hit("oenorm_b_1600.pdf, 4.3", LICENSED, licence=terms), "knowledge_search")


@tool(description="Always fails.")
def broken(question: str) -> str:
    raise RuntimeError("the index is down")


SEEN: dict[str, Any] = {}


async def _program(*args: Any, on_tool_call: Any = None, **kwargs: Any) -> runner_client.RunResult:
    answers = {
        state: await on_tool_call("law_lookup", {"question": "Fluchtweglänge", "jurisdiction": state}) for state in LAWS
    }
    SEEN["answers"] = answers
    SEEN["licensed"] = await on_tool_call("knowledge_search", {"query": "Brüstung"})
    SEEN["broken"] = await on_tool_call("broken", {"question": "x"})
    value = {state: answer["value"]["text"] if answer["ok"] else answer["error"] for state, answer in answers.items()}
    return runner_client.RunResult(status="ok", value=value, stdout="compared 2 states\n")


@tool(description="Run a program.")
async def execute(code: str) -> str:
    return await run.execute_or_raise(
        "http://code-runner:8080",
        code,
        tools={"law_lookup": law_lookup, "knowledge_search": knowledge_search, "broken": broken},
    )


@pytest.fixture(autouse=True)
def _wired(monkeypatch: pytest.MonkeyPatch):
    memory = InMemoryStore()

    async def backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=memory, conversation_id=conversation_id)

    context = type("C", (), {"metadata": type("M", (), {"headers": {}})(), "conversation_id": CONVERSATION})()
    monkeypatch.setattr(Context, "get", staticmethod(lambda: context))
    monkeypatch.setattr(run, "get_draft_backend", backend)
    monkeypatch.setattr(run, "run_code", _program)
    monkeypatch.setattr(run, "in_turn_scope", lambda tools: tools)
    reset_registry()
    populate_from_config(
        [
            {"id": "law", "name": "Rechtsinformation", "description": "Law.", "tools": ["law_lookup", "broken"]},
            {"id": "office", "name": "Büroablage", "description": "Norms.", "tools": ["knowledge_search"]},
        ]
    )
    SEEN.clear()
    yield
    reset_registry()


ANSWER = (
    "In Wien darf der Fluchtweg höchstens 40 m lang sein [1], in der Steiermark höchstens 35 m [2].\n\n"
    "**Quellen:**\n- [1] Bauordnung für Wien, § 106\n- [2] Steiermärkisches Baugesetz, § 30"
)


async def _turn(callbacks: list[Any] | None = None, outer: tuple[Any, ...] = (), answer: str = ANSWER):
    return await run_deep_turn(
        [tool_call("execute", {"code": "export default async () => {}"}), AIMessage(answer)],
        [execute, law_lookup, knowledge_search, broken],
        outer=outer,
        licensed_text=True,
        callbacks=callbacks or [],
    )


class _Spans(AsyncCallbackHandler):
    def __init__(self) -> None:
        self.tools: list[tuple[str, Any, Any, str]] = []
        self.errors: list[Any] = []

    async def on_tool_start(self, serialized, input_str, *, run_id, parent_run_id=None, **kwargs) -> None:
        self.tools.append((serialized.get("name"), run_id, parent_run_id, input_str))

    async def on_tool_error(self, error, *, run_id, parent_run_id=None, **kwargs) -> None:
        self.errors.append(run_id)


async def test_a_program_s_two_look_ups_are_cited_and_verified_as_direct_calls_would_be():
    turn = await _turn()

    cited = [source["citation_key"] for source in turn.answer_result["verified_sources"]]
    assert cited == ["Bauordnung für Wien, § 106", "Steiermärkisches Baugesetz, § 30"]
    assert turn.answer_result["answer_citation_grounded"] is True
    assert "[1]" in turn.answer_result["content"] and "[2]" in turn.answer_result["content"]


async def test_a_program_s_look_ups_cited_by_the_ids_its_report_lists_bind_those_passages():
    turn = await _turn(answer="In Wien höchstens 40 m [S1], in der Steiermark höchstens 35 m [S2].")

    cited = [(source["number"], source["citation_key"]) for source in turn.answer_result["verified_sources"]]
    assert cited == [(1, "Bauordnung für Wien, § 106"), (2, "Steiermärkisches Baugesetz, § 30")]
    assert "[S1]" not in turn.answer_result["content"] and "40 m [1]" in turn.answer_result["content"]


async def test_the_model_sees_the_value_the_logs_and_the_ids_to_cite_not_each_call():
    turn = await _turn()

    (report,) = [m for m in turn.messages if isinstance(m, ToolMessage) and m.name == "execute"]
    assert "value: " in report.content and "stdout:\ncompared 2 states" in report.content
    assert "sources this run registered: 3." in report.content
    assert "- [S1] Bauordnung für Wien, § 106" in report.content
    assert "- [S2] Steiermärkisches Baugesetz, § 30" in report.content
    assert [m.name for m in turn.messages if isinstance(m, ToolMessage)] == ["execute"]


async def test_licensed_text_reaches_the_script_only_as_its_reference():
    await _turn()

    licensed = SEEN["licensed"]["value"]["text"]
    assert "⟦licensed:" in licensed
    assert LICENSED not in json.dumps(SEEN, ensure_ascii=False)


async def test_a_failing_call_comes_back_to_the_script_as_an_error_and_to_the_model_in_the_report():
    turn = await _turn()

    assert SEEN["broken"] == {"ok": False, "error": "the tool failed: the index is down"}
    (report,) = [m for m in turn.messages if isinstance(m, ToolMessage) and m.name == "execute"]
    assert "- broken: the tool failed: the index is down" in report.content
    assert turn.answer_result["verified_sources"]


async def test_a_switched_off_source_is_refused_inside_a_program_as_it_is_outside():
    model = ScriptedChatModel(
        script=[batch(call("execute", "e", code="export default async () => {}")), AIMessage(ANSWER)]
    )
    rounds = DeepRounds(model, [execute, law_lookup, knowledge_search, broken])

    run_ = await rounds.turn(disabled={"law"})

    assert SEEN["answers"]["Wien"]["ok"] is False
    assert "switched off" in SEEN["answers"]["Wien"]["error"]
    assert "switched off" in run_.answer_for("e")


async def test_every_call_a_program_makes_is_a_child_span_of_the_run_with_its_arguments():
    spans = _Spans()

    await _turn([spans])

    (run_id,) = [run for name, run, _, _ in spans.tools if name == "execute"]
    nested = [(name, args) for name, _, parent, args in spans.tools if parent == run_id]
    assert [name for name, _ in nested] == ["law_lookup", "law_lookup", "knowledge_search", "broken"]
    assert "Steiermark" in nested[1][1]


async def _failing_program(*args: Any, on_tool_call: Any = None, **kwargs: Any) -> runner_client.RunResult:
    for state in LAWS:
        await on_tool_call("law_lookup", {"question": "Fluchtweglänge", "jurisdiction": state})
    stderr = 'Error: This run cannot call "read_file".'
    return runner_client.RunResult(status="error", value=None, stderr=stderr)


async def test_a_failed_run_is_an_error_to_the_model_and_the_trace_and_its_look_ups_still_count(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(run, "run_code", _failing_program)
    spans = _Spans()

    turn = await _turn([spans], outer=(ToolErrorMiddleware(on_error=_tool_error),))

    (report,) = [m for m in turn.messages if isinstance(m, ToolMessage) and m.name == "execute"]
    assert report.status == "error"
    assert report.content.startswith("status: error"), "the model reads the report itself, not a wrapped error"
    assert 'This run cannot call "read_file".' in report.content
    assert "sources this run registered: 2." in report.content
    (run_id,) = [run_ for name, run_, _, _ in spans.tools if name == "execute"]
    assert spans.errors == [run_id], "the execute span is marked as an error"
    cited = [source["citation_key"] for source in turn.answer_result["verified_sources"]]
    assert cited == ["Bauordnung für Wien, § 106", "Steiermärkisches Baugesetz, § 30"]


@tool(description="Run one operation of the workspace.")
def call_operation(name: str, input: dict[str, Any]) -> str:  # noqa: A002 - the door's own argument name
    if "projectId" not in input and name == "issue-get":
        ActionRow("workspace", target=name).finish("error", failure="misfit")
        return "Not run: issue-get needs a projectId."
    note_evidence('{"items": []}')
    return "Nothing here."


async def _asking_program(*args: Any, on_tool_call: Any = None, **kwargs: Any) -> runner_client.RunResult:
    await on_tool_call("call_operation", {"name": "inbox-get", "input": {"filter": "requests"}})
    await on_tool_call("call_operation", {"name": "issue-get", "input": {"assignee": "me"}})
    return runner_client.RunResult(status="ok", value="read")


@tool("execute", description="Run a program.")
async def execute_in_the_workspace(code: str) -> str:
    return await run.execute_or_raise("http://code-runner:8080", code, tools={"call_operation": call_operation})


async def test_the_answer_check_knows_what_a_program_read_and_which_of_its_calls_did_not_run(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(run, "run_code", _asking_program)

    turn = await run_deep_turn(
        [tool_call("execute", {"code": "export default async () => {}"}), AIMessage("Bei Ihnen ist nichts offen.")],
        [execute_in_the_workspace, call_operation],
    )

    evidence = turn.answer_result["evidence"]
    assert list(evidence["records"]) == ['inbox-get (read): {"filter": "requests"} -> {"items": []}']
    assert list(evidence["refused_calls"]) == [f'issue-get: {{"assignee": "me"}} -> {FAILURE_SAID["misfit"]}']
