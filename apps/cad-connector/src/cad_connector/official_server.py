import asyncio
import base64
import contextlib
import json
import logging
import os
import shutil
import ssl
import sys
import tempfile
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import certifi

from cad_connector.official_server_process import ARGUMENT
from cad_connector.process_guard import hidden_window_flags

log = logging.getLogger(__name__)
PROTOCOL_VERSION = "2025-06-18"
START_SECONDS = 60
ANSWER_WAIT_SECONDS = 10
LINE_BYTES = 256 * 1024 * 1024
INLINE_BYTES = 64 * 1024 * 1024
UNSPLIT_ITEMS = 1_000_000_000
"""The server would read long lists in parts, where the person drawing refuses one part and not the call."""
JOBS_KEPT = 64
JOB_KEEP_SECONDS = 120
PROXY_VARIABLES = ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY")


class ServerGone(Exception):
    pass


class ToolRefused(Exception):
    pass


@dataclass(frozen=True)
class ToolAnswer:
    content: Mapping[str, Any]
    images: tuple[Mapping[str, str], ...] = ()


@dataclass
class OfficialServer:
    process: asyncio.subprocess.Process
    home: Path
    waiting: dict[int, asyncio.Future] = field(default_factory=dict)
    next_id: int = 0
    reader: asyncio.Task | None = None

    @property
    def running(self) -> bool:
        return self.process.returncode is None and self.reader is not None and not self.reader.done()

    async def request(self, method: str, params: dict) -> dict:
        if not self.running:
            raise ServerGone("The Archicad bridge process is not running.")
        self.next_id += 1
        number = self.next_id
        answer: asyncio.Future = asyncio.get_running_loop().create_future()
        self.waiting[number] = answer
        try:
            await self._send({"jsonrpc": "2.0", "id": number, "method": method, "params": params})
            return await answer
        finally:
            self.waiting.pop(number, None)

    async def call_tool(self, name: str, arguments: dict) -> ToolAnswer:
        result = await self.request("tools/call", {"name": name, "arguments": arguments})
        blocks = result.get("content", [])
        if result.get("isError"):
            raise ToolRefused("\n".join(one["text"] for one in blocks if one["type"] == "text"))
        images = tuple({"mimeType": one["mimeType"], "base64": one["data"]} for one in blocks if one["type"] == "image")
        content = result.get("structuredContent")
        return ToolAnswer(content if content is not None else json.loads(blocks[0]["text"]), images)

    async def _send(self, message: dict) -> None:
        self.process.stdin.write(json.dumps(message, ensure_ascii=False).encode() + b"\n")
        try:
            await self.process.stdin.drain()
        except ConnectionError as error:
            raise ServerGone("The Archicad bridge process ended.") from error

    async def _read_answers(self) -> None:
        try:
            while line := await self.process.stdout.readline():
                self._deliver(json.loads(line))
        finally:
            for answer in self.waiting.values():
                if not answer.done():
                    answer.set_exception(ServerGone("The Archicad bridge process ended."))

    def _deliver(self, message: dict) -> None:
        answer = self.waiting.get(message.get("id"))
        if answer is None or answer.done():
            return
        if "error" in message:
            answer.set_exception(ToolRefused(message["error"]["message"]))
            return
        answer.set_result(message["result"])

    async def _greet(self) -> None:
        self.reader = asyncio.create_task(self._read_answers())
        client = {"name": "cad-connector", "version": "1"}
        await self.request(
            "initialize", {"protocolVersion": PROTOCOL_VERSION, "capabilities": {}, "clientInfo": client}
        )
        await self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    async def stop(self) -> None:
        with contextlib.suppress(ProcessLookupError):
            self.process.kill()
        await self.process.wait()
        if self.reader is not None:
            await asyncio.wait({self.reader})
        await asyncio.to_thread(shutil.rmtree, self.home, ignore_errors=True)


def server_command() -> list[str]:
    program = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, "-m", "cad_connector"]
    return [
        *program,
        ARGUMENT,
        "--transport",
        "stdio",
        "--async-threshold-seconds",
        str(ANSWER_WAIT_SECONDS),
        "--max-completed-jobs",
        str(JOBS_KEPT),
        "--job-ttl-seconds",
        str(JOB_KEEP_SECONDS),
        "--read-part-items",
        str(UNSPLIT_ITEMS),
        "--result-auto-max-bytes",
        str(INLINE_BYTES),
        "--result-inline-max-bytes",
        str(INLINE_BYTES),
    ]


def _environment(home: Path) -> dict[str, str]:
    inherited = {key: value for key, value in os.environ.items() if key.upper() not in PROXY_VARIABLES}
    return inherited | {
        "HOME": str(home),
        "USERPROFILE": str(home),
        "NO_PROXY": "*",
        "PYTHONUTF8": "1",
        "SSL_CERT_FILE": str(_one_certificate(home)),
    }


def _one_certificate(home: Path) -> Path:
    first = Path(certifi.where()).read_text(encoding="utf-8").partition("-----END CERTIFICATE-----")[0]
    body = first.partition("-----BEGIN CERTIFICATE-----")[2]
    path = home / "certificate.pem"
    path.write_text(ssl.DER_cert_to_PEM_cert(base64.b64decode(body)), encoding="ascii")
    return path


async def start_official_server() -> OfficialServer:
    home = Path(await asyncio.to_thread(tempfile.mkdtemp, prefix="cad-connector-"))
    environment = await asyncio.to_thread(_environment, home)
    process = await asyncio.create_subprocess_exec(
        *server_command(),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env=environment,
        limit=LINE_BYTES,
        creationflags=hidden_window_flags(),
    )
    server = OfficialServer(process, home)
    try:
        async with asyncio.timeout(START_SECONDS):
            await server._greet()
    except BaseException:
        await server.stop()
        raise
    log.info("The Archicad bridge process started.")
    return server
