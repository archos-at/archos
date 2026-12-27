from __future__ import annotations

import asyncio
import base64
import json
import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

import httpx

logger = logging.getLogger(__name__)

RUN_PATH = "/run"

WORKSPACE = "/workspace/"

BUSY_RETRIES = 3

BUSY_BACKOFF_S = 0.5

SOCKET_MAX_BYTES = 128 * 1024 * 1024

MAX_TOOL_REPLY_BYTES = 16 * 1024 * 1024

SOCKET_OPEN_TIMEOUT_S = 10

ToolCaller = Callable[[str, Any], Awaitable[dict[str, Any]]]


@dataclass(frozen=True)
class RunResult:
    status: str
    value: Any = None
    stdout: str = ""
    stderr: str = ""
    files: dict[str, bytes] = field(default_factory=dict)
    duration_ms: int = 0
    deleted: tuple[str, ...] = ()


class RunnerUnavailable(Exception):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


def _payload(source: str, language: str, files: dict[str, bytes], timeout_ms: int) -> dict[str, Any]:
    return {
        "source": source,
        "language": language,
        "files": [{"path": path, "base64": base64.b64encode(data).decode("ascii")} for path, data in files.items()],
        "timeoutMs": timeout_ms,
    }


def _result(body: dict[str, Any]) -> RunResult:
    files = {
        str(entry["path"]): base64.b64decode(str(entry.get("base64") or ""))
        for entry in body.get("files") or []
        if isinstance(entry, dict) and str(entry.get("path", "")).startswith(WORKSPACE)
    }
    return RunResult(
        status=str(body.get("status") or "error"),
        value=body.get("value"),
        stdout=str(body.get("stdout") or ""),
        stderr=str(body.get("stderr") or ""),
        files=files,
        duration_ms=int(body.get("durationMs") or 0),
        deleted=tuple(
            str(path) for path in body.get("deleted") or [] if isinstance(path, str) and path.startswith(WORKSPACE)
        ),
    )


def _refused(detail: object) -> RunResult:
    return RunResult(status="error", stderr=f"The runner refused the run: {detail or 'bad request'}")


def _refusal(response: httpx.Response) -> RunResult:
    is_json = response.headers.get("content-type", "").startswith("application/json")
    return _refused(response.json().get("error") if is_json else "")


async def _post(client: httpx.AsyncClient, url: str, payload: dict[str, Any]) -> httpx.Response:
    try:
        return await client.post(url, json=payload)
    except httpx.HTTPError as exc:
        raise RunnerUnavailable("the code runner could not be reached", "unreachable") from exc


def _answer(response: httpx.Response) -> RunResult:
    if response.status_code == 400:
        return _refusal(response)
    if response.status_code != 200:
        logger.warning("Code runner answered %s", response.status_code)
        raise RunnerUnavailable(f"the code runner answered {response.status_code}", "http_error")
    return _result(response.json())


async def _post_until_free(client: httpx.AsyncClient, url: str, payload: dict[str, Any]) -> httpx.Response:
    response = await _post(client, url, payload)
    for attempt in range(BUSY_RETRIES):
        if response.status_code != 503:
            return response
        await asyncio.sleep(BUSY_BACKOFF_S * (attempt + 1))
        response = await _post(client, url, payload)
    return response


def _socket_url(runner_url: str) -> str:
    base = runner_url.rstrip("/")
    scheme, _, rest = base.partition("://")
    return f"{'wss' if scheme == 'https' else 'ws'}://{rest}{RUN_PATH}"


async def _send_quietly(ws: Any, sending: asyncio.Lock, body: str) -> None:
    from websockets.exceptions import ConnectionClosed

    try:
        async with sending:
            await ws.send(body)
    except ConnectionClosed:
        return


async def _reply_to(message: dict[str, Any], on_tool_call: ToolCaller) -> dict[str, Any]:
    name = str(message.get("name") or "")
    try:
        return await on_tool_call(name, message.get("args"))
    except Exception:
        logger.warning("execute: answering the run's call to %s failed", name, exc_info=True)
        return {"ok": False, "error": f"the call to {name} failed in the agent"}


def _tool_result(call_id: Any, reply: dict[str, Any]) -> str:
    body = json.dumps({"type": "tool_result", "id": call_id, **reply}, ensure_ascii=False, default=str)
    if len(body.encode("utf-8")) <= MAX_TOOL_REPLY_BYTES:
        return body
    value = reply.get("value")
    if reply.get("ok") and isinstance(value, dict) and value.get("data") is not None:
        return _tool_result(call_id, {**reply, "value": {**value, "data": None}})
    refused = f"The tool answered more than {MAX_TOOL_REPLY_BYTES} bytes. Ask for less per call."
    return json.dumps({"type": "tool_result", "id": call_id, "ok": False, "error": refused})


async def _answer_call(ws: Any, sending: asyncio.Lock, message: dict[str, Any], on_tool_call: ToolCaller) -> None:
    reply = await _reply_to(message, on_tool_call)
    await _send_quietly(ws, sending, _tool_result(message.get("id"), reply))


async def _read_until_result(ws: Any, on_tool_call: ToolCaller, calls: set[asyncio.Task[None]]) -> tuple[int, dict]:
    sending = asyncio.Lock()
    async for raw in ws:
        message = json.loads(raw)
        if message.get("type") == "result":
            return int(message.get("status") or 500), dict(message.get("body") or {})
        if message.get("type") == "tool_call":
            task = asyncio.create_task(_answer_call(ws, sending, message, on_tool_call))
            calls.add(task)
            task.add_done_callback(calls.discard)
    raise RunnerUnavailable("the code runner closed the run without a result", "http_error")


async def _socket_exchange(url: str, payload: dict[str, Any], on_tool_call: ToolCaller) -> tuple[int, dict[str, Any]]:
    from websockets.asyncio.client import connect

    async with connect(url, max_size=SOCKET_MAX_BYTES, open_timeout=SOCKET_OPEN_TIMEOUT_S, ping_interval=None) as ws:
        await ws.send(json.dumps({"type": "run", **payload}))
        return await _read_cancelling_calls(ws, on_tool_call)


async def _read_cancelling_calls(ws: Any, on_tool_call: ToolCaller) -> tuple[int, dict[str, Any]]:
    calls: set[asyncio.Task[None]] = set()
    try:
        return await _read_until_result(ws, on_tool_call, calls)
    finally:
        _cancel(calls)


def _cancel(calls: set[asyncio.Task[None]]) -> None:
    for task in list(calls):
        task.cancel()


async def _socket_run(url: str, payload: dict[str, Any], on_tool_call: ToolCaller) -> tuple[int, dict[str, Any]]:
    from websockets.exceptions import InvalidStatus
    from websockets.exceptions import WebSocketException

    try:
        return await _socket_exchange(url, payload, on_tool_call)
    except InvalidStatus as exc:
        return exc.response.status_code, {"error": "busy"} if exc.response.status_code == 503 else {}
    except (OSError, WebSocketException, TimeoutError, json.JSONDecodeError) as exc:
        raise RunnerUnavailable("the code runner could not be reached", "unreachable") from exc


async def _socket_run_until_free(url: str, body: dict[str, Any], on_tool_call: ToolCaller) -> tuple[int, dict]:
    called = False

    async def counted(name: str, args: Any) -> dict[str, Any]:
        nonlocal called
        called = True
        return await on_tool_call(name, args)

    status, answer = await _socket_run(url, body, counted)
    for attempt in range(BUSY_RETRIES):
        if status != 503 or called:
            return status, answer
        await asyncio.sleep(BUSY_BACKOFF_S * (attempt + 1))
        status, answer = await _socket_run(url, body, counted)
    return status, answer


async def _run_with_tools(
    runner_url: str, payload: dict[str, Any], tools: Sequence[str], on_tool_call: ToolCaller, timeout_s: float
) -> RunResult:
    body = {**payload, "tools": list(tools)}
    async with asyncio.timeout(timeout_s):
        status, answer = await _socket_run_until_free(_socket_url(runner_url), body, on_tool_call)
    if status == 503:
        raise RunnerUnavailable("the code runner is busy", "busy")
    if status == 400:
        return _refused(answer.get("error"))
    if status != 200:
        logger.warning("Code runner answered %s", status)
        raise RunnerUnavailable(f"the code runner answered {status}", "http_error")
    return _result(answer)


async def run_code(
    runner_url: str,
    source: str,
    *,
    language: str,
    files: dict[str, bytes],
    timeout_ms: int,
    tools: Sequence[str] = (),
    on_tool_call: ToolCaller | None = None,
) -> RunResult:
    payload = _payload(source, language, files, timeout_ms)
    if tools and on_tool_call is not None:
        try:
            return await _run_with_tools(runner_url, payload, tools, on_tool_call, timeout_ms / 1000 + 30)
        except TimeoutError as exc:
            raise RunnerUnavailable("the code runner did not answer in time", "unreachable") from exc
    async with httpx.AsyncClient(timeout=timeout_ms / 1000 + 30) as client:
        response = await _post_until_free(client, f"{runner_url.rstrip('/')}{RUN_PATH}", payload)
    if response.status_code == 503:
        raise RunnerUnavailable("the code runner is busy", "busy")
    return _answer(response)
