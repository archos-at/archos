from __future__ import annotations

import json
from typing import Any

import pytest
from langchain_core.tools import StructuredTool
from pydantic import BaseModel
from pydantic import ValidationError

from agent.tools.execute import run
from agent.tools.execute import runner_client
from agent.tools.execute import tool_data
from agent.tools.execute.code_tools import CodeTools
from agent.tools.execute.code_tools import callable_tools
from agent.tools.execute.description import execute_description
from agent.tools.execute.register import ExecuteConfig
from agent.tools.execute.tool_data import ToolData
from agent.tools.execute.tool_data import keep_tool_data
from agent.tools.execute.turn_scope import describe_for_turn
from agent.tools.execute.turn_scope import in_turn_scope
from agent.tools.execute.turn_scope import offer_to_code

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


class TestCodeTools:
    async def test_a_call_hands_its_data_to_the_script_and_keeps_none_in_the_conversation(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        async def never_kept(conversation_id: str, data: ToolData) -> str:
            raise AssertionError("a call from a run must not take one of the conversation's kept results")

        monkeypatch.setattr(tool_data, "_keep", never_kept)

        async def schedule(args: dict[str, Any]) -> str:
            data = ToolData("ifc_query", "schedule", "Raumdaten", {"rooms": 3}, rows=3, provenance="declared")
            return "3 rooms." + await keep_tool_data(data)

        tools = CodeTools(
            {
                "ifc_query": StructuredTool.from_function(
                    coroutine=lambda **kwargs: schedule(kwargs), name="ifc_query", description="q", args_schema=_Query
                )
            }
        )

        answer = await tools.call("ifc_query", {"operation": "schedule"})

        assert answer["value"]["text"] == "3 rooms."
        assert answer["value"]["data"]["result"] == {"rooms": 3}
        assert answer["value"]["data"]["rows"] == 3
        assert answer["value"]["data"]["provenance"] == "declared"
        assert tools.calls == ["ifc_query"]

    async def test_a_tool_without_a_data_line_gives_null_data(self) -> None:
        tools = CodeTools({"ifc_measure": _tool("ifc_measure", "2.41 m")})
        assert await tools.call("ifc_measure", {"operation": "measure"}) == {
            "ok": True,
            "value": {"text": "2.41 m", "data": None},
        }

    async def test_refusals_come_back_as_errors_and_are_counted(self) -> None:
        tools = CodeTools(
            {"ifc_query": _tool("ifc_query", "x"), "broken": _tool("broken", RuntimeError("engine down"))},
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
            return f"Proposed — the person decides. Nothing was changed. Proposal {proposal}: Confirm {args['storey']}."

        tools = CodeTools({"workspace__call": _tool("workspace__call", propose)})
        for storey in ("EG", "OG", "EG"):
            await tools.call("workspace__call", {"operation": "bim-check-confirm", "storey": storey})

        assert tools.proposed() == [
            "proposed by this run, nothing changed until the person accepts: 2. "
            "Name every one in the answer; they are shown as cards to accept.",
            "- Confirm EG (workspace__call)",
            "- Confirm OG (workspace__call)",
        ]

    def test_execute_is_never_callable_from_a_run(self) -> None:
        assert list(callable_tools([_tool("execute", ""), _tool("ifc_query", "")])) == ["ifc_query"]
        named = [_tool("workspace__call", ""), _tool("workspace__report_missing", "")]
        assert list(callable_tools(named, ["workspace__report_missing"])) == ["workspace__call"]
        with pytest.raises(ValidationError, match="cannot call execute"):
            ExecuteConfig(tools=["ifc_query", "execute"])
        assert [str(name) for name in ExecuteConfig(tools=["ifc_query", "workspace"]).tools] == [
            "ifc_query",
            "workspace",
        ]

    def test_the_description_names_the_loaded_tools_only_when_there_are_some(self) -> None:
        assert "agent-tools" not in execute_description([])
        description = execute_description(["ifc_query", "workspace__call"])
        assert "A run may call ifc_query, workspace__call: " in description
        assert 'import tools from "agent-tools"`; `await tools.<name>(args)`' in description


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
            await on_tool_call("workspace__call", {"operation": "folder-rename"})
            return runner_client.RunResult(status="ok", value=3)

        monkeypatch.setattr(run, "run_code", run_code)
        monkeypatch.setattr(run, "in_turn_scope", lambda tools: tools)

        report = await run.execute(
            "http://code-runner:8080",
            "export default () => 3",
            tools={
                "ifc_query": _tool("ifc_query", "ok"),
                "workspace__call": _tool(
                    "workspace__call", "Proposal 6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f: Rename the folder."
                ),
            },
        )

        assert seen["tools"] == ["ifc_query", "workspace__call"]
        assert seen["answer"] == {"ok": True, "value": {"text": "ok", "data": None}}
        assert "tools called: 2 (ifc_query, workspace__call)" in report
        assert "proposed by this run, nothing changed until the person accepts: 1." in report
        assert "- Rename the folder (workspace__call)" in report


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


class TestTheTurnDecidesWhatARunMayCall:
    def test_the_description_names_only_the_callable_tools_this_turn_offers(self) -> None:
        offer_to_code(["ifc_measure", "ifc_query", "workspace__call"])
        execute = _tool("execute", "").model_copy(
            update={"description": execute_description(["ifc_measure", "ifc_query", "workspace__call"])}
        )
        turn = describe_for_turn([execute, _tool("workspace__call", "")])

        described = next(tool for tool in turn if tool.name == "execute").description
        assert "A run may call workspace__call: " in described
        assert "ifc_query" not in described
        assert "ifc_query" in execute.description

    def test_a_run_cannot_call_a_tool_the_turn_hides(self, monkeypatch: pytest.MonkeyPatch) -> None:
        from agent.core import turn_tools

        monkeypatch.setattr(turn_tools, "get_project_id_from_context", lambda: "p-1")
        turn_tools.set_project_models(frozenset())
        try:
            kept = in_turn_scope({"ifc_query": _tool("ifc_query", ""), "workspace__call": _tool("workspace__call", "")})
        finally:
            turn_tools.set_project_models(None)
        assert list(kept) == ["workspace__call"]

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
        await run.execute("http://code-runner:8080", "export default () => 1")
        await run.execute(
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
            await on_tool_call("workspace__call", {"operation": "folder-rename"})
            raise runner_client.RunnerUnavailable("the code runner could not be reached", "unreachable")

        monkeypatch.setattr(run, "run_code", run_code)
        proposal = "Proposal 6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f: Rename the folder."
        report = await run.execute(
            "http://code-runner:8080",
            "export default () => 1",
            tools={"workspace__call": _tool("workspace__call", proposal)},
        )

        assert report.startswith("The run broke off: the code runner could not be reached.")
        assert "do not repeat a write listed here" in report
        assert "- Rename the folder (workspace__call)" in report


class TestACallbackThatRaises:
    async def test_the_run_gets_a_failed_result_instead_of_waiting(self) -> None:
        async def broken(name: str, args: Any) -> dict[str, Any]:
            raise RuntimeError("store down")

        reply = await runner_client._reply_to({"id": 3, "name": "ifc_query", "args": {}}, broken)

        assert reply == {"ok": False, "error": "the call to ifc_query failed in the agent"}


class TestAReplyTheRunnerWouldRefuse:
    def test_the_cap_is_the_runners(self) -> None:
        from pathlib import Path

        limits = Path(__file__).parents[5] / "apps" / "code-runner" / "src" / "limits.js"
        assert "maxToolResultBytes: 16 * MiB," in limits.read_text()
        assert runner_client.MAX_TOOL_REPLY_BYTES == 16 * 1024 * 1024

    def test_too_much_data_is_dropped_and_the_text_kept(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(runner_client, "MAX_TOOL_REPLY_BYTES", 200)
        reply = {"ok": True, "value": {"text": "312 rooms.", "data": {"rows": "x" * 500}}}

        sent = json.loads(runner_client._tool_result(4, reply))

        assert sent == {"type": "tool_result", "id": 4, "ok": True, "value": {"text": "312 rooms.", "data": None}}

    def test_text_too_large_alone_is_refused_with_the_reason(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(runner_client, "MAX_TOOL_REPLY_BYTES", 200)
        reply = {"ok": True, "value": {"text": "ä" * 150, "data": None}}

        sent = json.loads(runner_client._tool_result(4, reply))

        assert sent["ok"] is False
        assert "Ask for less per call" in sent["error"]

    def test_a_reply_that_fits_is_sent_unchanged(self) -> None:
        reply = {"ok": True, "value": {"text": "3 rooms.", "data": {"rooms": 3}}}
        assert json.loads(runner_client._tool_result(1, reply)) == {"type": "tool_result", "id": 1, **reply}
