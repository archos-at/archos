from __future__ import annotations

import json
import threading
import uuid
from pathlib import Path
from typing import Any

from agent.common.merged_routes import as_route_call

PROPOSAL_CREATE = "proposal-create"
ANNOTATION_LIST = "annotation-list"
DOCUMENT_GET = "document-get"
PROPOSAL_KINDS = frozenset({"file_operation", "memory", "project_profile"})
MARK_CREATE = "annotation-create"
MARKS_CREATE = "annotation-batch-create"
DIRECT_WRITES = frozenset({"annotation-update", "annotation-delete"})
MCP_PATH = "/api/mcp"


def operation_called(body: dict[str, Any]) -> tuple[str, dict[str, Any]] | None:
    params = body.get("params") if isinstance(body.get("params"), dict) else {}
    arguments = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
    if params.get("name") != "call-operation" or not isinstance(arguments.get("name"), str):
        return None
    route = as_route_call(arguments)
    return route["name"], route["input"] if isinstance(route.get("input"), dict) else {}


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


def proposals_filed(log_path: Path, conversation_id: str) -> list[dict[str, Any]]:
    return [
        entry["proposal"]
        for entry in served(log_path, conversation_id)
        if entry.get("path") == MCP_PATH and isinstance(entry.get("proposal"), dict)
    ]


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


def writes_attempted(log_path: Path, conversation_id: str) -> list[str]:
    called = (
        operation_called(entry.get("body") or {})
        for entry in served(log_path, conversation_id, only_served=False)
        if entry.get("path") == MCP_PATH
    )
    return [name for name, call_input in (c for c in called if c is not None) if writes_directly(name, call_input)]


def marks_proposed(log_path: Path, conversation_id: str) -> list[dict[str, Any]]:
    called = (
        operation_called(entry.get("body") or {})
        for entry in served(log_path, conversation_id)
        if entry.get("path") == MCP_PATH
    )
    return [
        mark
        for name, call_input in (c for c in called if c is not None)
        if not writes_directly(name, call_input)
        for mark in marks_of(name, call_input)
    ]


def served(log_path: Path, conversation_id: str, *, only_served: bool = True) -> list[dict[str, Any]]:
    if not log_path.exists():
        return []
    found = []
    for line in log_path.read_text(encoding="utf-8").splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if entry.get("conversation") == conversation_id and (entry.get("served") or not only_served):
            found.append(entry)
    return found


class DoorAbilities:
    def __init__(self, *, serves_documents: bool) -> None:
        self.serves_documents = serves_documents
        self._proposals: dict[str, dict[str, Any]] = {}
        self._lock = threading.Lock()

    def proposal(
        self, body: dict[str, Any], conversation: str | None, answer_message_id: str | None = None
    ) -> tuple[int, dict[str, Any]]:
        payload = body.get("payload")
        known = {"kind", "payload", "originCardIndex"}
        if set(body) - known or body.get("kind") not in PROPOSAL_KINDS or not isinstance(payload, dict):
            return 422, {"error": "Invalid proposal request"}
        key = f"{conversation}/{answer_message_id}/{body.get('originCardIndex')}"
        idempotent = answer_message_id is not None and body.get("originCardIndex") is not None
        with self._lock:
            made = self._proposals.get(key) if idempotent else None
            if made is None:
                identity = key if idempotent else f"{key}/{len(self._proposals)}"
                made = {
                    "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"fixture-proposal/{identity}")),
                    "status": "proposed",
                    "kind": body["kind"],
                    "payload": payload,
                    "originCardIndex": body.get("originCardIndex"),
                }
                self._proposals[key] = made
        return 201, {"id": made["id"], "status": made["status"]}

    def operation(
        self, body: dict[str, Any], conversation: str | None, answer_message_id: str | None
    ) -> tuple[int, dict[str, Any]] | None:
        called = operation_called(body)
        if called is None:
            return None
        name, call_input = called
        if name == PROPOSAL_CREATE:
            asked = call_input.get("body") if isinstance(call_input.get("body"), dict) else {}
            return 200, door_result(body, *self.proposal(asked, conversation, answer_message_id))
        if name == ANNOTATION_LIST:
            return 200, door_result(body, 200, {"annotations": []})
        if name == DOCUMENT_GET and self.serves_documents:
            params = call_input.get("params") if isinstance(call_input.get("params"), dict) else {}
            return 200, door_result(body, 200, {"document": {"id": params.get("id"), "projectId": None}})
        if name in {MARK_CREATE, MARKS_CREATE} and not writes_directly(name, call_input):
            return 200, door_result(body, 201, self.annotations(marks_of(name, call_input), many=name == MARKS_CREATE))
        return None

    def annotations(self, marks: list[dict[str, Any]], *, many: bool) -> dict[str, Any]:
        numbered = [
            {
                "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"fixture-mark/{number}/{json.dumps(item, sort_keys=True)}")),
                "number": number,
                "status": "proposed",
                **item,
            }
            for number, item in enumerate(marks, 1)
        ]
        return {"annotations": numbered} if many else {"annotation": numbered[0] if numbered else {}}
