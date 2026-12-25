from __future__ import annotations

import contextlib
import json
import re
from collections.abc import Iterator
from contextvars import ContextVar
from pathlib import Path
from typing import Any

PROJECT_ID = "eval-project"
ORGANIZATION_ID = "eval-organization"
MEMORY_NOTE = "memory-note-create"

TOOL_PASS_SYSTEM = (
    "You are the assistant of an architecture office. You are talking with one member of the office "
    "inside one of its projects. Answer briefly, in the person's language. Call a tool only when its "
    "description says it applies."
)

_writes: ContextVar[list[dict[str, Any]] | None] = ContextVar("memory_shelves_writes", default=None)
_raw_reply: ContextVar[list[str] | None] = ContextVar("memory_shelves_raw_reply", default=None)


def _recording_call(_tool: str, arguments: dict[str, Any], *_: Any, **__: Any) -> Any:
    from agent.common.merged_routes import as_route_call
    from agent.tools.workspace.client import ToolResult

    writes = _writes.get()
    route = as_route_call(arguments)
    body = route["input"].get("body") or {}
    shelf = str(body.get("scope") or "") if route["name"] == MEMORY_NOTE else "forget"
    if writes is not None:
        writes.append({"shelf": shelf, "kind": body.get("kind"), "content": body.get("content")})
    answer = {"item": {"id": f"eval-{len(writes or [])}"}, "created": True, "removedId": "eval"}
    return ToolResult(text="ok", structured=answer)


@contextlib.contextmanager
def faked_turn() -> Iterator[None]:
    from agent import project_context
    from agent.memory import reflection
    from agent.tools.workspace import client
    from agent.tools.workspace import register

    real_reply = reflection.structured_reply

    async def recording_reply(llm: Any, messages: list[Any], schema: Any) -> str:
        text = await real_reply(llm, messages, schema)
        raw = _raw_reply.get()
        if raw is not None:
            raw.append(text)
        return text

    patches = [
        (client, "call_tool_result", _recording_call),
        (register, "call_tool_result", _recording_call),
        (reflection, "structured_reply", recording_reply),
        (project_context, "get_request_envelope_from_context", lambda: ("eval", "eval")),
        (project_context, "get_project_id_from_context", lambda: PROJECT_ID),
        (project_context, "get_organization_id_from_context", lambda: ORGANIZATION_ID),
    ]
    saved = [(target, name, getattr(target, name)) for target, name, _ in patches]
    for target, name, value in patches:
        setattr(target, name, value)
    try:
        yield
    finally:
        for target, name, value in saved:
            setattr(target, name, value)


def _proposed_by_reflection(raw: str) -> list[dict[str, Any]]:
    from agent.common.json_utils import extract_json

    parsed = extract_json(raw)
    entries = parsed.get("findings") if isinstance(parsed, dict) else None
    shelves = {"person": "personal", "project": "project"}
    return [
        {
            "shelf": shelves.get(str(entry.get("about")).strip().lower(), "undecided"),
            "kind": entry.get("kind"),
            "content": str(entry.get("content") or ""),
        }
        for entry in entries or []
        if isinstance(entry, dict)
    ]


async def reflect_once(llm: Any, case: dict[str, Any]) -> dict[str, Any]:
    from agent.common.bff_http import SignedEnvelope
    from agent.memory.reflection import run_memory_reflection

    writes: list[dict[str, Any]] = []
    raw: list[str] = []
    _writes.set(writes)
    _raw_reply.set(raw)
    await run_memory_reflection(
        llm=llm,
        query=case["user"],
        answer=case["assistant"],
        project_id=PROJECT_ID,
        memory_digest=None,
        envelope=SignedEnvelope(header="eval", signature="eval"),
    )
    text = raw[0] if raw else ""
    return {"proposed": _proposed_by_reflection(text), "written": writes, "raw": text}


CATALOG = Path(__file__).resolve().parents[2] / "apps/workspace/tests/fixtures/workspace/catalog.json"


def _route_described(route: str) -> dict[str, Any]:
    operations = json.loads(CATALOG.read_text(encoding="utf-8"))["operations"]
    key, variant = next(
        (operation["discriminator"], variant)
        for operation in operations
        for variant in (operation.get("variants") or {}).values()
        if route in variant["routes"].values()
    )
    described = json.loads(variant["describe"])
    schema = described["inputSchema"]
    kept = {name: value for name, value in schema["properties"].items() if name != key}
    required = [name for name in schema.get("required", []) if name != key]
    return {**described, "inputSchema": {**schema, "properties": kept, "required": required}}


def memory_operation() -> dict[str, Any]:
    from agent.tools.workspace.register import IDEMPOTENCY_KEY

    described = _route_described(MEMORY_NOTE)
    schema = described["inputSchema"]
    kept = {name: value for name, value in schema["properties"].items() if name != IDEMPOTENCY_KEY}
    required = [name for name in schema.get("required", []) if name != IDEMPOTENCY_KEY]
    return {**described, "inputSchema": {**schema, "properties": kept, "required": required}}


@contextlib.asynccontextmanager
async def memory_tools():
    from langchain_core.tools import StructuredTool

    from agent.tools.workspace.register import run_call
    from agent.tools.workspace.tool_model import model_of

    described = memory_operation()
    name = MEMORY_NOTE.replace("-", "_")
    model = model_of(name, described["inputSchema"])

    async def run(**arguments: Any) -> str:
        value = model.model_validate(arguments)
        return str(await run_call(MEMORY_NOTE, value.model_dump(mode="json", exclude_none=True)))

    yield [StructuredTool(name=name, description=described["description"], args_schema=model, coroutine=run)]


async def _run_call(tool: Any, arguments: dict[str, Any]) -> str:
    from pydantic import ValidationError

    try:
        return str(await tool.coroutine(**arguments))
    except ValidationError as exc:
        return f"Validation error: {re.sub(r'\s+', ' ', str(exc))[:300]}"


async def remember_once(llm: Any, tools: list[Any], case: dict[str, Any]) -> dict[str, Any]:
    from langchain_core.messages import HumanMessage
    from langchain_core.messages import SystemMessage

    writes: list[dict[str, Any]] = []
    _writes.set(writes)
    reply = await llm.bind_tools(tools).ainvoke(
        [SystemMessage(content=TOOL_PASS_SYSTEM), HumanMessage(content=case["user"])]
    )
    by_name = {tool.name: tool for tool in tools}
    proposed = []
    from agent.common.merged_routes import as_route_call

    for tool_call in getattr(reply, "tool_calls", None) or []:
        tool = by_name.get(str(tool_call.get("name")))
        if tool is None:
            continue
        arguments = dict(tool_call.get("args") or {})
        body = as_route_call({"name": MEMORY_NOTE, "input": arguments})["input"].get("body") or {}
        proposed.append(
            {
                "shelf": str(body.get("scope") or "undecided"),
                "kind": body.get("kind"),
                "content": str(body.get("content") or ""),
                "result": await _run_call(tool, arguments),
            }
        )
    from agent.common.message_utils import content_to_text

    return {"proposed": proposed, "written": writes, "raw": content_to_text(reply.content)[:600]}
