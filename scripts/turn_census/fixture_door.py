from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

MCP_PATH = "/api/mcp"
ANNOTATION_LIST = "annotation-list"
MARK_CREATE = "annotation-create"
MARKS_CREATE = "annotation-batch-create"
DIRECT_WRITES = frozenset({"annotation-update", "annotation-delete"})


def operation_called(body: dict[str, Any]) -> tuple[str, dict[str, Any]] | None:
    params = body.get("params") if isinstance(body.get("params"), dict) else {}
    arguments = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
    name = arguments.get("name") if params.get("name") == "call-operation" else None
    if not isinstance(name, str):
        return None
    return name, arguments.get("input") if isinstance(arguments.get("input"), dict) else {}


def door_result(body: dict[str, Any], status: int, found: dict[str, Any]) -> dict[str, Any]:
    result: dict[str, Any] = (
        {"content": [{"type": "text", "text": json.dumps(found, ensure_ascii=False)}], "structuredContent": found}
        if status < 400
        else {
            "isError": True,
            "content": [{"type": "text", "text": f"{found.get('error')} (HTTP {status})"}],
            "structuredContent": {"problem": {"status": status}},
        }
    )
    return {"jsonrpc": "2.0", "id": body.get("id"), "result": result}


def marks_of(name: str, call_input: dict[str, Any]) -> list[dict[str, Any]]:
    body = call_input.get("body") if isinstance(call_input.get("body"), dict) else {}
    if name == MARK_CREATE:
        return [{key: value for key, value in body.items() if key not in {"proposed", "link"}}]
    if name == MARKS_CREATE:
        return [mark for mark in body.get("annotations") or [] if isinstance(mark, dict)]
    return []


def writes_directly(name: str, call_input: dict[str, Any]) -> bool:
    body = call_input.get("body") if isinstance(call_input.get("body"), dict) else {}
    return name in DIRECT_WRITES or (name in {MARK_CREATE, MARKS_CREATE} and body.get("proposed") is False)


def door_calls(log_path: Path, conversation_id: str, *, only_served: bool = True) -> list[tuple[str, dict[str, Any]]]:
    if not log_path.exists():
        return []
    calls = []
    for line in log_path.read_text(encoding="utf-8").splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if entry.get("conversation") != conversation_id or entry.get("path") != MCP_PATH:
            continue
        called = operation_called(entry.get("body") or {})
        if called is not None and (entry.get("served") or not only_served):
            calls.append(called)
    return calls


def door_writes(log_path: Path, conversation_id: str) -> list[str]:
    return [
        name
        for name, call_input in door_calls(log_path, conversation_id, only_served=False)
        if writes_directly(name, call_input)
    ]


def marks_proposed(log_path: Path, conversation_id: str) -> list[dict[str, Any]]:
    return [
        mark
        for name, call_input in door_calls(log_path, conversation_id)
        if not writes_directly(name, call_input)
        for mark in marks_of(name, call_input)
    ]


def mark_operation(body: dict[str, Any]) -> tuple[int, dict[str, Any]] | None:
    called = operation_called(body)
    if called is None:
        return None
    name, call_input = called
    if name == ANNOTATION_LIST:
        return 200, door_result(body, 200, {"annotations": []})
    if name not in {MARK_CREATE, MARKS_CREATE} or writes_directly(name, call_input):
        return None
    numbered = [
        {
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"fixture-mark/{number}/{json.dumps(item, sort_keys=True)}")),
            "number": number,
            "status": "proposed",
            **item,
        }
        for number, item in enumerate(marks_of(name, call_input), 1)
    ]
    found = {"annotations": numbered} if name == MARKS_CREATE else {"annotation": numbered[0] if numbered else {}}
    return 200, door_result(body, 201, found)
