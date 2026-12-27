from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest
from agent_testing.code_run import run_report
from langchain_core.tools import StructuredTool
from pydantic import BaseModel

from agent.common.bff_http import SignedEnvelope
from agent.common.tool_facts import note_proposed
from agent.common.tool_facts import noted_facts
from agent.tools.execute import code_tools
from agent.tools.execute import run
from agent.tools.execute import runner_client
from agent.tools.execute.code_tools import CodeTools
from agent.tools.execute.code_tools import callable_tools
from agent.tools.execute.description import execute_description
from agent.tools.execute.turn_scope import bind_to_code
from agent.tools.execute.turn_scope import bound_to_code
from agent.tools.execute.turn_scope import in_turn_scope
from agent.tools.workspace.client import CODE_RUN_META_KEY
from agent.tools.workspace.client import RUN_ID_HEADER
from agent.tools.workspace.client import RUN_PROPOSALS_LEFT_HEADER
from agent.tools.workspace.client import request_headers
from agent.tools.workspace.client import tools_call_body

CONVERSATION = "conv-code-tools"


class _Query(BaseModel):
    operation: str
    storey: str = ""


def _tool(name: str, answer: Any) -> StructuredTool:
    async def call(**kwargs: Any) -> str:
        if isinstance(answer, Exception):
            raise answer
        return answer(kwargs) if callable(answer) else answer

    return StructuredTool.from_function(coroutine=call, name=name, description=name, args_schema=_Query)


def _renames(_args: dict[str, Any]) -> str:
    note_proposed("Rename the folder.", "6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f")
    return "x"


class TestCodeTools:
    async def test_a_call_returns_the_tool_text_and_the_data_it_names(self, monkeypatch: pytest.MonkeyPatch) -> None:
        path = "/large_tool_results/ifc_query-schedule-0a1b2c3d.json"

        async def read_scratch(_store: Any, conversation_id: str, read: str) -> bytes:
            assert (conversation_id, read) == (CONVERSATION, path)
            return json.dumps({"tool": "ifc_query", "result": {"rooms": 3}}).encode()

        async def no_store() -> None:
            return None

        monkeypatch.setattr(code_tools, "read_scratch", read_scratch)
        monkeypatch.setattr(code_tools, "get_draft_store", no_store)
        text = f'3 rooms.\nFull result (3 rooms, 0.1 KB) at {path}: read_file reads it, and execute(data=["{path}"])'

        def schedule(_args: dict[str, Any]) -> str:
            noted_facts().data_path = path
            return text

        tools = CodeTools({"ifc_query": _tool("ifc_query", schedule)}, CONVERSATION)

        answer = await tools.call("ifc_query", {"operation": "schedule"})

        assert answer == {"ok": True, "value": {"text": text, "data": {"tool": "ifc_query", "result": {"rooms": 3}}}}
        assert tools.calls == ["ifc_query"]

    async def test_a_tool_without_a_data_line_gives_null_data(self) -> None:
        tools = CodeTools({"ifc_measure": _tool("ifc_measure", "2.41 m")}, CONVERSATION)
        assert await tools.call("ifc_measure", {"operation": "measure"}) == {
            "ok": True,
            "value": {"text": "2.41 m", "data": None},
        }

    async def test_a_door_call_made_by_a_run_is_marked_as_code_mode(self) -> None:
        tools = CodeTools(
            {"call_operation": _tool("call_operation", lambda _: json.dumps(tools_call_body("call-operation", {})))},
            CONVERSATION,
        )

        answer = await tools.call("call_operation", {"operation": "document-reingest"})

        assert json.loads(answer["value"]["text"])["params"]["_meta"] == {CODE_RUN_META_KEY: True}
        assert "_meta" not in tools_call_body("call-operation", {})["params"]

    async def test_a_skill_written_with_a_retired_name_still_reaches_the_tool(self) -> None:
        tools = CodeTools({"presence": _tool("presence", "2 here")}, CONVERSATION)

        answer = await tools.call("canvas__room", {"operation": "who"})

        assert answer == {"ok": True, "value": {"text": "2 here", "data": None}}
        assert tools.calls == ["presence"]

    async def test_refusals_come_back_as_errors_and_are_counted(self) -> None:
        tools = CodeTools(
            {"ifc_query": _tool("ifc_query", "x"), "broken": _tool("broken", RuntimeError("engine down"))},
            CONVERSATION,
        )

        answers = [
            await tools.call("execute", {"code": ""}),
            await tools.call("ifc_query", ["schedule"]),
            await tools.call("ifc_query", {"storey": "EG"}),
            await tools.call("broken", {"operation": "x"}),
        ]

        assert [answer["ok"] for answer in answers] == [False] * 4
        assert answers[0]["error"] == "no tool execute in this run"
        assert "arguments must be an object" in answers[1]["error"]
        assert answers[2]["error"].startswith("invalid arguments")
        assert "engine down" in answers[3]["error"]
        assert tools.failures == 4
        assert tools.summary() == "tools called: 4 (broken, execute, ifc_query ×2, 4 refused)"

    async def test_every_proposal_a_run_made_is_listed_by_the_agent_not_the_script(self) -> None:
        first = "6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f"
        second = "0b7a9c1e-2d3f-4a5b-8c6d-7e8f9a0b1c2d"

        def propose(args: dict[str, Any]) -> str:
            proposal = first if args["storey"] == "EG" else second
            note_proposed(f"Confirm {args['storey']}.", proposal)
            return "x"

        tools = CodeTools({"call_operation": _tool("call_operation", propose)}, CONVERSATION)
        for storey in ("EG", "OG", "EG"):
            await tools.call("call_operation", {"operation": "bim-check-confirm", "storey": storey})

        assert tools.proposed() == [
            "proposed by this run, nothing changed until the person accepts: 2. "
            "Name every one in the answer; they are shown as cards to accept.",
            "- Confirm EG (call_operation)",
            "- Confirm OG (call_operation)",
        ]

    async def test_each_call_names_its_run_and_what_it_has_filed_and_a_read_in_flight_costs_nothing(self) -> None:
        proposal = "6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f"
        envelope = SignedEnvelope(header="c", signature="s")
        sent: list[str | None] = []
        runs: set[str | None] = set()
        release = asyncio.Event()

        async def call(**kwargs: Any) -> str:
            headers = request_headers(envelope)
            sent.append(headers.get(RUN_PROPOSALS_LEFT_HEADER))
            runs.add(headers.get(RUN_ID_HEADER))
            if kwargs["storey"] == "held":
                await release.wait()
                return "read"
            note_proposed("Confirm EG.", proposal)
            return "x"

        tool = StructuredTool.from_function(coroutine=call, name="call_operation", description="x", args_schema=_Query)
        tools = CodeTools({"call_operation": tool}, CONVERSATION)
        await tools.call("call_operation", {"operation": "bim-check-confirm", "storey": "EG"})
        held = asyncio.create_task(tools.call("call_operation", {"operation": "project-list", "storey": "held"}))
        await asyncio.sleep(0)
        await tools.call("call_operation", {"operation": "bim-check-confirm", "storey": "OG"})
        release.set()
        await held

        cap = code_tools.RUN_PROPOSAL_CAP
        assert sent == [str(cap), str(cap - 1), str(cap - 1)]
        assert runs == {tools.run_id}
        assert RUN_ID_HEADER not in request_headers(envelope)
        assert RUN_PROPOSALS_LEFT_HEADER not in request_headers(envelope)

    def test_execute_and_the_interactive_tools_are_never_callable_from_a_run(self) -> None:
        named = ["execute", "ask_user", "show_in_viewer", "ifc_query", "law_lookup"]
        assert sorted(callable_tools([_tool(name, "") for name in named])) == ["ifc_query", "law_lookup"]

    def test_the_description_states_the_proposals_one_run_files(self) -> None:
        description = execute_description([_tool("call_operation", "")])
        assert f"At most 50 calls per run, and {code_tools.RUN_PROPOSAL_CAP} proposals" in description

    def test_the_description_names_the_callable_tools_and_leaves_their_schemas_to_the_tool_list(self) -> None:
        assert "agent-tools" not in execute_description([])
        description = execute_description([_tool("call_operation", ""), _tool("ifc_query", "")])
        assert 'import tools from "agent-tools"' in description
        assert description.endswith("The tools a run can call: call_operation, ifc_query.")
        assert "storey" not in description and "Promise<" not in description


class TestExecuteHandsTheToolsToTheRunner:
    async def test_the_run_gets_the_tool_names_and_the_report_counts_the_calls(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from langgraph.store.memory import InMemoryStore

        from agent.tools.documents.draft_store import DraftBackend
        from nat.plugin_api import Context

        memory = InMemoryStore()

        async def backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
            return DraftBackend(store=memory, conversation_id=conversation_id)

        context = type("C", (), {"metadata": type("M", (), {"headers": {}})(), "conversation_id": CONVERSATION})()
        monkeypatch.setattr(Context, "get", staticmethod(lambda: context))
        monkeypatch.setattr(run, "get_draft_backend", backend)
        seen: dict[str, Any] = {}

        async def run_code(*args: Any, tools: Any = (), on_tool_call: Any = None, **kwargs: Any) -> Any:
            seen["tools"] = list(tools)
            seen["answer"] = await on_tool_call("ifc_query", {"operation": "schedule"})
            await on_tool_call("call_operation", {"operation": "folder-rename"})
            return runner_client.RunResult(status="ok", value=3)

        monkeypatch.setattr(run, "run_code", run_code)
        monkeypatch.setattr(run, "in_turn_scope", lambda tools: tools)

        report = await run_report(
            "http://code-runner:8080",
            "export default () => 3",
            tools={
                "ifc_query": _tool("ifc_query", "ok"),
                "call_operation": _tool("call_operation", _renames),
            },
        )

        assert seen["tools"] == ["call_operation", "ifc_query"]
        assert seen["answer"] == {"ok": True, "value": {"text": "ok", "data": None}}
        assert "tools called: 2 (call_operation, ifc_query)" in report
        assert "proposed by this run, nothing changed until the person accepts: 1." in report
        assert "- Rename the folder (call_operation)" in report


class TestRunnerSocket:
    async def test_tool_calls_are_answered_and_the_result_is_read(self) -> None:
        from websockets.asyncio.server import serve

        received: list[dict[str, Any]] = []

        async def handler(ws: Any) -> None:
            run_message = json.loads(await ws.recv())
            received.append(run_message)
            await ws.send(json.dumps({"type": "tool_call", "id": 1, "name": "ifc_query", "args": {"operation": "x"}}))
            reply = json.loads(await ws.recv())
            received.append(reply)
            body = {"status": "ok", "value": reply["value"], "stdout": "", "stderr": "", "files": [], "durationMs": 5}
            await ws.send(json.dumps({"type": "result", "status": 200, "body": body}))

        async def on_tool_call(name: str, args: Any) -> dict[str, Any]:
            return {"ok": True, "value": {"text": f"{name}:{args['operation']}", "data": None}}

        async with serve(handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            result = await runner_client.run_code(
                f"http://127.0.0.1:{port}",
                "export default () => 1",
                language="ts",
                files={},
                timeout_ms=5_000,
                tools=["ifc_query"],
                on_tool_call=on_tool_call,
            )

        assert received[0]["type"] == "run"
        assert received[0]["tools"] == ["ifc_query"]
        answered = {"text": "ifc_query:x", "data": None}
        assert received[1] == {"type": "tool_result", "id": 1, "ok": True, "value": answered}
        assert result.status == "ok"
        assert result.value == {"text": "ifc_query:x", "data": None}

    async def test_a_busy_runner_is_retried_then_reported(self, monkeypatch: pytest.MonkeyPatch) -> None:
        from websockets.asyncio.server import serve
        from websockets.http11 import Response

        monkeypatch.setattr(runner_client, "BUSY_BACKOFF_S", 0)
        attempts = 0

        def refuse(connection: Any, request: Any) -> Response:
            nonlocal attempts
            attempts += 1
            return connection.respond(503, '{"error":"busy"}')

        async def handler(ws: Any) -> None:
            raise AssertionError("never upgraded")

        async with serve(handler, "127.0.0.1", 0, process_request=refuse) as server:
            port = server.sockets[0].getsockname()[1]
            with pytest.raises(runner_client.RunnerUnavailable, match="busy"):
                await runner_client.run_code(
                    f"http://127.0.0.1:{port}",
                    "export default () => 1",
                    language="ts",
                    files={},
                    timeout_ms=5_000,
                    tools=["ifc_query"],
                    on_tool_call=lambda name, args: None,
                )

        assert attempts == runner_client.BUSY_RETRIES + 1

    async def test_a_run_whose_tool_call_took_place_is_never_started_again(self, monkeypatch) -> None:
        from websockets.asyncio.server import serve

        monkeypatch.setattr(runner_client, "BUSY_BACKOFF_S", 0)
        runs = 0
        called: list[str] = []

        async def handler(ws: Any) -> None:
            nonlocal runs
            runs += 1
            await ws.recv()
            await ws.send(json.dumps({"type": "tool_call", "id": 1, "name": "ifc_query", "args": {}}))
            await ws.recv()
            await ws.send(json.dumps({"type": "result", "status": 503, "body": {"error": "busy"}}))

        async def on_tool_call(name: str, args: Any) -> dict[str, Any]:
            called.append(name)
            return {"ok": True, "value": {"text": "written", "data": None}}

        async with serve(handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            with pytest.raises(runner_client.RunnerUnavailable, match="busy"):
                await runner_client.run_code(
                    f"http://127.0.0.1:{port}",
                    "export default () => 1",
                    language="ts",
                    files={},
                    timeout_ms=5_000,
                    tools=["ifc_query"],
                    on_tool_call=on_tool_call,
                )

        assert (runs, called) == (1, ["ifc_query"])


class TestTheTurnDecidesWhatARunMayCall:
    def test_execute_is_bound_to_every_other_chat_tool_and_names_them(self) -> None:
        tools = [_tool("execute", ""), _tool("ask_user", ""), _tool("law_lookup", ""), _tool("ifc_query", "")]

        bound = bind_to_code(tools)

        assert sorted(bound_to_code()) == ["ifc_query", "law_lookup"]
        described = next(tool for tool in bound if tool.name == "execute").description
        assert described.endswith("The tools a run can call: ifc_query, law_lookup.")
        assert "ask_user" not in described

    def test_a_run_cannot_call_a_tool_the_turn_hides(self, monkeypatch: pytest.MonkeyPatch) -> None:
        from agent.common import tool_scope
        from agent.common import turn_file_kinds

        monkeypatch.setattr(tool_scope, "get_project_id_from_context", lambda: "p-1")
        turn_file_kinds.set_stated(frozenset())
        try:
            kept = in_turn_scope(
                {
                    "bim_model_query": _tool("bim_model_query", ""),
                    "call_operation": _tool("call_operation", ""),
                }
            )
        finally:
            turn_file_kinds.set_stated(None)
        assert list(kept) == ["call_operation"]

    async def test_a_run_that_may_call_tools_gets_the_longest_time(self, monkeypatch: pytest.MonkeyPatch) -> None:
        from langgraph.store.memory import InMemoryStore

        from agent.tools.documents.draft_store import DraftBackend
        from nat.plugin_api import Context

        memory = InMemoryStore()

        async def backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
            return DraftBackend(store=memory, conversation_id=conversation_id)

        context = type("C", (), {"metadata": type("M", (), {"headers": {}})(), "conversation_id": CONVERSATION})()
        monkeypatch.setattr(Context, "get", staticmethod(lambda: context))
        monkeypatch.setattr(run, "get_draft_backend", backend)
        monkeypatch.setattr(run, "in_turn_scope", lambda tools: tools)
        timeouts: list[int] = []

        async def run_code(*args: Any, timeout_ms: int, **kwargs: Any) -> Any:
            timeouts.append(timeout_ms)
            return runner_client.RunResult(status="ok")

        monkeypatch.setattr(run, "run_code", run_code)
        await run_report("http://code-runner:8080", "export default () => 1")
        await run_report(
            "http://code-runner:8080", "export default () => 1", tools={"ifc_query": _tool("ifc_query", "")}
        )

        assert timeouts == [run.DEFAULT_TIMEOUT_S * 1000, run.TOOL_RUN_TIMEOUT_S * 1000]


class TestARunThatBreaksOff:
    async def test_the_tool_calls_it_made_are_still_reported(self, monkeypatch: pytest.MonkeyPatch) -> None:
        from langgraph.store.memory import InMemoryStore

        from agent.tools.documents.draft_store import DraftBackend
        from nat.plugin_api import Context

        memory = InMemoryStore()

        async def backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
            return DraftBackend(store=memory, conversation_id=conversation_id)

        context = type("C", (), {"metadata": type("M", (), {"headers": {}})(), "conversation_id": CONVERSATION})()
        monkeypatch.setattr(Context, "get", staticmethod(lambda: context))
        monkeypatch.setattr(run, "get_draft_backend", backend)
        monkeypatch.setattr(run, "in_turn_scope", lambda tools: tools)

        async def run_code(*args: Any, on_tool_call: Any = None, **kwargs: Any) -> Any:
            await on_tool_call("call_operation", {"operation": "folder-rename"})
            raise runner_client.RunnerUnavailable("the code runner could not be reached", "unreachable")

        monkeypatch.setattr(run, "run_code", run_code)
        report = await run_report(
            "http://code-runner:8080",
            "export default () => 1",
            tools={"call_operation": _tool("call_operation", _renames)},
        )

        assert report.startswith("The run broke off: the code runner could not be reached.")
        assert "do not repeat a write listed here" in report
        assert "- Rename the folder (call_operation)" in report


class TestACallbackThatRaises:
    async def test_the_run_gets_a_failed_result_instead_of_waiting(self) -> None:
        async def broken(name: str, args: Any) -> dict[str, Any]:
            raise RuntimeError("store down")

        reply = await runner_client._reply_to({"id": 3, "name": "ifc_query", "args": {}}, broken)

        assert reply == {"ok": False, "error": "the call to ifc_query failed in the agent"}


class TestTheReportSaysWhatARunRegistered:
    def test_a_run_whose_calls_registered_nothing_says_zero(self) -> None:
        tools = CodeTools({}, CONVERSATION)
        assert tools.cited() == []
        tools.calls.append("law_lookup")
        assert tools.cited() == ["sources this run registered: 0. Nothing it read can be cited."]
