from __future__ import annotations

import base64
import binascii
import json
import logging
from contextvars import ContextVar
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.common import bff_http
from agent.common.bff_http import SignedEnvelope
from agent.common.merged_routes import merged_call

logger = logging.getLogger(__name__)

MCP_PATH = "/api/mcp"

PROTOCOL_VERSION = "2025-11-25"

ANSWER_MESSAGE_HEADER = "X-Answer-Message-Id"

RUN_PROPOSALS_LEFT_HEADER = "X-Run-Proposals-Left"
RUN_PROPOSAL_CAP = 20
RUN_ID_HEADER = "X-Run-Id"

run_proposals_left: ContextVar[int | None] = ContextVar("run_proposals_left", default=None)
current_run_id: ContextVar[str | None] = ContextVar("current_run_id", default=None)

BACKEND_READ_TIMEOUT_SECONDS = 120

REQUEST_TIMEOUT_SECONDS = BACKEND_READ_TIMEOUT_SECONDS + 10

ERROR_PREFIX = "Error: "

CALL_OPERATION = "call-operation"

CODE_RUN_META_KEY = "workspace/code-run"

RECORDS_META_KEY = "workspace/records"

ModelContent = list[dict[str, Any]] | str


def tools_call_body(name: str, arguments: dict[str, Any], *, program: bool = False) -> dict[str, Any]:
    params: dict[str, Any] = {"name": name, "arguments": arguments}
    if program or run_proposals_left.get() is not None:
        params["_meta"] = {CODE_RUN_META_KEY: True}
    return {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": params}


@dataclass(frozen=True)
class Attached:
    mime_type: str
    data: bytes


@dataclass(frozen=True)
class ToolResult:
    text: str
    structured: dict[str, Any] | None = None
    is_error: bool = False
    problem: dict[str, Any] | None = None
    attached: tuple[Attached, ...] = ()
    images: tuple[Attached, ...] = ()
    records: dict[str, Any] = field(default_factory=dict)

    @property
    def reason(self) -> str:
        return self.text.removeprefix(ERROR_PREFIX)

    @property
    def failed_on_server(self) -> bool:
        status = (self.problem or {}).get("status")
        return self.is_error and isinstance(status, int) and status >= 500

    def model_content(self, text: str) -> ModelContent:
        if not self.images:
            return text
        return [{"type": "text", "text": text}, *(image_block(image) for image in self.images)]


def image_block(image: Attached) -> dict[str, Any]:
    data = base64.b64encode(image.data).decode("ascii")
    return {"type": "image_url", "image_url": {"url": f"data:{image.mime_type};base64,{data}"}}


class WorkspaceError(bff_http.BffError):
    def __init__(self, message: str, *, status: int | None = None, answer_lost: bool = False) -> None:
        super().__init__(message, status=status)
        self.outcome_unknown = answer_lost or (status is not None and status >= 500)


def request_headers(envelope: SignedEnvelope, answer_message_id: str | None = None) -> dict[str, str]:
    headers = {
        "Accept": "application/json, text/event-stream",
        "MCP-Protocol-Version": PROTOCOL_VERSION,
        **envelope.headers(),
    }
    if answer_message_id:
        headers[ANSWER_MESSAGE_HEADER] = answer_message_id
    left = run_proposals_left.get()
    if left is not None:
        headers[RUN_PROPOSALS_LEFT_HEADER] = str(max(left, 0))
    if run_id := current_run_id.get():
        headers[RUN_ID_HEADER] = run_id
    return headers


def _jsonrpc_from(raw: str, content_type: str) -> dict[str, Any]:
    if "text/event-stream" in content_type:
        events = [line[5:].strip() for line in raw.splitlines() if line.startswith("data:")]
        raw = next((event for event in reversed(events) if event), "")
    message = json.loads(raw)
    if not isinstance(message, dict):
        raise ValueError("not an object")
    return message


def _http_refusal(exc: bff_http.BffRefusedError) -> WorkspaceError:
    error = exc.body.get("error")
    detail = error.get("message") if isinstance(error, dict) else error
    base = f"the workspace server refused the call ({exc.status})"
    text = f"{base}: {detail}" if isinstance(detail, str) and detail.strip() else base
    return WorkspaceError(text, status=exc.status)


def _structured_content(message: dict[str, Any]) -> dict[str, Any] | None:
    result = message.get("result")
    if not isinstance(result, dict) or result.get("isError"):
        return None
    structured = result.get("structuredContent")
    return structured if isinstance(structured, dict) else None


def _records(message: dict[str, Any]) -> dict[str, Any]:
    result = message.get("result")
    meta = result.get("_meta") if isinstance(result, dict) else None
    records = meta.get(RECORDS_META_KEY) if isinstance(meta, dict) else None
    return records if isinstance(records, dict) else {}


def _is_error(message: dict[str, Any]) -> bool:
    result = message.get("result")
    return isinstance(result, dict) and bool(result.get("isError"))


def _problem(message: dict[str, Any]) -> dict[str, Any] | None:
    result = message.get("result")
    structured = result.get("structuredContent") if isinstance(result, dict) else None
    problem = structured.get("problem") if isinstance(structured, dict) else None
    return problem if isinstance(problem, dict) else None


def _attached(message: dict[str, Any]) -> tuple[Attached, ...]:
    result = message.get("result")
    found: list[Attached] = []
    for item in (result.get("content") or []) if isinstance(result, dict) else []:
        resource = item.get("resource") if isinstance(item, dict) and item.get("type") == "resource" else None
        blob = resource.get("blob") if isinstance(resource, dict) else None
        if not isinstance(blob, str):
            continue
        try:
            data = base64.b64decode(blob, validate=True)
        except binascii.Error, ValueError:
            continue
        found.append(Attached(str(resource.get("mimeType") or "application/octet-stream"), data))
    return tuple(found)


def _images(message: dict[str, Any]) -> tuple[Attached, ...]:
    result = message.get("result")
    found: list[Attached] = []
    for item in (result.get("content") or []) if isinstance(result, dict) else []:
        data = item.get("data") if isinstance(item, dict) and item.get("type") == "image" else None
        mime_type = item.get("mimeType") if isinstance(item, dict) else None
        if not isinstance(data, str) or not isinstance(mime_type, str) or not mime_type.startswith("image/"):
            continue
        try:
            found.append(Attached(mime_type, base64.b64decode(data, validate=True)))
        except binascii.Error, ValueError:
            continue
    return tuple(found)


def _result_text(message: dict[str, Any]) -> str:
    error = message.get("error")
    if isinstance(error, dict):
        raise WorkspaceError(str(error.get("message") or "the workspace server answered with an error"))
    result = message.get("result")
    if not isinstance(result, dict):
        raise WorkspaceError("the workspace server answered with something that is not a result")
    parts = [str(item.get("text", "")) for item in result.get("content") or [] if isinstance(item, dict)]
    text = "\n".join(part for part in parts if part).strip()
    if not text and result.get("structuredContent") is not None:
        text = json.dumps(result["structuredContent"], ensure_ascii=False, separators=(",", ":"))
    return f"{ERROR_PREFIX}{text}" if result.get("isError") else text


def call_tool(
    name: str, arguments: dict[str, Any], envelope: SignedEnvelope, *, answer_message_id: str | None = None
) -> str:
    return call_tool_result(name, arguments, envelope, answer_message_id=answer_message_id).text


def ask_as_program(
    operation: str, given: dict[str, Any], envelope: SignedEnvelope, *, answer_message_id: str | None = None
) -> ToolResult:
    name, sent = merged_call(operation, given)
    arguments = {"name": name, "input": sent}
    return call_tool_result(CALL_OPERATION, arguments, envelope, answer_message_id=answer_message_id, program=True)


def call_tool_result(
    name: str,
    arguments: dict[str, Any],
    envelope: SignedEnvelope,
    *,
    answer_message_id: str | None = None,
    program: bool = False,
) -> ToolResult:
    body = tools_call_body(name, arguments, program=program)
    try:
        response = bff_http.send(
            "POST",
            MCP_PATH,
            timeout=REQUEST_TIMEOUT_SECONDS,
            body=body,
            headers=request_headers(envelope, answer_message_id),
        )
        message = _jsonrpc_from(response.body.decode("utf-8"), response.content_type)
        return ToolResult(
            text=_result_text(message),
            structured=_structured_content(message),
            is_error=_is_error(message),
            problem=_problem(message),
            attached=_attached(message),
            images=_images(message),
            records=_records(message),
        )
    except bff_http.BffNotConfiguredError as exc:
        raise WorkspaceError(str(exc)) from exc
    except bff_http.BffRefusedError as exc:
        logger.warning("Workspace MCP refused the call (status=%s)", exc.status)
        raise _http_refusal(exc) from exc
    except WorkspaceError:
        raise
    except Exception as exc:  # noqa: BLE001 - transport or parse; the tool words it for the model
        logger.warning("Workspace MCP could not be reached or read", exc_info=True)
        raise WorkspaceError("the workspace server could not be reached", answer_lost=True) from exc
