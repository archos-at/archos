import asyncio
import json
import re
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any

from cad_connector.official_server import OfficialServer, ServerGone, ToolAnswer, ToolRefused
from cad_connector.wire import CallFailed

GATE_SECONDS = 5.0
READ_SECONDS = 30.0
QUESTION_SECONDS = 4.0
LAST_LOOK_SECONDS = 1.0
RUNNING = "running"
TOOL_PREFIX = re.compile(r"^Error executing tool \w+: ")
API_ERROR = re.compile(r"^error: \{code=(?P<code>-?\d+|None), message='(?P<message>.*)\}'", re.DOTALL)
UNKNOWN_COMMAND = ("2002", "4010")
BLOCKED = "Archicad is not answering. A dialog is probably open in it: close it, then try again."


class NoAnswer(Exception):
    pass


class ConnectionLost(CallFailed):
    def __init__(self) -> None:
        super().__init__("unavailable", "Archicad closed, or its connection was lost.")


@dataclass
class ArchicadPort:
    port: int
    version: int
    server: Callable[[], Awaitable[OfficialServer]]
    gate: asyncio.Lock = field(default_factory=asyncio.Lock)
    patience_ends: float | None = None
    change_left: Callable[[], float] | None = None

    @property
    def blocked(self) -> bool:
        return self.patience_ends is not None and time.monotonic() >= self.patience_ends

    @property
    def answering(self) -> bool:
        return self.patience_ends is not None

    @contextmanager
    def changing(self, left: Callable[[], float]) -> Iterator[None]:
        """While a change runs, a question on the screen is told soon, and waited for until the change's time is up."""
        self.change_left = left
        try:
            yield
        finally:
            self.change_left = None

    async def call(self, command: str, params: dict | None = None, seconds: float = READ_SECONDS) -> dict:
        return dict((await self.answer(command, params, seconds=seconds)).content)

    async def answer(
        self, command: str, params: dict | None = None, page_token: str | None = None, seconds: float = READ_SECONDS
    ) -> ToolAnswer:
        try:
            return await self.send(command, params, page_token, seconds)
        except NoAnswer as error:
            raise CallFailed("unavailable", BLOCKED) from error

    async def send(self, command: str, params: dict | None, page_token: str | None, seconds: float) -> ToolAnswer:
        changes = self.change_left is not None
        if self.change_left is not None:
            seconds = max(LAST_LOOK_SECONDS, self.change_left())
        try:
            async with asyncio.timeout(seconds if changes else min(GATE_SECONDS, seconds)):
                await self.gate.acquire()
        except TimeoutError as error:
            raise CallFailed("unavailable", BLOCKED) from error
        arguments: dict[str, Any] = {"port": self.port}
        if params is not None:
            arguments["params"] = params
        if page_token is not None:
            arguments["page_token"] = page_token
        self.patience_ends = time.monotonic() + (min(QUESTION_SECONDS, seconds) if changes else seconds)
        exchange = asyncio.create_task(self._exchange(command, arguments))
        exchange.add_done_callback(self._open_gate)
        done, _ = await asyncio.wait({exchange}, timeout=seconds)
        if not done:
            raise NoAnswer
        return exchange.result()

    def _open_gate(self, exchange: asyncio.Task) -> None:
        self.patience_ends = None
        self.gate.release()
        if not exchange.cancelled():
            exchange.exception()

    async def _exchange(self, command: str, arguments: dict) -> ToolAnswer:
        try:
            server = await self.server()
            answer = await server.call_tool("archicad_call_tool", {"name": command, "arguments": arguments})
            while answer.content.get("status") == RUNNING and "jobHandle" in answer.content:
                answer = await self._finished_job(server, answer.content["jobHandle"])
        except ToolRefused as error:
            raise self._failure(command, str(error)) from error
        except ServerGone as error:
            raise ConnectionLost from error
        return answer

    async def _finished_job(self, server: OfficialServer, handle: str) -> ToolAnswer:
        answer = await server.call_tool("archicad_get_job", {"job_handle": handle})
        if answer.content["status"] == "failed":
            raise ToolRefused(answer.content["error"]["message"])
        return ToolAnswer(answer.content.get("result", answer.content), answer.images)

    async def everything(self, command: str, params: dict | None, field_name: str) -> dict:
        first = await self.call(command, params)
        items, page = list(first[field_name]), first
        while token := page.get("next_page_token"):
            page = dict((await self.answer(command, params, page_token=token)).content)
            items.extend(page[field_name])
        return {**first, field_name: items}

    def _failure(self, command: str, text: str) -> CallFailed:
        message = TOOL_PREFIX.sub("", text)
        if message.startswith("Invalid arguments provided") or "page_token" in message:
            return CallFailed("invalid", message)
        if "is not an active Archicad connection" in message:
            return ConnectionLost()
        if "is not available in the installed Tapir" in message or "not found in registry" in message:
            return self._missing(command)
        found = API_ERROR.match(message)
        if found is None:
            return CallFailed("archicad", message)
        if found["code"] in UNKNOWN_COMMAND:
            return self._missing(command)
        if found["code"] == "None":
            return ConnectionLost()
        return CallFailed("archicad", found["message"], refusal=int(found["code"]))

    def _missing(self, command: str) -> CallFailed:
        return CallFailed("refused", f"{command} is not available in Archicad {self.version} with its installed Tapir.")


def canonical(document: Any) -> str:
    return json.dumps(document, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
