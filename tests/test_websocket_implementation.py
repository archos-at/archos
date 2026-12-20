from __future__ import annotations

import ast
import asyncio
import base64
import gc
import os
from pathlib import Path

import pytest
import uvicorn

START_WEB = Path(__file__).resolve().parents[1] / "apps" / "agent-host" / "start_web.py"


def _module_constant(name: str) -> object:
    for node in ast.parse(START_WEB.read_text()).body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == name for t in node.targets):
            return ast.literal_eval(node.value)
    raise AssertionError(f"apps/agent-host/start_web.py no longer names {name}")


def _production_implementation() -> str:
    return str(_module_constant("WS_IMPLEMENTATION"))


def _uvicorn_run_keywords() -> dict[str, str]:
    for node in ast.walk(ast.parse(START_WEB.read_text())):
        if isinstance(node, ast.Call) and ast.unparse(node.func) == "uvicorn.run":
            return {kw.arg: ast.unparse(kw.value) for kw in node.keywords if kw.arg}
    raise AssertionError("apps/agent-host/start_web.py no longer calls uvicorn.run")


async def _app(scope, receive, send):
    if scope["type"] != "websocket":
        return
    await receive()
    await send({"type": "websocket.accept"})
    while (message := await receive())["type"] != "websocket.disconnect":
        if message.get("text"):
            await send({"type": "websocket.send", "text": message["text"]})


def _masked(opcode: int, payload: bytes) -> bytes:
    mask = os.urandom(4)
    return bytes([0x80 | opcode, 0x80 | len(payload)]) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload))


TEXT, PING = 0x1, 0x9


async def _frame(reader: asyncio.StreamReader) -> tuple[int, bytes]:
    head = await reader.readexactly(2)
    return head[0] & 0x0F, await reader.readexactly(head[1] & 0x7F)


async def _echo_and_ping(reader: asyncio.StreamReader) -> str:
    frames: dict[int, bytes] = {}
    while not {TEXT, PING} <= frames.keys():
        opcode, payload = await _frame(reader)
        frames.setdefault(opcode, payload)
    return frames[TEXT].decode()


async def _close_during_a_ping(implementation: str) -> tuple[list[str], str]:
    loop = asyncio.get_running_loop()
    reports: list[str] = []
    previous = loop.get_exception_handler()
    loop.set_exception_handler(lambda _loop, context: reports.append(str(context.get("message"))))
    config = uvicorn.Config(
        _app,
        host="127.0.0.1",
        port=0,
        ws=implementation,
        ws_ping_interval=0.1,
        ws_ping_timeout=10,
        log_level="critical",
        lifespan="off",
    )
    server = uvicorn.Server(config)
    serving = asyncio.create_task(server.serve())
    try:
        while not server.started:
            await asyncio.sleep(0.01)
        port = server.servers[0].sockets[0].getsockname()[1]
        reader, writer = await asyncio.open_connection("127.0.0.1", port)
        key = base64.b64encode(os.urandom(16)).decode()
        writer.write(
            f"GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n".encode()
        )
        await reader.readuntil(b"\r\n\r\n")
        writer.write(_masked(0x1, b"hallo"))
        echoed = await asyncio.wait_for(_echo_and_ping(reader), 5)
        writer.write(_masked(0x8, (1000).to_bytes(2, "big")))  # a normal close, ping still outstanding
        await asyncio.sleep(0.3)
        writer.close()
        await asyncio.sleep(0.25)
        gc.collect()
        return reports, echoed
    finally:
        server.should_exit = True
        await serving
        loop.set_exception_handler(previous)


@pytest.mark.asyncio
async def test_the_implementation_production_runs_serves_and_closes_quietly():
    implementation = _production_implementation()
    assert implementation != "auto", "uvicorn's auto picks the legacy protocol"
    reports, echoed = await _close_during_a_ping(implementation)
    assert echoed == "hallo"
    assert reports == []


def test_keepalive_tolerates_a_late_pong():
    keywords = _uvicorn_run_keywords()
    assert keywords["ws_ping_interval"] == "WS_PING_INTERVAL"
    assert keywords["ws_ping_timeout"] == "WS_PING_TIMEOUT"
    assert _module_constant("WS_PING_INTERVAL") == 20.0
    assert _module_constant("WS_PING_TIMEOUT") == 60.0
