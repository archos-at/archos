from __future__ import annotations

import base64
import json
from typing import Any

import httpx
import pytest
from langgraph.store.memory import InMemoryStore

from agent.tools.bim import register as query_register
from agent.tools.documents import draft_store
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.scratch import LARGE_RESULTS_ROOT
from agent.tools.documents.scratch import read_scratch
from agent.tools.documents.scratch import write_scratch
from agent.tools.execute import run
from agent.tools.execute import runner_client
from agent.tools.workspace import presenters as workspace_presenters
from agent.tools.workspace import register as workspace_register
from agent.tools.workspace.client import ToolResult

CONVERSATION = "conv-offload-1"
RUNNER = "http://code-runner:8080"


class _Context:
    def __init__(self, conversation_id: str | None) -> None:
        self.metadata = type("M", (), {"headers": {}})()
        self.conversation_id = conversation_id


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> InMemoryStore:
    from nat.plugin_api import Context

    memory = InMemoryStore()

    async def _store(dsn: str | None = None) -> InMemoryStore:
        return memory

    async def _backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=memory, conversation_id=conversation_id)

    monkeypatch.setattr(draft_store, "get_draft_store", _store)
    monkeypatch.setattr(run, "get_draft_store", _store)
    monkeypatch.setattr(run, "get_draft_backend", _backend)
    monkeypatch.setattr(Context, "get", staticmethod(lambda: _Context(CONVERSATION)))
    monkeypatch.setattr(query_register, "get_organization_id_from_context", lambda: "org-1")
    monkeypatch.setattr(query_register, "get_project_id_from_context", lambda: "proj-1")
    monkeypatch.setattr(
        query_register, "get_request_envelope_from_context", lambda: ("envelope-header", "envelope-sig")
    )
    return memory


def _runner(monkeypatch: pytest.MonkeyPatch, seen: list[dict]) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        return httpx.Response(
            200, json={"status": "ok", "value": 1, "stdout": "", "stderr": "", "files": [], "durationMs": 9}
        )

    real = httpx.AsyncClient
    monkeypatch.setattr(
        runner_client.httpx, "AsyncClient", lambda **kwargs: real(transport=httpx.MockTransport(handler), **kwargs)
    )


def _sent(body: dict) -> dict[str, bytes]:
    return {entry["path"]: base64.b64decode(entry["base64"]) for entry in body["files"]}


def _workspace_answers(monkeypatch: pytest.MonkeyPatch, structured: dict[str, Any]) -> None:
    monkeypatch.setattr(workspace_register, "_envelope", lambda: object())
    monkeypatch.setattr(
        workspace_register,
        "call_tool_result",
        lambda *_, **__: ToolResult(text="3 Projekte", structured=structured, is_error=False),
    )
    monkeypatch.setattr(workspace_presenters, "_record_read", lambda *_: None)


def _path_in(text: str) -> str:
    return next(word for word in text.split() if word.startswith(LARGE_RESULTS_ROOT)).rstrip(":")


async def test_any_workspace_read_lands_in_scratch_whole_and_names_its_path(store, monkeypatch):
    projects = {"projects": [{"id": f"p{n}", "name": f"Projekt {n}"} for n in range(3)]}
    _workspace_answers(monkeypatch, projects)

    text = await workspace_register.run_workspace("call", {"name": "project-list", "input": {}})

    path = _path_in(text)
    assert path.startswith(f"{LARGE_RESULTS_ROOT}workspace-project-list-") and path.endswith(".json")
    assert f'execute(data=["{path}"])' in text and "r1" not in text
    stored = json.loads(await read_scratch(store, CONVERSATION, path))
    assert stored["result"] == projects and stored["operation"] == "project-list"


async def test_an_ifc_query_is_kept_in_scratch(store, monkeypatch):
    result = {"resolved": True, "op": "schedule", "model": {"filename": "Wohnbau.ifc"}, "schedule": {"storeys": []}}
    monkeypatch.setattr(query_register, "run_bim_query", lambda **_: result)

    answer = await query_register._query(query_register.IfcQueryInput(operation="schedule"), 25)

    path = _path_in(answer.splitlines()[-1])
    assert json.loads(await read_scratch(store, CONVERSATION, path))["result"] == result


async def test_execute_stages_an_offloaded_result_into_in(store, monkeypatch):
    seen: list[dict] = []
    _runner(monkeypatch, seen)
    path = f"{LARGE_RESULTS_ROOT}call_abc123"
    await write_scratch(store, CONVERSATION, path, '{"rows": [1, 2, 3]}')

    report = await run.execute(RUNNER, "export default () => 1", data=[path])

    [body] = seen
    assert _sent(body)["/workspace/in/call_abc123"] == b'{"rows": [1, 2, 3]}'
    assert f"data read: {path} at /workspace/in/call_abc123" in report


async def test_execute_refuses_a_path_this_conversation_does_not_hold(store, monkeypatch):
    seen: list[dict] = []
    _runner(monkeypatch, seen)
    other = InMemoryStore()
    await write_scratch(other, "conv-other", f"{LARGE_RESULTS_ROOT}call_x", "{}")

    report = await run.execute(RUNNER, "export default () => 1", data=[f"{LARGE_RESULTS_ROOT}call_x"])

    assert seen == []
    assert report.startswith("Nothing was run. No result at /large_tool_results/call_x")


async def test_erasing_a_conversation_erases_its_offloaded_results_and_history(store):
    from agent.tools.execute.tool_data import delete_conversation_tool_data

    await write_scratch(store, CONVERSATION, f"{LARGE_RESULTS_ROOT}call_1", "{}")
    await write_scratch(store, CONVERSATION, "/conversation_history/session.md", "earlier")
    await write_scratch(store, "conv-kept", f"{LARGE_RESULTS_ROOT}call_1", "{}")

    await delete_conversation_tool_data(CONVERSATION)

    assert await read_scratch(store, CONVERSATION, f"{LARGE_RESULTS_ROOT}call_1") is None
    assert await read_scratch(store, CONVERSATION, "/conversation_history/session.md") is None
    assert await read_scratch(store, "conv-kept", f"{LARGE_RESULTS_ROOT}call_1") == b"{}"


async def test_a_result_written_while_the_conversation_is_erased_does_not_survive(store, monkeypatch):
    from agent.tools.execute import tool_data

    original = InMemoryStore.aput

    async def _erased_meanwhile(self, namespace, key, value, *args, **kwargs):
        await original(self, namespace, key, value, *args, **kwargs)
        if namespace[-1] == LARGE_RESULTS_ROOT.strip("/"):
            await original(self, tool_data.data_namespace(CONVERSATION), tool_data.ERASED_KEY, {"erased": True})

    monkeypatch.setattr(InMemoryStore, "aput", _erased_meanwhile)
    _workspace_answers(monkeypatch, {"projects": []})

    text = await workspace_register.run_workspace("call", {"name": "project-list", "input": {}})

    assert LARGE_RESULTS_ROOT not in text
    assert store.search(("conversation", CONVERSATION, "scratch"), limit=10) == []
