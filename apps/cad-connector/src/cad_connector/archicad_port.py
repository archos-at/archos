import asyncio
import json
import re
import time
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

from cad_connector import phases
from cad_connector.former_panels import FormerPanels
from cad_connector.official_server import OfficialServer, ServerGone, ToolAnswer, ToolRefused
from cad_connector.wire import CallFailed, Waiting

GATE_SECONDS = 5.0
READ_SECONDS = 30.0
QUESTION_SECONDS = 4.0
LAST_LOOK_SECONDS = 1.0
AGAIN_SECONDS = 0.5
RUNNING = "running"
TOOL_PREFIX = re.compile(r"^Error executing tool \w+: ")
API_ERROR = re.compile(r"^error: \{code=(?P<code>-?\d+|None), message='(?P<message>.*)\}'", re.DOTALL)
UNKNOWN_COMMAND = ("2002", "4010")
WRONG_MOMENT = "4001"
BLOCKED = "Archicad is not answering. A dialog is probably open in it: close it, then try again."
DRAWING = "The person is drawing in Archicad right now, which refuses everything else meanwhile. Nothing was changed."
time_left: ContextVar[Callable[[], float] | None] = ContextVar("time_left", default=None)
own_turn: ContextVar["OwnTurn | None"] = ContextVar("own_turn", default=None)


class NoAnswer(Exception):
    pass


class ConnectionLost(CallFailed):
    def __init__(self) -> None:
        super().__init__("unavailable", "Archicad closed, or its connection was lost.")


class WrongMoment(CallFailed):
    def __init__(self, waiting: Waiting) -> None:
        super().__init__(*(("drawing", DRAWING) if waiting == "drawing" else ("unavailable", BLOCKED)))
        self.waiting: Waiting = waiting


@contextmanager
def waiting_for_the_person(left: Callable[[], float] | None) -> Iterator[None]:
    """What Archicad refuses while the person draws is tried again within this time; without one it fails at once."""
    before = time_left.set(left)
    try:
        yield
    finally:
        time_left.reset(before)


@dataclass
class OwnTurn:
    nobody_asks: asyncio.Event
    waited: float = 0.0

    async def comes(self) -> None:
        since = time.monotonic()
        await self.nobody_asks.wait()
        self.waited += time.monotonic() - since


@contextmanager
def standing_back_until(nobody_asks: asyncio.Event) -> Iterator[OwnTurn]:
    turn = OwnTurn(nobody_asks)
    before = own_turn.set(turn)
    try:
        yield turn
    finally:
        own_turn.reset(before)


@contextmanager
def holding_what_others_need() -> Iterator[None]:
    before = own_turn.set(None)
    try:
        yield
    finally:
        own_turn.reset(before)


@dataclass
class HeldUp:
    waiting: Waiting
    since: float


@dataclass
class ArchicadPort:
    port: int
    version: int
    server: Callable[[], Awaitable[OfficialServer]]
    gate: asyncio.Lock = field(default_factory=asyncio.Lock)
    unchanging: asyncio.Event = field(default_factory=asyncio.Event)
    patience_ends: float | None = None
    change_left: Callable[[], float] | None = None
    held_up: dict[object, HeldUp] = field(default_factory=dict)
    seconds_held_up: float = 0.0
    seconds_answering: float = 0.0
    longest_answer: float = 0.0
    sent_for: dict[str, dict | None] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.unchanging.set()
        self.former_panels = FormerPanels(self.everything)

    @property
    def blocked(self) -> bool:
        return self.patience_ends is not None and time.monotonic() >= self.patience_ends

    @property
    def waiting(self) -> Waiting | None:
        if self.blocked:
            return "question"
        told_from = time.monotonic() - QUESTION_SECONDS
        return next((one.waiting for one in self.held_up.values() if one.since <= told_from), None)

    @property
    def answering(self) -> bool:
        return self.patience_ends is not None

    @contextmanager
    def changing(self, left: Callable[[], float]) -> Iterator[None]:
        """While a change runs, a question on the screen is told soon, and waited for until the change's time is up."""
        self.change_left = left
        self.unchanging.clear()
        try:
            yield
        finally:
            self.change_left = None
            self.unchanging.set()

    async def call(self, command: str, params: dict | None = None, seconds: float = READ_SECONDS) -> dict:
        return dict((await self.answer(command, params, seconds=seconds)).content)

    async def answer(
        self, command: str, params: dict | None = None, page_token: str | None = None, seconds: float = READ_SECONDS
    ) -> ToolAnswer:
        sent = (
            self.sent_for.pop(page_token, params) if page_token else await self.former_panels.left_out(command, params)
        )
        try:
            answer = await self.send(command, sent, page_token, seconds)
        except NoAnswer as error:
            raise CallFailed("unavailable", BLOCKED) from error
        if sent is not params and (following := answer.content.get("next_page_token")):
            self.sent_for[following] = sent
        return answer

    async def send(self, command: str, params: dict | None, page_token: str | None, seconds: float) -> ToolAnswer:
        left, attempt, turn = time_left.get(), object(), own_turn.get()
        try:
            while True:
                if turn is not None:
                    await turn.comes()
                try:
                    return await self._send_once(command, params, page_token, seconds)
                except WrongMoment as refused:
                    if left is None or left() < LAST_LOOK_SECONDS:
                        raise
                    since = self.held_up[attempt].since if attempt in self.held_up else time.monotonic()
                    self.held_up[attempt] = HeldUp(refused.waiting, since)
                await asyncio.sleep(AGAIN_SECONDS)
        finally:
            if held := self.held_up.pop(attempt, None):
                self.seconds_held_up += time.monotonic() - held.since

    async def once_free[Done](self, attempt: Callable[[], Awaitable[Done]]) -> Done:
        """Begins anew what found the person drawing at its last step: they may have changed what it rests on."""
        while True:
            try:
                return await attempt()
            except WrongMoment:
                left = time_left.get()
                if left is None or left() < LAST_LOOK_SECONDS:
                    raise
            await asyncio.sleep(AGAIN_SECONDS)

    async def is_held_up(self) -> bool:
        with waiting_for_the_person(None):
            try:
                await self.call("elements_get_selected_elements", seconds=GATE_SECONDS)
            except CallFailed as error:
                return isinstance(error, WrongMoment)
        return False

    async def _send_once(self, command: str, params: dict | None, page_token: str | None, seconds: float) -> ToolAnswer:
        changes = self.change_left is not None
        if self.change_left is not None:
            seconds = max(LAST_LOOK_SECONDS, self.change_left())
        asked_at = time.monotonic()
        try:
            async with asyncio.timeout(seconds if changes else min(GATE_SECONDS, seconds)):
                await self.gate.acquire()
        except TimeoutError as error:
            raise CallFailed("unavailable", BLOCKED) from error
        phases.sent_after(time.monotonic() - asked_at)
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
        server = await self._running_server()
        started = time.monotonic()
        try:
            answer = await server.call_tool("archicad_call_tool", {"name": command, "arguments": arguments})
            while answer.content.get("status") == RUNNING and "jobHandle" in answer.content:
                answer = await self._finished_job(server, answer.content["jobHandle"])
        except ToolRefused as error:
            raise self._failure(command, str(error)) from error
        except ServerGone as error:
            raise ConnectionLost from error
        finally:
            took = time.monotonic() - started
            self.seconds_answering += took
            self.longest_answer = max(self.longest_answer, took)
        return answer

    async def _running_server(self) -> OfficialServer:
        try:
            return await self.server()
        except ServerGone as error:
            raise ConnectionLost from error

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
        if found["code"] == WRONG_MOMENT and "user input" in found["message"]:
            return WrongMoment("drawing")
        if found["code"] == WRONG_MOMENT and "dialog" in found["message"]:
            return WrongMoment("question")
        if found["code"] == "None":
            return ConnectionLost()
        return CallFailed("archicad", found["message"], refusal=int(found["code"]))

    def _missing(self, command: str) -> CallFailed:
        return CallFailed("refused", f"{command} is not available in Archicad {self.version} with its installed Tapir.")


def canonical(document: Any) -> str:
    return json.dumps(document, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
