from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import time
import uuid
from collections.abc import AsyncIterator
from collections.abc import Callable
from contextlib import asynccontextmanager
from datetime import UTC
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest
import pytest_asyncio
from jsonschema import Draft202012Validator
from jsonschema import FormatChecker
from langgraph.checkpoint.base import empty_checkpoint
from langgraph.checkpoint.memory import InMemorySaver
from starlette.datastructures import QueryParams
from starlette.websockets import WebSocketDisconnect

from agent.auth.errors import AuthError
from agent.auth.request_identity import get_current_user
from agent.common.content_screen import ScreeningRules
from agent.common.fenced_checkpointer import FencedCheckpointer
from agent.common.merged_routes import as_merged_call
from agent.common.steering import current_steer_inbox
from agent.common.wire_interaction import InteractionOption
from agent.common.wire_steps import StatusStep
from agent.common.wire_steps import ToolStep
from agent.common.wire_turn_control import ShownAnswer
from agent.common.wire_v2 import ACCEPTED_CLIENT_FIELDS
from agent.common.wire_v2 import HELLO
from agent.common.wire_v2 import WIRE_EVENT
from agent.common.wire_v2 import AnswerSnapshot
from agent.common.wire_v2 import CancelTurn
from agent.common.wire_v2 import InteractionRequestValue
from agent.common.wire_v2 import KeyedCard
from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import StageValue
from agent.common.wire_v2 import StateSnapshotBody
from agent.common.wire_v2 import StepFinishedBody
from agent.common.wire_v2 import StepStartedBody
from agent.common.wire_v2 import TextMessageContentBody
from agent.common.wire_v2 import TextMessageStartBody
from agent.common.wire_v2 import TurnResult
from agent.common.wire_v2 import WireSource
from agent.common.write_fence import TurnFenced
from agent.common.write_fence import current_write_fence
from agent.core.deep import resume
from agent.core.deep.resume import Reply
from agent.observability import answer_finished
from agent.observability import posthog_client
from agent.observability.langfuse_trace_attributes import IDENTITY_ATTRIBUTES_ENV
from agent.observability.langfuse_trace_attributes import snapshot_contributions
from agent.tools.workspace import client
from agent.turn import annotation_reply
from agent.turn.annotation_reply import note_thread_post
from agent.turn.annotation_reply import settle_thread_reply
from agent.turn.context_client import TurnContextError
from agent.turn.response import answer_message_id
from agent_host import after_terminal_writes
from agent_host import chat_fencing
from agent_host import chat_loops
from agent_host import chat_registry
from agent_host import chat_run
from agent_host import chat_socket
from agent_host import chat_turn
from agent_host import chat_wire
from agent_host import internal_api as chat_socket_internal
from agent_host.chat_auth import authenticate_websocket_connection
from agent_host.chat_auth import configure_websocket_auth
from agent_host.chat_registry import ChatRegistry
from agent_host.chat_socket import ChatSocket
from agent_host.chat_turn import persist_turn_result
from agent_host.conversation_bus import ConversationBus
from agent_host.conversation_bus import InMemoryTransport
from agent_host.conversation_bus import force_multi_replica_for_tests
from agent_host.conversation_bus import reset_bus_for_tests
from agent_host.internal_api import ChatScreening
from agent_host.late_answers import reset_late_answers_for_tests
from agent_host.turn_record import turn_row_metadata

CONV = "conv-1"
_SECRET = "test-envelope-secret"  # pragma: allowlist secret (test signing key)
_DISCONNECT = object()
_NOT_JSON = object()
USERS = {"tok-asker": {"sub": "user_asker", "name": "Anna Asker"}, "tok-colleague": {"sub": "user_colleague"}}


class _Validator:
    def can_handle(self, token: str) -> bool:
        return True

    async def validate(self, token: str) -> tuple[dict | None, str | None]:
        user = USERS.get(token)
        return (dict(user), None) if user else (None, "token_invalid")


class FakeSocket:
    def __init__(self, *, token: str | None = "tok-asker", query: str = "v=2", headers: list | None = None) -> None:
        raw = [(b"host", b"aiq-agent"), *(headers or [])]
        if token:
            raw.append((b"authorization", f"Bearer {token}".encode()))
        self.scope = {"type": "websocket", "path": "/websocket", "headers": raw, "client": ("127.0.0.1", 1)}
        self.query_params = QueryParams(query)
        self.inbox: asyncio.Queue[Any] = asyncio.Queue()
        self.frames: list[dict] = []
        self.sent: list[dict] = []
        self.accepted = False
        self.closed_with: int | None = None

    async def accept(self) -> None:
        self.accepted = True

    async def close(self, code: int = 1000) -> None:
        self.closed_with = code

    async def receive_json(self) -> Any:
        item = await self.inbox.get()
        if item is _DISCONNECT:
            raise WebSocketDisconnect(1000)
        if item is _NOT_JSON:
            raise json.JSONDecodeError("Expecting value", "<frame>", 0)
        return item

    async def send_json(self, frame: dict) -> None:
        self.frames.append(frame)
        if frame.get("name") == "hello":
            HELLO.validate_python(frame)
            return
        WIRE_EVENT.validate_python(frame)
        self.sent.append(frame)

    def client(self, **message: Any) -> None:
        self.inbox.put_nowait({"v": 2, "conversation_id": CONV, **message})

    def events(self, turn_id: str = "t1") -> list[dict]:
        return [frame for frame in self.sent if frame["turn_id"] == turn_id and frame["seq"] > 0]

    def rejected(self) -> list[dict]:
        return [frame["value"] for frame in self.sent if frame["seq"] == 0]


Turn = Callable[[Any], AsyncIterator[Any]]


class FakeSessions:
    def __init__(self, turn: Turn) -> None:
        self.turn = turn
        self.opened: list[dict] = []

    @asynccontextmanager
    async def session(self, **kwargs: Any):
        self.opened.append(kwargs)

        @asynccontextmanager
        async def run(payload):
            yield SimpleNamespace(result_stream=lambda: self.turn(payload))

        yield SimpleNamespace(run=run)


def _finished(request, text: str = "Antwort [1].", outcome: str = "answered", **result: Any) -> RunFinishedBody:
    message_id = answer_message_id(request.conversation_id, request.message_id)
    return RunFinishedBody(outcome=outcome, result=TurnResult(message_id=message_id, text=text, **result))


async def answering(request):
    yield StepFinishedBody(step=StatusStep(id="status:documents", slot="documents", key="status.documents.session"))
    yield TextMessageStartBody(message_id="m")
    yield TextMessageContentBody(message_id="m", delta="Antwort [1].")
    yield _finished(request, sources=[WireSource(content="c", number=1)])


class Gate:
    def __init__(self) -> None:
        self.release = asyncio.Event()
        self.calls = 0
        self.torn_down = False

    async def turn(self, request):
        try:
            yield TextMessageStartBody(message_id="m")
            yield TextMessageContentBody(message_id="m", delta="Nach § 87 [2] ")
            while not self.release.is_set():
                self.calls += 1
                await asyncio.sleep(0.01)  # the model call
            yield _finished(request, text="done")
        finally:
            self.torn_down = True


async def until(condition: Callable[[], bool], timeout: float = 30.0) -> None:
    deadline = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < deadline, "condition never held"
        await asyncio.sleep(0.005)


def _envelope(payload: dict, *, secret: str = _SECRET) -> list[tuple[bytes, bytes]]:
    raw = json.dumps(payload)
    header = base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")
    signature = hmac.new(secret.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return [(b"x-request-context", header.encode()), (b"x-request-context-sig", signature.encode())]


@pytest.fixture(autouse=True)
def _wiring(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", _SECRET)
    configure_websocket_auth(validators=[_Validator()])
    reset_bus_for_tests()
    reset_late_answers_for_tests()
    persisted: list[dict] = []

    async def post(**kwargs):
        persisted.append(kwargs)
        return True

    monkeypatch.setattr(chat_turn, "post_internal_conversation_message", post)
    yield persisted
    configure_websocket_auth()
    reset_bus_for_tests()


@pytest.fixture
def persisted(_wiring) -> list[dict]:
    return _wiring


class Harness:
    def __init__(self, turn: Turn, registry: ChatRegistry | None = None) -> None:
        self.sessions = FakeSessions(turn)
        self.registry = registry or ChatRegistry()
        self.tasks: list[asyncio.Task] = []

    def connect(self, **socket: Any) -> FakeSocket:
        sock = FakeSocket(**socket)
        self.tasks.append(asyncio.create_task(ChatSocket(sock, self.sessions, self.registry).serve()))
        return sock

    async def close(self) -> None:
        turns = [turn.task for turn in self.registry._turns.values() if turn.task is not None]
        for task in [*self.tasks, *turns]:
            task.cancel()
        await asyncio.gather(*self.tasks, *turns, return_exceptions=True)
        await asyncio.gather(*after_terminal_writes.PERSIST_TASKS, return_exceptions=True)


@pytest_asyncio.fixture(loop_scope="function")
async def harness():
    made: list[Harness] = []

    def make(turn: Turn = answering, registry: ChatRegistry | None = None) -> Harness:
        made.append(Harness(turn, registry))
        return made[-1]

    yield make
    for h in made:
        await h.close()


def _last(sock: FakeSocket, turn_id: str = "t1") -> str | None:
    events = sock.events(turn_id)
    return events[-1]["type"] if events else None


def _types(events: list[dict]) -> list[str]:
    return [event.get("name", event["type"]) for event in events]


async def test_nat_s_socket_objects_are_nat_s_own_and_the_route_is_ours(monkeypatch):
    from fastapi import FastAPI

    from agent_host.plugin import AgentHostConfig
    from agent_host.plugin import AgentHostWorker
    from nat.data_models.config import Config
    from nat.data_models.config import GeneralConfig
    from nat.data_models.step_adaptor import StepAdaptorMode
    from nat.front_ends.fastapi import fastapi_front_end_plugin_worker as worker_module
    from nat.front_ends.fastapi import message_handler
    from nat.front_ends.fastapi.fastapi_front_end_plugin_worker import FastApiFrontEndPluginWorker
    from nat.front_ends.fastapi.routes import websocket as websocket_routes

    config = AgentHostConfig()
    assert config.workflow.websocket_path is None
    assert config.step_adaptor.mode == StepAdaptorMode.OFF

    monkeypatch.setenv("NAT_CONFIG_FILE", "configs/config_oib_openrouter.yml")
    monkeypatch.setenv("PROCESS_ROLE", "chat")
    worker = AgentHostWorker(Config(general=GeneralConfig(front_end=config)))
    session_manager = object()
    monkeypatch.setattr(worker, "_create_chat_session_manager", AsyncMock(return_value=session_manager))
    monkeypatch.setattr(FastApiFrontEndPluginWorker, "add_routes", AsyncMock())
    monkeypatch.setattr(worker, "_schedule_internal_api_check", lambda: None)
    monkeypatch.setattr(worker, "_install_signal_handlers", lambda: None)
    app = FastAPI()

    before = list(app.routes)
    await websocket_routes.add_websocket_routes(worker, app, config.workflow, session_manager)
    assert app.routes == before  # the runtime mounts no socket
    await worker.add_routes(app, builder=object())

    sockets = [route for route in app.routes if route.path == "/websocket"]
    assert len(sockets) == 1
    assert sockets[0].endpoint.__module__ == "agent_host.chat_socket"
    assert websocket_routes.websocket_endpoint.__module__ == "nat.front_ends.fastapi.routes.websocket"
    assert websocket_routes.WebSocketMessageHandler is message_handler.WebSocketMessageHandler
    assert worker_module.WebSocketMessageHandler is message_handler.WebSocketMessageHandler


def test_a_config_that_asks_nat_for_a_socket_is_refused():
    from agent_host.plugin import AgentHostConfig

    workflow = {**AgentHostConfig().workflow.model_dump(), "websocket_path": "/websocket"}
    with pytest.raises(ValueError, match="websocket_path"):
        AgentHostConfig(workflow=workflow)


@pytest.mark.parametrize("query", ["", "v=1", "v=3"])
async def test_any_other_wire_version_is_closed_4426(harness, query):
    sock = harness().connect(query=query)
    await until(lambda: sock.closed_with is not None)

    assert sock.accepted  # accepted first, or the browser sees 1006 instead of the code
    assert sock.closed_with == 4426
    assert sock.frames == []  # no hello: the page is told it is old, not that the server is current


async def test_the_first_frame_is_hello_before_any_client_message(harness, monkeypatch):
    monkeypatch.setenv("GIT_SHA", "abc1234")
    sock = harness().connect()
    await until(lambda: sock.frames)

    [hello] = sock.frames
    assert hello["v"] == 2
    assert hello["type"] == "CUSTOM"
    assert hello["name"] == "hello"
    assert hello["value"] == {"build": "abc1234", "accepts": list(ACCEPTED_CLIENT_FIELDS)}
    assert "user_message.posthog_session_id" in hello["value"]["accepts"]
    assert not {"conversation_id", "turn_id", "seq"} & hello.keys()
    assert sock.sent == []

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events())
    assert sock.frames[0] is hello  # and it stays the first


async def test_the_handshake_resolves_the_verified_user():
    sock = FakeSocket(token="tok-asker")
    assert await authenticate_websocket_connection(sock) == {"sub": "user_asker", "name": "Anna Asker"}

    internal = FakeSocket(token=None)
    assert (await authenticate_websocket_connection(internal))["type"] == "internal"


def test_a_forged_envelope_binds_nothing():
    forged = FakeSocket(headers=_envelope({"conversationId": "conv-b"}, secret="not-the-secret"))

    socket = ChatSocket(forged, session_manager=None, registry=ChatRegistry())

    assert (socket.envelope_present, socket.bound) == (False, None)


async def test_a_message_for_another_conversation_is_refused_and_runs_nothing(harness):
    h = harness()
    sock = h.connect(headers=_envelope({"conversationId": "conv-a", "userId": "user_asker"}))

    sock.inbox.put_nowait(
        {"v": 2, "type": "user_message", "conversation_id": "conv-b", "message_id": "t1", "text": "?"}
    )
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "user_message", "code": "conversation_mismatch"}]
    assert h.sessions.opened == []

    sock.inbox.put_nowait(
        {"v": 2, "type": "user_message", "conversation_id": "conv-a", "message_id": "t2", "text": "?"}
    )
    await until(lambda: h.sessions.opened)  # the socket stays open for the right one


async def test_a_signed_socket_without_a_conversation_serves_none(harness):
    h = harness()
    sock = h.connect(headers=_envelope({"userId": "user_asker"}))

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.rejected())

    assert sock.rejected()[0]["code"] == "conversation_mismatch"


async def test_off_the_bff_the_first_named_conversation_binds_the_socket(harness):
    h = harness()
    sock = h.connect(token=None)

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events())
    sock.inbox.put_nowait({"v": 2, "type": "cancel_turn", "conversation_id": "conv-other", "turn_id": "t1"})
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "cancel_turn", "code": "conversation_mismatch"}]


async def test_an_expired_token_runs_nothing_and_says_so(harness):
    USERS["tok-expired"] = {"sub": "user_asker", "exp": time.time() - 1}
    h = harness()
    sock = h.connect(token="tok-expired")

    sock.client(type="user_message", message_id="t1", text="?")
    sock.client(type="user_message", message_id="t2", text="?", context_only=True)
    await until(lambda: len(sock.rejected()) == 2)

    assert {value["code"] for value in sock.rejected()} == {"auth_expired"}
    assert h.sessions.opened == []


async def test_a_malformed_message_is_refused(harness):
    h = harness()
    sock = h.connect()

    sock.client(type="user_message", message_id="t1", text="?", include_shelves=["office_shelf"])
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "user_message", "code": "invalid_message"}]
    assert h.sessions.opened == []


async def test_a_message_this_wire_does_not_have_is_answered_never_dropped(harness):
    h = harness()
    sock = h.connect()

    sock.client(type="dance", turn_id="t9")
    sock.inbox.put_nowait("not an object")
    sock.inbox.put_nowait(_NOT_JSON)
    await until(lambda: len(sock.rejected()) == 3)

    assert [value["of"] for value in sock.rejected()] == ["unknown"] * 3
    assert {value["code"] for value in sock.rejected()} == {"invalid_message"}
    assert sock.sent[0]["turn_id"] == "t9"
    assert h.sessions.opened == []

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events())  # the socket serves on


async def test_a_turn_is_run_started_then_what_the_workflow_yields_in_seq_order(harness, persisted):
    h = harness()
    sock = h.connect()

    sock.client(type="user_message", message_id="t1", text="Wie lang?")
    await until(lambda: persisted)

    events = sock.events()
    assert [event["seq"] for event in events] == [1, 2, 3, 4, 5]
    assert _types(events) == [
        "RUN_STARTED",
        "STEP_FINISHED",
        "TEXT_MESSAGE_START",
        "TEXT_MESSAGE_CONTENT",
        "RUN_FINISHED",
    ]
    assert events[0]["message_id"] == answer_message_id(CONV, "t1")
    opened = h.sessions.opened[0]
    assert opened["user_id"] == "user_asker"  # the runtime's Context.user_id and span user.id: the verified subject
    assert (opened["conversation_id"], opened["user_message_id"]) == (CONV, "t1")
    assert persisted[0]["message_id"] == answer_message_id(CONV, "t1")
    assert persisted[0]["metadata"] == {
        "sources": [{"content": "c", "number": 1}],
        "trace_id": uuid.UUID(answer_message_id(CONV, "t1")).hex,
    }


async def test_the_workflow_runs_in_the_trace_its_answer_row_names(harness, persisted):
    from nat.plugin_api import ContextState

    seen: list[int | None] = []

    async def recording(request):
        seen.append(ContextState.get().workflow_trace_id.get())
        yield _finished(request)

    h = harness(recording)
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: persisted)

    answer = uuid.UUID(answer_message_id(CONV, "t1"))
    assert seen == [answer.int]
    assert persisted[0]["metadata"]["trace_id"] == answer.hex == f"{seen[0]:032x}"


async def test_a_second_message_for_the_running_turn_is_a_duplicate(harness):
    gate = Gate()
    h = harness(gate.turn)
    sock = h.connect()

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "user_message", "code": "duplicate_turn"}]
    assert len(h.sessions.opened) == 1


async def test_a_newer_question_supersedes_and_stops_the_stale_turn(harness):
    gate = Gate()
    h = harness(gate.turn)
    sock = h.connect()

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    sock.client(type="user_message", message_id="t2", text="!")
    await until(lambda: any(e["type"] == "RUN_FINISHED" for e in sock.events("t1")))

    assert sock.events("t1")[-1]["outcome"] == "cancelled"
    assert sock.events("t2")[0]["type"] == "RUN_STARTED"


class SlowToStop:
    def __init__(self, stubborn: str) -> None:
        self.stubborn = stubborn
        self.teardown = asyncio.Event()
        self.ran: list[str] = []

    async def turn(self, request):
        self.ran.append(request.message_id)
        try:
            yield TextMessageStartBody(message_id="m")
            yield TextMessageContentBody(message_id="m", delta="Der Fluchtweg ist 35 m lang.")
            await asyncio.Event().wait()
        finally:
            if request.message_id == self.stubborn:
                await self.teardown.wait()


async def test_the_newest_of_two_waiting_questions_is_the_one_that_runs(harness):
    slow = SlowToStop("t1")
    h = harness(slow.turn, ChatRegistry(force_multi_replica_for_tests(InMemoryTransport())))
    first, second, third = h.connect(), h.connect(), h.connect()

    first.client(type="user_message", message_id="t1", text="a")
    await until(lambda: "t1" in slow.ran)
    second.client(type="user_message", message_id="t2", text="b")
    await asyncio.sleep(0.05)
    third.client(type="user_message", message_id="t3", text="c")
    await asyncio.sleep(0.05)
    slow.teardown.set()

    await until(lambda: "t3" in slow.ran, timeout=5)
    assert third.rejected() == []


async def test_a_second_stop_keeps_what_the_first_one_was_saving(harness, persisted, monkeypatch):
    closing, sent = asyncio.Event(), asyncio.Event()
    finish = chat_turn.RunningTurn.finish

    async def slow_finish(self, finished):
        closing.set()
        await sent.wait()
        await finish(self, finished)

    monkeypatch.setattr(chat_turn.RunningTurn, "finish", slow_finish)
    sock = harness(Gate().turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: "TEXT_MESSAGE_CONTENT" in _types(sock.events()))

    sock.client(type="cancel_turn", turn_id="t1")
    await until(closing.is_set)
    sock.client(type="cancel_turn", turn_id="t1")
    await asyncio.sleep(0.05)
    sent.set()

    await until(lambda: _last(sock) in ("RUN_FINISHED", "RUN_ERROR"))
    assert sock.events()[-1]["outcome"] == "cancelled"
    await until(lambda: bool(persisted))
    assert "§ 87" in persisted[0]["text"]


@pytest.mark.parametrize(
    ("raised", "code"),
    [
        (RuntimeError("upstream model timed out"), "workflow_error"),
        (AuthError("token_expired", "gone"), "auth_error"),
        (TurnContextError("refused", status=403), "access_lost"),
        (TurnContextError("refused", status=404), "access_lost"),
        (TurnContextError("refused", status=500), "workflow_error"),
        (TurnContextError("refused", status=503), "workflow_error"),
        (TurnContextError("unreachable"), "workflow_error"),
    ],
)
async def test_a_failed_turn_ends_with_run_error_and_is_not_persisted(harness, persisted, raised, code):
    async def failing(request):
        yield TextMessageStartBody(message_id="m")
        raise raised

    sock = harness(failing).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events() and _last(sock) == "RUN_ERROR")

    assert sock.events()[-1]["code"] == code
    assert persisted == []


async def test_a_turn_that_yields_no_result_still_ends(harness):
    async def silent(request):
        yield TextMessageStartBody(message_id="m")

    sock = harness(silent).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_ERROR")

    assert sock.events()[-1]["code"] == "workflow_error"


async def test_a_context_only_line_is_remembered_and_answers_nothing(harness, monkeypatch):
    stored: list[tuple[str, str]] = []

    async def append(thread_id, text):
        stored.append((thread_id, text))
        return True

    monkeypatch.setattr(chat_socket, "append_conversation_context", append)
    h = harness()
    sock = h.connect()

    sock.client(type="user_message", message_id="t1", text="Atrium ist eigen.", context_only=True, author_name="X")
    await until(lambda: stored)

    assert stored == [(CONV, "Anna Asker: Atrium ist eigen.")]
    assert h.sessions.opened == []
    assert sock.sent == []


async def test_the_heartbeat_is_stamped_on_the_turn_and_stops_at_the_terminal(harness, monkeypatch):
    monkeypatch.setattr(chat_run, "TURN_HEARTBEAT_SECONDS", 0.02)
    gate = Gate()
    h = harness(gate.turn)
    sock = h.connect()

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: "heartbeat" in _types(sock.events()))
    gate.release.set()
    await until(lambda: sock.events()[-1]["type"] == "RUN_FINISHED")
    await asyncio.sleep(0.06)

    events = sock.events()
    assert [event["seq"] for event in events] == list(range(1, len(events) + 1))
    assert _types(events)[-1] == "RUN_FINISHED"
    assert next(e for e in events if e.get("name") == "heartbeat")["value"] == {"every_ms": 20}


async def test_the_asker_s_stop_cancels_the_run_and_keeps_what_was_read(harness, persisted):
    gate = Gate()
    h = harness(gate.turn)
    sock = h.connect()

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls and "TEXT_MESSAGE_CONTENT" in _types(sock.events()))
    sock.client(type="cancel_turn", turn_id="t1")
    await until(lambda: persisted)
    calls_at_stop = gate.calls
    await asyncio.sleep(0.05)

    assert gate.torn_down
    assert gate.calls == calls_at_stop  # no model call after the Stop
    terminal = sock.events()[-1]
    assert (terminal["type"], terminal["outcome"]) == ("RUN_FINISHED", "cancelled")
    assert terminal["result"]["text"] == "Nach § 87"  # the pending [2] has no source
    assert persisted[0]["metadata"] == {"stopped": True, "trace_id": uuid.UUID(answer_message_id(CONV, "t1")).hex}
    assert persisted[0]["text"] == "Nach § 87"


class Reading:
    SEEN, UNSEEN = "Gesehen [2] bis hier.", " Was der Leser nie sah."

    async def turn(self, request):
        yield TextMessageStartBody(message_id="m")
        yield TextMessageContentBody(message_id="m", delta=self.SEEN)
        yield TextMessageContentBody(message_id="m", delta=self.UNSEEN)
        await asyncio.sleep(3600)

    @classmethod
    def all_on_screen(cls, sock: FakeSocket) -> bool:
        return any(e.get("delta") == cls.UNSEEN for e in sock.events())

    @classmethod
    def shown(cls, sock: FakeSocket) -> dict:
        first = next(e for e in sock.events() if e.get("delta") == cls.SEEN)
        return {"seq": first["seq"], "chars": len(cls.SEEN)}


async def test_the_asker_s_stop_keeps_exactly_what_was_on_their_screen(harness, persisted):
    reading = Reading()
    sock = harness(reading.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: Reading.all_on_screen(sock))

    sock.client(type="cancel_turn", turn_id="t1", shown=Reading.shown(sock))
    await until(lambda: persisted)

    terminal = sock.events()[-1]
    assert (terminal["outcome"], terminal["result"]["text"]) == ("cancelled", "Gesehen bis hier.")
    assert persisted[0]["text"] == "Gesehen bis hier."
    assert persisted[0]["metadata"]["stopped"] is True


async def test_a_stop_that_says_nothing_shown_keeps_everything_streamed(harness, persisted):
    reading = Reading()
    sock = harness(reading.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: Reading.all_on_screen(sock))

    sock.client(type="cancel_turn", turn_id="t1")
    await until(lambda: persisted)

    assert persisted[0]["text"] == "Gesehen bis hier. Was der Leser nie sah."


async def test_a_stop_relayed_to_the_owner_keeps_what_the_asker_saw(harness, persisted):
    owner, relay, _ = _replicas()
    reading = Reading()
    asker = harness(reading.turn, owner).connect()
    asker_elsewhere = harness(reading.turn, relay).connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: Reading.all_on_screen(asker))
    await asyncio.sleep(0.02)  # the owner's input subscription lands

    asker_elsewhere.client(type="cancel_turn", turn_id="t1", shown=Reading.shown(asker))
    await until(lambda: persisted)

    assert persisted[0]["text"] == "Gesehen bis hier."


def test_a_relayed_stop_carries_shown_beside_the_message_so_an_older_owner_still_parses_it():
    message = CancelTurn(conversation_id=CONV, turn_id="t1", shown=ShownAnswer(seq=3, chars=10))

    relayed = chat_socket._relayable(message)

    assert "shown" not in relayed
    assert relayed == {"v": 2, "type": "cancel_turn", "conversation_id": CONV, "turn_id": "t1"}


@pytest.mark.parametrize(
    ("payload", "shown"),
    [
        ({"shown": {"seq": 3, "chars": 10}}, ShownAnswer(seq=3, chars=10)),
        ({}, None),  # an older relay
        ({"shown": {"seq": -1}}, None),  # malformed: the Stop still counts, the cut does not
    ],
)
def test_the_owner_reads_the_relayed_shown_position_leniently(payload, shown):
    assert chat_registry._relayed_shown(payload) == shown


async def test_a_colleague_s_stop_is_refused_and_the_turn_runs_on(harness):
    gate = Gate()
    h = harness(gate.turn)
    asker = h.connect()
    colleague = h.connect(token="tok-colleague")

    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    colleague.client(type="cancel_turn", turn_id="t1")
    await until(lambda: colleague.rejected())

    rejected = colleague.sent[-1]
    assert (rejected["seq"], rejected["value"]["code"]) == (0, "not_asker")
    assert not gate.torn_down
    gate.release.set()
    await until(lambda: asker.events()[-1]["type"] == "RUN_FINISHED")
    assert asker.events()[-1]["outcome"] == "answered"


async def test_a_stop_for_no_running_turn_is_turn_not_found(harness):
    sock = harness().connect()
    sock.client(type="cancel_turn", turn_id="t9")
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "cancel_turn", "code": "turn_not_found"}]


def _replicas(transport: InMemoryTransport | None = None) -> tuple[ChatRegistry, ChatRegistry, ConversationBus]:
    owner_bus = force_multi_replica_for_tests(transport)
    relay_bus = ConversationBus(owner_bus._t, replica_id="relay")
    return ChatRegistry(owner_bus), ChatRegistry(relay_bus), relay_bus


async def test_a_stop_received_by_another_replica_is_authorised_by_the_owner(harness):
    owner, relay, _ = _replicas()
    gate = Gate()
    on_owner = harness(gate.turn, owner)
    on_relay = harness(gate.turn, relay)
    asker = on_owner.connect()
    colleague_elsewhere = on_relay.connect(token="tok-colleague")
    asker_elsewhere = on_relay.connect()

    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    await asyncio.sleep(0.02)  # the owner's input subscription lands
    colleague_elsewhere.client(type="cancel_turn", turn_id="t1")
    await asyncio.sleep(0.05)
    assert not gate.torn_down  # the owner checked the subject again

    asker_elsewhere.client(type="cancel_turn", turn_id="t1")
    await until(lambda: gate.torn_down)
    await until(lambda: asker.events()[-1]["type"] == "RUN_FINISHED")
    assert asker.events()[-1]["outcome"] == "cancelled"


async def test_an_answer_to_a_turn_that_is_still_working_meets_no_question(harness):
    gate = Gate()
    sock = harness(gate.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    sock.client(type="interaction_response", turn_id="t1", interaction_id="ask_01", answer={"text": "x"})
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "interaction_response", "code": "no_pending_interaction"}]
    gate.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")
    assert sock.events()[-1]["outcome"] == "answered"


_OPEN_QUESTION = InteractionRequestValue(
    interaction_id="ask_01",
    input="choice",
    text="Welches Modell?",
    options=[InteractionOption(id="1", label="Castle.ifc"), InteractionOption(id="2", label="Institute.ifc")],
    expires_at=0,
)


def _stops_on_a_question(seen: list[dict]):
    async def turn(request):
        seen.append(
            {
                "request": request,
                "reply": resume._REPLY.get(),
                "inbox": current_steer_inbox(),
                "fence": current_write_fence(),
                "user": get_current_user(),
            }
        )
        if resume._REPLY.get() is None and request.message_id == "t1":
            yield _finished(
                request, text=_OPEN_QUESTION.text, outcome="awaiting_input", pending_interaction=_OPEN_QUESTION
            )
            return
        yield _finished(request, text="Gewählt.")

    return turn


async def test_a_question_left_open_ends_its_turn_and_its_row_keeps_the_question(harness, persisted):
    sock = harness(_stops_on_a_question([])).connect()

    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")
    await until(lambda: bool(persisted))

    assert sock.events()[-1]["outcome"] == "awaiting_input"
    assert persisted[0]["text"] == "Welches Modell?"
    assert persisted[0]["message_type"] == "prompt"
    assert persisted[0]["metadata"]["pending_interaction"]["interaction_id"] == "ask_01"


async def test_a_reply_to_an_ended_turn_runs_as_a_turn_of_its_own_with_every_turn_binding(harness):
    seen: list[dict] = []
    sock = harness(_stops_on_a_question(seen)).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    sock.client(type="interaction_response", turn_id="t1", interaction_id="ask_01", answer={"option_id": "2"})
    await until(lambda: len(seen) == 2)
    reply_id = seen[1]["request"].message_id
    await until(lambda: _last(sock, reply_id) == "RUN_FINISHED")

    assert sock.rejected() == []
    assert seen[1]["reply"] == Reply(interaction_id="ask_01", text="2")
    assert seen[1]["request"].text == "2"
    assert seen[1]["inbox"] is not None and seen[1]["inbox"] is not seen[0]["inbox"]
    assert seen[1]["user"] == seen[0]["user"]
    assert sock.events(reply_id)[0]["type"] == "RUN_STARTED"
    assert sock.events(reply_id)[-1]["outcome"] == "answered"


async def test_a_reply_that_arrives_while_the_ended_turn_still_cleans_up_runs_as_its_own_turn(harness, monkeypatch):
    cleanup = asyncio.Event()
    held: list[bool] = []
    stop_background = chat_run._stop_background

    async def slow_first_cleanup(*tasks):
        if not held:
            held.append(True)
            await cleanup.wait()
        await stop_background(*tasks)

    monkeypatch.setattr(chat_run, "_stop_background", slow_first_cleanup)
    seen: list[dict] = []
    h = harness(_stops_on_a_question(seen))
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED" and held)
    assert h.registry._turns[CONV].wire.finished

    sock.client(type="interaction_response", turn_id="t1", interaction_id="ask_01", answer={"option_id": "2"})
    await until(lambda: len(seen) == 2 or bool(sock.rejected()))
    reply_id = seen[-1]["request"].message_id
    await until(lambda: _last(sock, reply_id) == "RUN_FINISHED" or bool(sock.rejected()))
    cleanup.set()
    await until(lambda: CONV not in h.registry._turns)

    assert sock.rejected() == []
    assert seen[1]["reply"] == Reply(interaction_id="ask_01", text="2")
    assert sock.events(reply_id)[-1]["outcome"] == "answered"


async def test_a_reply_sent_twice_runs_once(harness):
    seen: list[dict] = []
    sock = harness(_stops_on_a_question(seen)).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    for _ in range(2):
        sock.client(type="interaction_response", turn_id="t1", interaction_id="ask_01", answer={"option_id": "2"})
    await until(lambda: sock.rejected())
    await until(lambda: len(seen) == 2 and _last(sock, seen[1]["request"].message_id) == "RUN_FINISHED")

    assert sock.rejected() == [{"of": "user_message", "code": "duplicate_turn"}]
    assert len(seen) == 2


async def test_a_typed_message_while_a_question_is_open_is_an_ordinary_turn(harness):
    seen: list[dict] = []
    sock = harness(_stops_on_a_question(seen)).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    sock.client(type="user_message", message_id="t2", text="Andere Frage")
    await until(lambda: _last(sock, "t2") == "RUN_FINISHED")

    assert seen[1]["reply"] is None
    assert seen[1]["request"].text == "Andere Frage"


def _keeps_the_write_of_the_question_open(sock: FakeSocket, monkeypatch) -> asyncio.Event:
    returns = asyncio.Event()
    send = sock.send_json

    async def send_json(frame: dict) -> None:
        await send(frame)
        if frame.get("type") == "RUN_FINISHED" and frame["turn_id"] == "t1":
            await returns.wait()

    monkeypatch.setattr(sock, "send_json", send_json)
    return returns


@pytest.mark.parametrize(
    "at_once",
    [
        {"type": "interaction_response", "turn_id": "t1", "interaction_id": "ask_01", "answer": {"text": "Castle"}},
        {"type": "user_message", "message_id": "t2", "text": "Andere Frage"},
        {"type": "user_message", "message_id": "t2", "text": "@agent?", "if_idle": True},
    ],
    ids=["typed answer", "next message", "if_idle message"],
)
async def test_what_a_window_sends_as_soon_as_it_has_the_question_runs(harness, persisted, monkeypatch, at_once):
    seen: list[dict] = []
    sock = harness(_stops_on_a_question(seen)).connect()
    write_returns = _keeps_the_write_of_the_question_open(sock, monkeypatch)
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")
    question_seen = datetime.now(UTC)

    sock.client(**at_once)
    await until(lambda: len(seen) == 2 or bool(sock.rejected()))
    write_returns.set()

    assert sock.rejected() == []
    next_turn = seen[1]["request"].message_id
    await until(lambda: _last(sock, next_turn) == "RUN_FINISHED")
    assert [e["outcome"] for e in sock.events() if e["type"] == "RUN_FINISHED"] == ["awaiting_input"]
    await until(lambda: len(persisted) == 2)
    assert sorted(row["message_type"] for row in persisted) == ["agent_response", "prompt"]
    question = next(row for row in persisted if row["message_type"] == "prompt")
    assert datetime.fromisoformat(question["created_at"]) <= question_seen, "the reply would sort above its question"


async def test_with_a_shared_bus_a_typed_answer_waits_for_the_ending_turn_s_marker(harness, monkeypatch):
    seen: list[dict] = []
    h = harness(_stops_on_a_question(seen), ChatRegistry(force_multi_replica_for_tests(InMemoryTransport())))
    sock = h.connect()
    write_returns = _keeps_the_write_of_the_question_open(sock, monkeypatch)
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    sock.client(type="interaction_response", turn_id="t1", interaction_id="ask_01", answer={"text": "Castle"})
    await until(lambda: CONV in h.registry._newest_waiting or bool(sock.rejected()))
    write_returns.set()
    await until(lambda: len(seen) == 2 or bool(sock.rejected()))

    assert sock.rejected() == []
    assert seen[1]["reply"] == Reply(interaction_id="ask_01", text="Castle", typed=True)


async def test_attach_replays_after_the_cursor_and_then_goes_live(harness):
    gate = Gate()
    h = harness(gate.turn)
    first = h.connect()
    first.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    first.inbox.put_nowait(_DISCONNECT)

    second = h.connect()
    second.client(type="attach", turn_id="t1", after_seq=1)
    await until(lambda: len(second.events()) == 2)
    gate.release.set()
    await until(lambda: second.events()[-1]["type"] == "RUN_FINISHED")

    seqs = [event["seq"] for event in second.events()]
    assert seqs == list(range(2, seqs[-1] + 1))  # no duplicate, no gap


async def test_attach_splices_a_live_frame_that_arrives_during_the_replay(harness, monkeypatch):
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    on_owner = harness(gate.turn, owner)
    first = on_owner.connect()
    first.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    real_replay = relay_bus.replay_turn

    async def slow_replay(conversation_id, turn_id):
        frames = await real_replay(conversation_id, turn_id)
        gate.release.set()  # the terminal is published while the replay is in flight
        await until(lambda: owner.running(CONV) is None)
        return frames

    monkeypatch.setattr(relay_bus, "replay_turn", slow_replay)
    second = harness(gate.turn, relay).connect()
    second.client(type="attach", turn_id="t1", after_seq=0)
    await until(lambda: second.events() and second.events()[-1]["type"] == "RUN_FINISHED")

    seqs = [event["seq"] for event in second.events()]
    assert seqs == list(range(1, seqs[-1] + 1))


async def test_attach_on_another_replica_cannot_miss_a_frame_while_its_relay_subscribes(harness, monkeypatch):
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    on_owner = harness(gate.turn, owner)
    asker = on_owner.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    real_subscribe = relay_bus.subscribe_frames

    async def slow_subscribe(conversation_id, *args, **kwargs):
        await asyncio.sleep(0.1)  # SUBSCRIBE is a round trip, and it ran after the XRANGE
        async for envelope in real_subscribe(conversation_id, *args, **kwargs):
            yield envelope

    monkeypatch.setattr(relay_bus, "subscribe_frames", slow_subscribe)
    elsewhere = harness(gate.turn, relay).connect()
    elsewhere.client(type="attach", turn_id="t1", after_seq=0)
    await until(lambda: elsewhere.events())
    gate.release.set()  # the terminal goes out right after the replay was read

    await until(lambda: "RUN_FINISHED" in _types(elsewhere.events()))
    seqs = [event["seq"] for event in elsewhere.events()]
    assert seqs == list(range(1, seqs[-1] + 1))


@pytest.mark.parametrize("second_window_on", ["the owner", "another replica"])
async def test_two_windows_on_one_chat_both_read_the_answer_to_its_end(harness, second_window_on):
    owner, relay, _ = _replicas()
    gate = Gate()
    on_owner = harness(gate.turn, owner)
    asker = on_owner.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    elsewhere = on_owner if second_window_on == "the owner" else harness(gate.turn, relay)
    windows = [asker, elsewhere.connect(), elsewhere.connect()]
    for window in windows[1:]:
        window.client(type="attach", turn_id="t1", after_seq=0)
        await until(lambda window=window: len(window.events()) == 3)
    gate.release.set()

    for window in windows:
        await until(lambda window=window: _last(window) == "RUN_FINISHED")
        seqs = [event["seq"] for event in window.events()]
        assert seqs == list(range(1, seqs[-1] + 1))


async def test_an_open_window_of_another_person_does_not_read_along(harness):
    h = harness(answering)
    colleague, asker = h.connect(token="tok-colleague"), h.connect()
    colleague.client(type="user_message", message_id="t0", text="?")
    await until(lambda: _last(colleague, "t0") == "RUN_FINISHED")

    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(asker) == "RUN_FINISHED")

    assert colleague.events() == []


@pytest.mark.parametrize("second_window_on", ["the owner", "another replica"])
async def test_closing_one_window_leaves_the_other_reading(harness, second_window_on):
    owner, relay, _ = _replicas()
    gate = Gate()
    on_owner = harness(gate.turn, owner)
    asker = on_owner.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    elsewhere = on_owner if second_window_on == "the owner" else harness(gate.turn, relay)
    stays, closes = elsewhere.connect(), elsewhere.connect()
    for window in (stays, closes):
        window.client(type="attach", turn_id="t1", after_seq=0)
        await until(lambda window=window: window.events())
    closes.inbox.put_nowait(_DISCONNECT)
    await until(lambda: elsewhere.tasks[-1].done())
    gate.release.set()

    await until(lambda: _last(stays) == "RUN_FINISHED")


async def test_a_window_that_takes_no_bytes_does_not_hold_up_the_other(harness, monkeypatch):
    monkeypatch.setattr(chat_registry, "WINDOW_WRITE_TIMEOUT_S", 0.05)
    gate = Gate()
    h = harness(gate.turn)
    asker, asleep = h.connect(), h.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    asleep.client(type="attach", turn_id="t1", after_seq=0)
    await until(lambda: len(asleep.events()) == 3)

    async def never(frame: dict) -> None:
        await asyncio.Event().wait()

    monkeypatch.setattr(asleep, "send_json", never)
    gate.release.set()

    await until(lambda: _last(asker) == "RUN_FINISHED", timeout=5)


async def test_attach_for_a_turn_nobody_has_is_turn_not_found(harness):
    sock = harness().connect()
    sock.client(type="attach", turn_id="t-gone", after_seq=0)
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "attach", "code": "turn_not_found"}]


async def test_a_dropped_socket_does_not_stop_the_turn_and_the_answer_is_kept(harness, persisted):
    gate = Gate()
    h = harness(gate.turn)
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    sock.inbox.put_nowait(_DISCONNECT)
    await asyncio.sleep(0.02)
    gate.release.set()
    await until(lambda: persisted)

    assert not any(event["type"] == "RUN_FINISHED" for event in sock.events())
    assert persisted[0]["text"] == "done"
    assert persisted[0]["message_id"] == answer_message_id(CONV, "t1")


async def test_every_stamped_frame_reaches_spectators_and_a_rejection_does_not(harness):
    owner, _, spectator_bus = _replicas()
    seen: list[dict] = []

    async def spectate():
        async for envelope in spectator_bus.subscribe_frames(CONV):
            seen.append(envelope.payload)

    spectator = asyncio.create_task(spectate())
    await asyncio.sleep(0.01)
    try:
        h = harness(answering, owner)
        sock = h.connect()
        sock.client(type="user_message", message_id="t1", text="?")
        sock.client(type="cancel_turn", turn_id="t1", surplus=True)
        await until(lambda: len(seen) == 5 and sock.rejected())
    finally:
        spectator.cancel()

    assert seen == sock.events()  # verbatim, the same v2 frames the asker got
    assert all(frame["seq"] > 0 for frame in seen)


async def test_stages_follow_the_terminal_on_the_turn_s_seq(harness, monkeypatch):
    h = harness()
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events() and sock.events()[-1]["type"] == "RUN_FINISHED")
    await until(lambda: CONV not in h.registry._turns)

    delivered = await h.registry.send_stage(CONV, "t1", StageValue(stage="follow_ups", status="empty"))
    wire = h.registry.wire(CONV, "t1")
    assert not await wire.send(chat_run.HeartbeatBody(value=chat_run.HeartbeatValue(every_ms=1)))

    assert delivered
    stage = sock.events()[-1]
    assert (stage["seq"], stage["name"], stage["value"]) == (6, "stage", {"stage": "follow_ups", "status": "empty"})
    assert not await h.registry.send_stage(CONV, "t-unknown", StageValue(stage="follow_ups", status="empty"))
    later = time.monotonic() + chat_registry.STAGE_WIRE_TTL_S + 1
    monkeypatch.setattr(chat_registry.time, "monotonic", lambda: later)
    assert not await h.registry.send_stage(CONV, "t1", StageValue(stage="follow_ups", status="failed"))


@pytest.fixture
def one_frame_stage():
    from agent.stages import registry as stages
    from agent.stages import runner

    saved = dict(stages._STAGES)
    stages._STAGES.clear()
    runner._claimed_keys.clear()
    yield stages
    stages._STAGES.clear()
    stages._STAGES.update(saved)
    runner._claimed_keys.clear()


async def _boom(ctx):
    raise RuntimeError("the model refused")


@pytest.mark.parametrize("handler", [None, _boom, lambda ctx: asyncio.sleep(10)])
async def test_a_failing_stage_never_changes_the_answer_frames(harness, one_frame_stage, handler, monkeypatch):
    from agent.common.model_overrides import AgentGroup
    from agent.stages import delivery
    from agent.stages import runner
    from agent.stages.spec import GateDecision
    from agent.stages.spec import StageSpec
    from agent.stages.spec import TurnFacts

    monkeypatch.delenv("INTERNAL_API_TOKEN")  # no BFF to ask for the stage model's settings
    if handler is not None:
        one_frame_stage.register_stage(
            StageSpec(
                id="follow_ups",
                agent_group=AgentGroup.SMALL,
                flag_slug="probe-stage",
                timeout_s=0.05,
                gate=lambda facts: GateDecision.proceed(),
                handler=handler,
                payload_model=None,
                delivery="frame",
                max_output_tokens=None,
            )
        )
    facts = TurnFacts(conversation_id=CONV, ws_parent_id="t1", enabled_stages=frozenset({"follow_ups"}))
    stage_tasks: list[asyncio.Task] = []

    async def turn_with_stages(request):
        stage_tasks.extend(runner.schedule_post_answer_stages(facts, llms={"follow_ups": object()}))
        async for body in answering(request):
            yield body

    h = harness(turn_with_stages)
    delivery.register_stage_frame_sink(h.registry.send_stage)
    try:
        sock = h.connect()
        sock.client(type="user_message", message_id="t1", text="?")
        await until(lambda: "RUN_FINISHED" in _types(sock.events()))
        await asyncio.gather(*stage_tasks)
        await until(lambda: CONV not in h.registry._turns)  # a stage held until the terminal is out by now
    finally:
        delivery.register_stage_frame_sink(None)

    answer = [{k: v for k, v in e.items() if k != "ts"} for e in sock.events() if e.get("name") != "stage"]
    assert _types(answer) == [
        "RUN_STARTED",
        "STEP_FINISHED",
        "TEXT_MESSAGE_START",
        "TEXT_MESSAGE_CONTENT",
        "RUN_FINISHED",
    ]
    assert answer[-1]["result"]["text"] == "Antwort [1]."
    stages = [e for e in sock.events() if e.get("name") == "stage"]
    assert [stage["value"] for stage in stages] == (
        [] if handler is None else [{"stage": "follow_ups", "status": "failed"}]
    )
    assert all(stage["seq"] > answer[-1]["seq"] for stage in stages)


async def _hung(request):
    yield TextMessageStartBody(message_id="m")
    await asyncio.sleep(3600)  # a model call that never returns


async def test_a_hung_turn_ends_at_its_deadline_with_run_error(harness, monkeypatch, persisted):
    monkeypatch.setattr(chat_turn, "TURN_DEADLINE_SECONDS", 0.1)
    torn_down = asyncio.Event()

    async def hung(request):
        try:
            async for body in _hung(request):
                yield body
        finally:
            torn_down.set()

    h = harness(hung)
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_ERROR")

    terminal = sock.events()[-1]
    assert terminal["code"] == "workflow_error"
    assert terminal["details"].startswith(chat_run.DEADLINE_DETAILS)
    assert "too long" in terminal["message"]
    assert torn_down.is_set()  # the hung call was cancelled, not abandoned
    await until(lambda: h.registry.running(CONV) is None)
    assert persisted == []


async def test_a_base_exception_group_still_ends_the_turn_and_is_logged(harness, caplog):
    async def grouped(request):
        yield TextMessageStartBody(message_id="m")
        raise BaseExceptionGroup("tg", [asyncio.CancelledError()])

    h = harness(grouped)
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_ERROR")
    await until(lambda: CONV not in h.registry._turns)
    await asyncio.sleep(0)  # the done-callback runs on the next loop pass

    assert [e["type"] for e in sock.events()].count("RUN_ERROR") == 1
    assert any("ended with an unexpected error" in record.getMessage() for record in caplog.records)


async def test_a_stop_ends_the_turn_even_when_the_workflow_teardown_hangs(harness, monkeypatch, persisted):
    from agent_host import workflow_stream

    monkeypatch.setattr(workflow_stream, "PRODUCER_TEARDOWN_SECONDS", 0.05)
    unstuck = asyncio.Event()
    publish = chat_turn.RunningTurn.publish

    async def slow_to_deliver_the_delta(turn, body):
        if isinstance(body, TextMessageContentBody):
            await asyncio.sleep(0.2)  # the workflow is past its yield while the delta has not reached the window
        await publish(turn, body)

    monkeypatch.setattr(chat_turn.RunningTurn, "publish", slow_to_deliver_the_delta)

    async def stubborn(request):
        try:
            yield TextMessageStartBody(message_id="m")
            yield TextMessageContentBody(message_id="m", delta="Bis hier")
            await asyncio.sleep(3600)
        finally:
            await asyncio.shield(unstuck.wait())  # a checkpoint flush or an MCP close that hangs

    sock = harness(stubborn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: "Bis hier" in [e.get("delta") for e in sock.events()])  # a stop keeps what the window got
    sock.client(type="cancel_turn", turn_id="t1")
    try:
        await until(lambda: _last(sock) == "RUN_FINISHED")
    finally:
        unstuck.set()

    assert (sock.events()[-1]["outcome"], sock.events()[-1]["result"]["text"]) == ("cancelled", "Bis hier")


async def test_a_dead_relay_loop_is_restarted(harness, monkeypatch):
    monkeypatch.setattr(chat_loops, "_LOOP_RESTART_MIN_S", 0.01)
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    asker = harness(gate.turn, owner).connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    real_subscribe = relay_bus.subscribe_frames
    subscriptions: list[int] = []

    async def drops_once(conversation_id, *args, **kwargs):
        subscriptions.append(1)
        if len(subscriptions) == 1:
            raise ConnectionError("Connection reset by peer")
        async for envelope in real_subscribe(conversation_id, *args, **kwargs):
            yield envelope

    monkeypatch.setattr(relay_bus, "subscribe_frames", drops_once)
    elsewhere = harness(gate.turn, relay).connect()
    elsewhere.client(type="attach", turn_id="t1", after_seq=0)
    await until(lambda: len(subscriptions) == 2)
    await asyncio.sleep(0.02)
    gate.release.set()

    await until(lambda: "RUN_FINISHED" in _types(elsewhere.events()))


def _bus_down(monkeypatch, bus: ConversationBus, *methods: str) -> None:

    async def refused(*args, **kwargs):
        raise ConnectionError("Error 111 connecting to dragonfly:6379. Connection refused.")

    for method in methods:
        monkeypatch.setattr(bus._t, method, refused)


async def test_attach_while_the_bus_is_down_is_answered_and_the_socket_stays(harness, monkeypatch):
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    on_owner = harness(gate.turn, owner)
    asker = on_owner.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: "TEXT_MESSAGE_CONTENT" in _types(asker.events()))
    _bus_down(monkeypatch, relay_bus, "xrange")

    on_relay = harness(gate.turn, relay)
    elsewhere = on_relay.connect()
    elsewhere.client(type="attach", turn_id="t1", after_seq=0)
    await until(lambda: elsewhere.rejected())

    assert elsewhere.rejected() == [{"of": "attach", "code": "turn_not_found"}]
    assert not on_relay.tasks[0].done()  # answered, not closed 1011

    here = on_owner.connect()
    here.client(type="attach", turn_id="t1", after_seq=0)
    await until(lambda: here.events())
    assert [event["seq"] for event in here.events()] == [1, 2, 3]


async def test_a_stop_the_bus_cannot_carry_is_answered_and_the_socket_stays(harness, monkeypatch):
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    asker = harness(gate.turn, owner).connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    _bus_down(monkeypatch, relay_bus, "publish")

    on_relay = harness(gate.turn, relay)
    elsewhere = on_relay.connect()
    elsewhere.client(type="cancel_turn", turn_id="t1")
    await until(lambda: elsewhere.rejected())

    assert elsewhere.rejected()[0]["code"] == "turn_not_found"
    assert "cannot be reached" in elsewhere.rejected()[0]["message"]
    assert not on_relay.tasks[0].done()


async def test_a_resent_question_on_another_replica_is_a_duplicate_and_runs_once(harness):
    owner, relay, _ = _replicas()
    gate = Gate()
    on_owner = harness(gate.turn, owner)
    on_relay = harness(gate.turn, relay)
    first = on_owner.connect()
    first.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    resent = on_relay.connect()
    resent.client(type="user_message", message_id="t1", text="?")
    await until(lambda: resent.rejected())

    assert resent.rejected() == [{"of": "user_message", "code": "duplicate_turn"}]
    assert on_relay.sessions.opened == []
    assert len(on_owner.sessions.opened) == 1


async def test_a_resent_question_whose_turn_already_finished_is_a_duplicate(harness, persisted):
    h = harness()
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: persisted)
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "user_message", "code": "duplicate_turn"}]
    assert len(h.sessions.opened) == 1


async def test_with_the_bus_down_a_question_still_runs(harness, monkeypatch):
    owner, _, shared = _replicas()
    _bus_down(monkeypatch, shared, "set_nx", "xadd", "publish")
    h = harness(answering, owner)
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")

    await until(lambda: _last(sock) == "RUN_FINISHED")


async def test_a_newer_question_on_another_replica_stops_the_stale_turn(harness):
    owner, relay, _ = _replicas()
    gate = Gate()
    first = harness(gate.turn, owner).connect()
    first.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    await asyncio.sleep(0.02)  # the owner's input subscription lands

    elsewhere = harness(answering, relay).connect()
    elsewhere.client(type="user_message", message_id="t2", text="!")
    await until(lambda: _last(first) == "RUN_FINISHED")

    assert first.events()[-1]["outcome"] == "cancelled"
    assert gate.torn_down


async def _holder(bus: ConversationBus):
    return await bus.running_holder(CONV)


def _marker_held(bus: ConversationBus) -> bool:
    return bus._t._live_keys().get(f"conv:{CONV}:running") is not None


def _marker_expiry(bus: ConversationBus) -> float:
    held = bus._t._live_keys().get(f"conv:{CONV}:running")
    return held[1] if held else float("-inf")


class MarkerClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


async def _advance_until_renewed(bus: ConversationBus, clock: MarkerClock, step: float) -> None:
    before = _marker_expiry(bus)
    clock.now += step
    await until(lambda: _marker_expiry(bus) > before)


async def test_a_second_question_on_another_replica_starts_only_after_the_first_turn_stopped(harness):
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    started_after_stop: list[bool] = []

    async def second(request):
        started_after_stop.append(gate.torn_down)  # the stale turn's graph run is gone by now
        async for body in answering(request):
            yield body

    first = harness(gate.turn, owner).connect()
    first.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    await asyncio.sleep(0.02)  # the owner's input subscription lands
    assert (await _holder(relay_bus)).turn_id == "t1"

    elsewhere = harness(second, relay).connect()
    elsewhere.client(type="user_message", message_id="t2", text="!")
    await until(lambda: _last(elsewhere, "t2") == "RUN_FINISHED")

    assert started_after_stop == [True]
    assert first.events("t1")[-1]["outcome"] == "cancelled"
    await until(lambda: not _marker_held(relay_bus))  # the second turn gave the marker back too


async def test_a_question_is_refused_when_the_running_turn_does_not_stop_in_time(harness, monkeypatch):
    monkeypatch.setattr(chat_fencing, "SUPERSEDE_WAIT_SECONDS", 0.3)
    owner, relay, relay_bus = _replicas()
    ghost = ConversationBus(relay_bus._t, replica_id="ghost")  # a replica that holds the marker and answers nobody
    await ghost.acquire_running(CONV, "t0")

    h = harness(answering, relay)
    sock = h.connect()
    sock.client(type="user_message", message_id="t2", text="!")
    await until(lambda: _last(sock, "t2") == "RUN_FINISHED")

    finished = sock.events("t2")[-1]
    assert _types(sock.events("t2")) == ["RUN_STARTED", "RUN_FINISHED"]
    assert finished["outcome"] == "refused"
    assert "still finishing the previous answer" in finished["result"]["text"]
    assert h.sessions.opened == []
    assert (await _holder(relay_bus)).replica == "ghost"  # not ours to take or delete


async def test_a_dead_owner_s_marker_expires_and_the_question_runs(harness, monkeypatch):
    from agent_host import conversation_bus

    monkeypatch.setattr(conversation_bus, "RUNNING_TTL_SECONDS", 0.2)
    owner, relay, relay_bus = _replicas()
    await ConversationBus(relay_bus._t, replica_id="dead").acquire_running(CONV, "t0")

    sock = harness(answering, relay).connect()
    sock.client(type="user_message", message_id="t2", text="!")
    await until(lambda: _last(sock, "t2") == "RUN_FINISHED")

    assert sock.events("t2")[-1]["outcome"] == "answered"


async def test_a_running_turn_keeps_its_marker_past_the_ttl_and_gives_it_back_at_the_end(harness, monkeypatch):
    from agent_host import conversation_bus

    ttl = 0.15  # the real-time renewal interval is a quarter of it, so the test stays fast
    monkeypatch.setattr(conversation_bus, "RUNNING_TTL_SECONDS", ttl)
    clock = MarkerClock()
    owner, relay, relay_bus = _replicas(InMemoryTransport(clock=clock))
    gate = Gate()
    sock = harness(gate.turn, owner).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    for _ in range(6):
        await _advance_until_renewed(relay_bus, clock, ttl / 2)
    assert clock.now == pytest.approx(3 * ttl)  # the acquire's own expiry is two TTLs behind
    assert (await _holder(relay_bus)).turn_id == "t1"

    gate.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")
    await until(lambda: not _marker_held(relay_bus))


async def test_a_relay_idle_across_turns_neither_holds_the_marker_nor_blocks_the_next_turn(harness):
    owner, relay, relay_bus = _replicas()
    on_owner = harness(answering, owner)
    on_relay = harness(answering, relay)
    asker = on_owner.connect()
    idle = on_relay.connect()
    idle.client(type="attach", turn_id="t0", after_seq=0)  # a socket that only follows
    await until(lambda: idle.rejected())

    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(idle) == "RUN_FINISHED")
    await until(lambda: not _marker_held(relay_bus))

    idle.client(type="user_message", message_id="t2", text="again")  # the next question lands on the idle replica
    await until(lambda: _last(idle, "t2") == "RUN_FINISHED")

    assert len(on_relay.sessions.opened) == 1
    assert len(on_owner.sessions.opened) == 1
    await until(lambda: _last(asker, "t2") == "RUN_FINISHED")  # the first replica relays what the second runs
    await until(lambda: not _marker_held(relay_bus))


async def test_a_draining_owner_finishes_its_turn_while_another_replica_streams_it(harness):
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    asker = harness(gate.turn, owner).connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    draining = asyncio.create_task(owner.drain(timeout=5))
    reader = harness(answering, relay).connect()  # the socket uvicorn closed reconnects elsewhere
    reader.client(type="attach", turn_id="t1", after_seq=0)
    await until(lambda: reader.events())
    assert not draining.done()  # it waits for the turn, it does not cut it

    gate.release.set()
    await until(lambda: _last(reader) == "RUN_FINISHED")

    assert await draining == 0
    assert reader.events()[-1]["outcome"] == "answered"
    await until(lambda: not _marker_held(relay_bus))


async def test_a_drain_that_runs_out_cancels_the_turn_with_a_terminal(harness):
    owner, relay, relay_bus = _replicas()
    gate = Gate()
    asker = harness(gate.turn, owner).connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    assert await owner.drain(timeout=0.05) == 1

    assert asker.events()[-1]["type"] == "RUN_FINISHED"
    assert asker.events()[-1]["outcome"] == "cancelled"
    assert asker.events()[-1]["result"]["interrupted"] is True
    assert gate.torn_down
    await until(lambda: not _marker_held(relay_bus))


async def test_a_turn_a_person_stops_is_not_called_interrupted(harness):
    gate = Gate()
    sock = harness(gate.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    sock.client(type="cancel_turn", turn_id="t1")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert not sock.events()[-1]["result"].get("interrupted")


async def test_the_steps_of_an_interrupted_turn_without_a_word_are_kept_on_the_question(harness, monkeypatch):
    handed: list[tuple[Any, ...]] = []

    async def steps(*args: Any, interrupted: bool = False) -> bool:
        handed.append((*args, interrupted))
        return True

    monkeypatch.setattr(chat_turn, "post_internal_turn_steps", steps)
    started = asyncio.Event()

    async def searching(request):
        yield StepStartedBody(step=ToolStep(id="tool:1", tool="knowledge_search"))
        started.set()
        await asyncio.Event().wait()

    owner, _, _ = _replicas()
    sock = harness(searching, owner).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await started.wait()

    await owner.drain(timeout=0.05)
    await _settle_background()

    [(_, _, turn_id, frames, interrupted)] = handed
    assert (turn_id, frames[0]["step"]["id"], interrupted) == ("t1", "tool:1", True)


async def test_a_stop_the_person_asked_for_stays_theirs_when_the_restart_comes_after_it(harness):
    cleaning_up = asyncio.Event()

    async def slow_to_stop(request):
        yield StepStartedBody(step=ToolStep(id="tool:1", tool="knowledge_search"))
        try:
            await asyncio.Event().wait()
        finally:
            cleaning_up.set()
            await asyncio.sleep(0.2)

    owner, _, _ = _replicas()
    sock = harness(slow_to_stop, owner).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "STEP_STARTED")
    sock.client(type="cancel_turn", turn_id="t1")
    await cleaning_up.wait()

    await owner.drain(timeout=0.05)
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert not sock.events()[-1]["result"].get("interrupted")


async def test_with_the_bus_down_and_affinity_on_the_fence_fails_open(harness, monkeypatch):
    owner, _, shared = _replicas()
    monkeypatch.delenv("CHAT_AFFINITY", raising=False)
    _bus_down(monkeypatch, shared, "set_nx", "get", "publish", "xadd")
    sock = harness(answering, owner).connect()
    sock.client(type="user_message", message_id="t1", text="?")

    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.events()[-1]["outcome"] == "answered"


async def test_with_the_bus_down_and_affinity_off_a_question_is_refused_not_run(harness, monkeypatch):
    owner, _, shared = _replicas()
    monkeypatch.setenv("CHAT_AFFINITY", "0")
    _bus_down(monkeypatch, shared, "set_nx", "get", "publish", "xadd")
    h = harness(answering, owner)
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="?")

    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.events()[-1]["outcome"] == "refused"
    assert h.sessions.opened == []


async def test_a_duplicate_never_asks_the_running_turn_to_stop(harness):
    owner, relay, _ = _replicas()
    gate = Gate()
    first = harness(gate.turn, owner).connect()
    first.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    await asyncio.sleep(0.02)
    elsewhere = harness(answering, relay).connect()
    elsewhere.client(type="user_message", message_id="t1", text="?")  # resent while t1 runs
    await until(lambda: elsewhere.rejected())

    await asyncio.sleep(0.05)

    assert elsewhere.rejected() == [{"of": "user_message", "code": "duplicate_turn"}]
    assert not gate.torn_down  # t1 was not told to stop


async def test_the_chat_session_manager_has_no_nat_semaphore(monkeypatch):
    from agent_host import plugin
    from agent_host.plugin import AgentHostConfig
    from agent_host.plugin import AgentHostWorker
    from nat.data_models.config import Config
    from nat.data_models.config import GeneralConfig

    create = AsyncMock(return_value=object())
    monkeypatch.setattr(plugin.SessionManager, "create", create)
    monkeypatch.setenv("NAT_CONFIG_FILE", "configs/config_oib_openrouter.yml")
    monkeypatch.setenv("PROCESS_ROLE", "chat")
    worker = AgentHostWorker(Config(general=GeneralConfig(front_end=AgentHostConfig())))

    manager = await worker._create_chat_session_manager(builder=object())

    assert create.await_args.kwargs["max_concurrency"] == 0
    assert manager in worker._session_managers  # shut down with the runtime's own


def _result(**fields: Any) -> TurnResult:
    return TurnResult(message_id="m-1", **{"text": "Antwort", **fields})


def test_the_row_is_the_typed_result_in_wire_spelling():
    finished = RunFinishedBody(
        outcome="answered",
        result=_result(
            cards=[KeyedCard(key="k1", card={"type": "fact"})],
            answer_meta={"verdict": "ok"},
            routing_decision="shallow",
            skills_activated=["fire-safety"],
        ),
    )

    assert turn_row_metadata(finished) == {
        "cards": [{"type": "fact"}],
        "answer_meta": {"verdict": "ok"},
        "routing_decision": "shallow",
        "skills_activated": ["fire-safety"],
    }


async def test_the_hello_names_the_canvas_fields(harness):
    sock = harness().connect()
    await until(lambda: sock.frames)

    accepts = sock.frames[0]["value"]["accepts"]
    assert "user_message.focus_region" in accepts
    assert "user_message.reply_in_thread" in accepts
    assert "steer" in accepts
    assert "withdraw_steer" in accepts


async def test_the_level_the_turn_ran_at_is_on_its_last_frame(persisted):
    published: list[dict] = []

    async def publish(_conversation_id: str, frame: dict) -> bool:
        published.append(frame)
        return True

    wire = chat_wire.TurnWire(CONV, "t1", publish)
    await wire.send(RunFinishedBody(outcome="answered", result=_result(text="Fertig.", reasoning_effort="low")))

    [frame] = published
    assert frame["result"]["reasoning_effort"] == "low"
    assert wire.replay() == published


async def test_a_stopped_turn_keeps_the_level_the_asker_stated(persisted):
    registry = ChatRegistry()
    wire = chat_wire.TurnWire(CONV, "t1", registry.publish)
    turn = chat_turn.RunningTurn(wire=wire, asker_subject=None, reasoning_effort="xhigh")
    await turn.publish(TextMessageContentBody(message_id="m", delta="Teil"))

    await turn.finish_cancelled()
    await asyncio.gather(*after_terminal_writes.PERSIST_TASKS)

    assert persisted[0]["metadata"]["reasoning_effort"] == "xhigh"


async def test_the_first_sign_counts_from_the_question_s_arrival_and_is_the_first_one_sent():
    wire = chat_wire.TurnWire(CONV, "t1", ChatRegistry().publish)
    turn = chat_turn.RunningTurn(wire=wire, asker_subject=None, started_at=time.monotonic() - 1.5)
    assert turn.first_sign_ms is None

    await turn.publish(TextMessageContentBody(message_id="m", delta="Teil"))
    first = turn.first_sign_ms
    await turn.publish(TextMessageContentBody(message_id="m", delta=" mehr"))

    assert first is not None and first >= 1500
    assert turn.first_sign_ms == first


def test_the_quote_stamps_are_kept_on_the_row_in_wire_spelling():
    finished = RunFinishedBody(
        outcome="answered",
        result=_result(
            quote_stamps=[
                {"text": "Wortlaut der Stelle", "status": "verbatim", "number": 1, "file_name": "rl2.pdf", "page": 3},
                {"text": "GK 4", "status": "unchecked"},
            ]
        ),
    )

    assert turn_row_metadata(finished) == {
        "quote_stamps": [
            {"text": "Wortlaut der Stelle", "status": "verbatim", "number": 1, "file_name": "rl2.pdf", "page": 3},
            {"text": "GK 4", "status": "unchecked"},
        ]
    }


def test_a_turn_with_nothing_to_keep_writes_no_row():
    assert turn_row_metadata(RunFinishedBody(outcome="answered", result=_result(text="  "))) is None


async def test_the_row_goes_to_the_internal_route_under_the_answer_s_id(persisted):
    finished = RunFinishedBody(outcome="cancelled", result=_result())

    assert await persist_turn_result(conversation_id=CONV, organization_id="org-1", finished=finished)
    assert datetime.fromisoformat(persisted[0].pop("created_at")).tzinfo is not None
    assert persisted == [
        {
            "conversation_id": CONV,
            "organization_id": "org-1",
            "message_id": "m-1",
            "role": "assistant",
            "text": "Antwort",
            "message_type": "agent_response",
            "metadata": {"stopped": True},
            "envelope": None,
            "on_unsaved": None,
        }
    ]


async def test_a_turn_that_read_licensed_text_marks_its_row_from_the_workflow_s_tag(persisted):
    import contextvars

    from agent.common.licensed_text import LICENSED_TRACE_TAG
    from agent.observability import turn_outcome

    async def publish(_conversation_id: str, _frame: dict) -> bool:
        return True

    async def finish(turn_id: str, message_id: str) -> None:
        turn = chat_turn.RunningTurn(
            wire=chat_wire.TurnWire(CONV, turn_id, publish), asker_subject=None, organization_id="org-1"
        )
        await turn.finish(
            RunFinishedBody(outcome="answered", result=_result().model_copy(update={"message_id": message_id}))
        )
        assert turn.persisting is not None
        await turn.persisting

    box = turn_outcome.begin_turn_outcome()
    try:
        contextvars.copy_context().run(turn_outcome.record_turn_tag, LICENSED_TRACE_TAG)
        await finish("t1", "m-1")
        await finish("t2", "m-2")
    finally:
        turn_outcome.end_turn_outcome(box)
    await persist_turn_result(
        conversation_id=CONV,
        organization_id="org-1",
        finished=RunFinishedBody(outcome="answered", result=_result().model_copy(update={"message_id": "m-3"})),
    )

    marks = {row["message_id"]: row["metadata"].get("licensed_text") for row in persisted}
    assert marks == {"m-1": True, "m-2": True, "m-3": None}, "a turn without the tag carries no mark"


def _turn_behind_a_slow_window() -> tuple[chat_turn.RunningTurn, asyncio.Event]:
    window_takes_it = asyncio.Event()

    async def slow_window(_conversation_id: str, _frame: dict) -> bool:
        await window_takes_it.wait()
        return True

    wire = chat_wire.TurnWire(CONV, "t1", slow_window)
    return chat_turn.RunningTurn(wire=wire, asker_subject=None, organization_id="org-1"), window_takes_it


async def test_a_drain_while_the_answer_is_still_on_its_way_to_the_window_waits_for_its_row(persisted):
    turn, window_takes_it = _turn_behind_a_slow_window()
    finished = RunFinishedBody(outcome="answered", result=_result())

    finishing = asyncio.create_task(turn.finish(finished))
    await until(lambda: turn.wire.seq == 1)  # the terminal is stamped; the window has not taken it yet
    draining = asyncio.create_task(after_terminal_writes.drain_after_terminal(timeout=5))
    await asyncio.sleep(0.01)

    assert not draining.done(), "the drain must not end before the answer's row is written"
    window_takes_it.set()
    await asyncio.gather(finishing, draining)
    assert [row["message_id"] for row in persisted] == ["m-1"]


async def test_a_second_terminal_the_wire_dropped_writes_no_row(persisted):
    turn, window_takes_it = _turn_behind_a_slow_window()

    answered = asyncio.create_task(turn.finish(RunFinishedBody(outcome="answered", result=_result())))
    await until(lambda: turn.wire.seq == 1)  # the first terminal is on its way; the turn has not ended yet
    cancelled = asyncio.create_task(turn.finish(RunFinishedBody(outcome="cancelled", result=_result(text="Stopp"))))
    await asyncio.sleep(0.01)
    window_takes_it.set()
    await asyncio.gather(answered, cancelled)
    await _settle_background()

    assert [(row["message_id"], row["text"]) for row in persisted] == [("m-1", "Antwort")]


@pytest.mark.parametrize(
    ("after_settle", "text", "numbers"),
    [("", "Neu [1].", [1]), (" weiter [2]", "Neu. weiter", [])],
)
async def test_a_stopped_turn_keeps_the_settled_text_with_its_sources(
    persisted, monkeypatch, after_settle, text, numbers
):
    registry = ChatRegistry()
    turn = chat_turn.RunningTurn(wire=chat_wire.TurnWire(CONV, "t1", registry.publish), asker_subject=None)
    await turn.publish(TextMessageContentBody(message_id="m", delta="alt [1]"))
    snapshot = AnswerSnapshot(text="Neu [1].", sources=[WireSource(content="c", number=1)])
    await turn.publish(StateSnapshotBody(snapshot=snapshot))
    if after_settle:
        await turn.publish(TextMessageContentBody(message_id="m", delta=after_settle))

    await turn.finish_cancelled()
    await asyncio.gather(*after_terminal_writes.PERSIST_TASKS)

    assert persisted[0]["text"] == text
    assert [source["number"] for source in persisted[0]["metadata"].get("sources", [])] == numbers
    assert persisted[0]["metadata"]["stopped"] is True


def test_the_answer_id_is_stable_per_turn():
    assert answer_message_id(CONV, "t1") == answer_message_id(CONV, "t1")
    assert answer_message_id(CONV, "t1") != answer_message_id(CONV, "t2")


_RESTRICTED = "proj_8f2c3b1e_r22222222aaaa"


def _restricted_envelope(*collections: str) -> list[tuple[bytes, bytes]]:
    scope = [{"collection": name, "shelf": "project"} for name in ("base_corpus", *collections)]
    return _envelope(
        {"organizationId": "org_1", "userId": "user_asker", "collectionScope": scope, "conversationId": CONV}
    )


async def test_a_restricted_scope_runs_the_turn_on_the_same_socket(harness):
    h = harness()
    sock = h.connect(headers=_restricted_envelope(_RESTRICTED))

    sock.client(type="user_message", message_id="t1", text="Was kostet der Zimmerer?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.closed_with is None
    assert not hasattr(chat_socket, "conversation_confined_to")


_IBAN = "AT61 1904 3002 3457 3201"


def _office_envelope() -> list[tuple[bytes, bytes]]:
    return _envelope({"organizationId": "org_1", "userId": "user_asker", "conversationId": CONV})


class OfficeScreening:
    def __init__(self, screening: ChatScreening) -> None:
        self.screening = screening
        self.asked: list[str | None] = []

    async def __call__(self, organization_id: str | None) -> ChatScreening:
        self.asked.append(organization_id)
        return self.screening


@pytest.fixture
def office(monkeypatch) -> OfficeScreening:
    rules = ScreeningRules.build(["Gehaltsabrechnung"], ["iban", "at_svnr", "credit_card"])
    screening = OfficeScreening(ChatScreening(rules=rules, from_office=True))
    monkeypatch.setattr(chat_socket, "chat_screening_for", screening)
    return screening


def _recording(seen: list[str]):
    async def turn(request):
        seen.append(request.text)
        yield _finished(request, text="ok")

    return turn


async def test_a_question_reaches_the_agent_masked(harness, office):
    seen: list[str] = []
    h = harness(_recording(seen))
    sock = h.connect(headers=_office_envelope())

    sock.client(type="user_message", message_id="t1", text=f"Gehaltsabrechnung für Anna, IBAN {_IBAN}")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen == ["[Begriff entfernt] für Anna, IBAN [IBAN entfernt]"]
    assert office.asked == ["org_1"]  # the SIGNED organization's policy


async def test_a_colleague_s_line_is_masked_before_the_agent_s_history_keeps_it(harness, office, monkeypatch):
    stored: list[tuple[str, str]] = []

    async def append(thread_id, text):
        stored.append((thread_id, text))
        return True

    monkeypatch.setattr(chat_socket, "append_conversation_context", append)
    sock = harness().connect(headers=_office_envelope())

    sock.client(type="user_message", message_id="t1", text=f"Konto {_IBAN}", context_only=True, author_name="X")
    await until(lambda: stored)

    assert stored == [(CONV, "Anna Asker: Konto [IBAN entfernt]")]


async def test_a_typed_answer_reaches_the_agent_masked(harness, office):
    seen: list[dict] = []
    sock = harness(_stops_on_a_question(seen)).connect(headers=_office_envelope())
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    sock.client(type="interaction_response", turn_id="t1", interaction_id="ask_01", answer={"text": f"Es ist {_IBAN}"})
    await until(lambda: len(seen) == 2)

    assert seen[1]["reply"] == Reply(interaction_id="ask_01", text="Es ist [IBAN entfernt]", typed=True)
    assert seen[1]["request"].text == "Es ist [IBAN entfernt]"


async def test_a_masked_question_is_masked_once(harness, office):
    seen: list[str] = []
    h = harness(_recording(seen))
    sock = h.connect(headers=_office_envelope())

    sock.client(type="user_message", message_id="t1", text="Bitte überweise an [IBAN entfernt]")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen == ["Bitte überweise an [IBAN entfernt]"]


async def test_the_focus_file_name_reaches_the_agent_masked(harness, office):
    names: list[str | None] = []

    async def turn(request):
        names.append(request.focus_file_name)
        yield _finished(request, text="ok")

    h = harness(turn)
    sock = h.connect(headers=_office_envelope())

    sock.client(
        type="user_message",
        message_id="t1",
        text="Was steht drin?",
        focus_file_name=f"Gehaltsabrechnung {_IBAN}.pdf",
        focus_shelf="project",
    )
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert names == ["[Begriff entfernt] [IBAN entfernt].pdf"]


async def test_the_selected_part_of_an_answer_reaches_the_agent_masked(harness, office):
    excerpts: list[str | None] = []

    async def turn(request):
        excerpts.append(request.answer_excerpt)
        yield _finished(request, text="ok")

    h = harness(turn)
    sock = h.connect(headers=_office_envelope())

    sock.client(
        type="user_message",
        message_id="t1",
        text="Was heißt das?",
        answer_excerpt=f"Die Zahlung geht an {_IBAN}",
    )
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert excerpts == ["Die Zahlung geht an [IBAN entfernt]"]


async def test_without_the_office_s_policy_every_detector_applies_and_no_term(harness, monkeypatch):
    monkeypatch.delenv("FRONTEND_INTERNAL_URL", raising=False)
    monkeypatch.delenv("FRONTEND_URL", raising=False)
    seen: list[str] = []
    h = harness(_recording(seen))
    sock = h.connect(headers=_office_envelope())

    sock.client(type="user_message", message_id="t1", text=f"Gehaltsabrechnung, {_IBAN}, 1237 010180")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen == ["Gehaltsabrechnung, [IBAN entfernt], [SV-Nummer entfernt]"]


async def test_the_fallback_is_asked_again_and_the_office_s_answer_is_kept(harness, monkeypatch):
    rules = ScreeningRules.build(["Gehaltsabrechnung"], [])
    answers = [chat_socket_internal.CHAT_SCREENING_FALLBACK, ChatScreening(rules=rules, from_office=True)]
    asked: list[str | None] = []

    async def screening_for(organization_id):
        asked.append(organization_id)
        return answers[min(len(asked), len(answers)) - 1]

    monkeypatch.setattr(chat_socket, "chat_screening_for", screening_for)
    seen: list[str] = []
    h = harness(_recording(seen))
    sock = h.connect(headers=_office_envelope())

    for turn_id in ("t1", "t2", "t3"):
        sock.client(type="user_message", message_id=turn_id, text=f"Gehaltsabrechnung {_IBAN}")
        await until(lambda turn_id=turn_id: _last(sock, turn_id) == "RUN_FINISHED")

    assert seen == [
        "Gehaltsabrechnung [IBAN entfernt]",  # every detector, no term
        "[Begriff entfernt] AT61 1904 3002 3457 3201",  # the office's own list: a term, no detector
        "[Begriff entfernt] AT61 1904 3002 3457 3201",
    ]
    assert asked == ["org_1", "org_1"]  # the office's answer is kept for the socket's life


async def test_an_office_that_switched_screening_off_is_not_masked(harness, monkeypatch):
    monkeypatch.setattr(chat_socket, "chat_screening_for", OfficeScreening(ChatScreening(rules=None, from_office=True)))
    seen: list[str] = []
    h = harness(_recording(seen))
    sock = h.connect(headers=_office_envelope())

    sock.client(type="user_message", message_id="t1", text=f"IBAN {_IBAN}")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen == [f"IBAN {_IBAN}"]


FENCE_TTL = 1.0
FENCE_WRITE_TIMEOUT = 0.2
FENCE_SLACK = 0.1


class WriteLog:
    def __init__(self) -> None:
        self.entries: list[tuple[str, str]] = []

    def add(self, who: str, what: str) -> None:
        self.entries.append((who, what))

    def index(self, who: str, what: str) -> int:
        return self.entries.index((who, what))

    def after(self, marker: tuple[str, str]) -> list[tuple[str, str]]:
        return self.entries[self.entries.index(marker) + 1 :]

    def count(self, who: str, what: str) -> int:
        return self.entries.count((who, what))


class LoggingSaver(InMemorySaver):
    def __init__(self, who: str, log: WriteLog) -> None:
        super().__init__()
        self.who, self.log, self.delay = who, log, 0.0

    async def aput(self, config, checkpoint, metadata, new_versions):
        await asyncio.sleep(self.delay)
        self.log.add(self.who, "write")
        return await super().aput(config, checkpoint, metadata, new_versions)


class FencedReplica:
    def __init__(self, who: str, registry: ChatRegistry, log: WriteLog) -> None:
        self.who, self.registry, self.log = who, registry, log
        self.saver = LoggingSaver(who, log)
        self.checkpointer = FencedCheckpointer(self.saver)
        self.writes_made = 0

    async def write(self) -> None:
        self.writes_made += 1
        checkpoint = empty_checkpoint()
        checkpoint["id"] = f"{self.who}-{self.writes_made:06d}"
        await self.checkpointer.aput({"configurable": {"thread_id": CONV, "checkpoint_ns": ""}}, checkpoint, {}, {})

    async def turn(self, request):
        self.log.add(self.who, f"start {request.message_id}")
        try:
            yield TextMessageStartBody(message_id="m")
            while True:
                try:
                    await self.write()
                except TurnFenced:
                    self.log.add(self.who, "refused")
                await asyncio.sleep(0.01)
        finally:
            self.log.add(self.who, f"end {request.message_id}")


def _fenced_cluster(monkeypatch, log: WriteLog) -> tuple[FencedReplica, FencedReplica, ConversationBus]:
    from agent_host import conversation_bus
    from agent_host import turn_fence

    monkeypatch.setenv("CHAT_AFFINITY", "0")
    monkeypatch.setattr(conversation_bus, "RUNNING_TTL_SECONDS", FENCE_TTL)
    monkeypatch.setattr(turn_fence, "GUARDED_WRITE_TIMEOUT_SECONDS", FENCE_WRITE_TIMEOUT)
    monkeypatch.setattr(turn_fence, "FENCE_SLACK_SECONDS", FENCE_SLACK)
    monkeypatch.setattr(chat_fencing, "SUPERSEDE_WAIT_SECONDS", 3.0)
    monkeypatch.setattr(chat_fencing, "SUPERSEDE_REPUBLISH_SECONDS", 0.1)
    owner_registry, relay_registry, shared = _replicas()
    transport = shared._t
    real_set_nx = transport.set_nx

    async def logged_set_nx(key, value, ttl):
        taken = await real_set_nx(key, value, ttl)
        if taken and key.endswith(":running"):
            holder = json.loads(value)
            log.add("marker", f"{'B' if holder['replica'] == 'relay' else 'A'} took it for {holder['turn_id']}")
        return taken

    monkeypatch.setattr(transport, "set_nx", logged_set_nx)
    return FencedReplica("A", owner_registry, log), FencedReplica("B", relay_registry, log), shared


def _lose_the_cancel_and_the_renewals(replica: FencedReplica) -> None:

    async def starved(turn) -> None:
        await asyncio.sleep(3600)

    replica.registry.keep_conversation = starved
    replica.registry._supersede_local = lambda *args, **kwargs: None


async def test_an_owner_whose_renewals_and_cancel_are_both_late_writes_nothing_after_the_next_owner_took_over(
    harness, monkeypatch
):
    log = WriteLog()
    a, b, _ = _fenced_cluster(monkeypatch, log)
    _lose_the_cancel_and_the_renewals(a)
    first = harness(a.turn, a.registry).connect()
    first.client(type="user_message", message_id="t1", text="?")
    await until(lambda: a.writes_made >= 3)

    second = harness(b.turn, b.registry).connect()
    second.client(type="user_message", message_id="t2", text="!")  # waits for the marker to run out, then takes it
    taken = ("marker", "B took it for t2")
    await until(lambda: taken in log.entries)
    await until(lambda: b.writes_made >= 3)

    assert ("A", "write") not in log.after(taken)  # the old owner never wrote again
    assert ("A", "refused") in log.entries[: log.entries.index(taken)]  # and it was the fence that said no, not luck
    assert ("B", "write") in log.after(taken)
    assert log.count("A", "write") >= 3  # it did write while it was the owner


async def test_a_starved_renewal_task_cannot_leave_a_stale_still_the_owner(harness, monkeypatch):
    log = WriteLog()
    a, _, _ = _fenced_cluster(monkeypatch, log)
    seen: dict[str, Any] = {}

    async def turn(request):
        yield TextMessageStartBody(message_id="m")
        await a.write()
        fence = current_write_fence()
        time.sleep(fence.remaining() + 0.05)  # the loop is blocked: the renewal task, due long ago, cannot run
        seen["flagged_by_a_task"] = fence._tripped
        try:
            await a.write()
        except TurnFenced:
            seen["refused"] = True
        yield _finished(request, text="done")

    sock = harness(turn, a.registry).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen == {"flagged_by_a_task": False, "refused": True}
    assert log.count("A", "write") == 1


async def test_a_turn_that_lost_its_conversation_is_not_traced_as_a_failure(harness, monkeypatch):
    traced: list[str] = []
    monkeypatch.setattr(chat_run, "record_turn_error", lambda code, message=None: traced.append(code))

    async def turn(request):
        yield TextMessageStartBody(message_id="m")
        raise TurnFenced("another replica owns the conversation")

    sock = harness(turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.events()[-1]["outcome"] == "cancelled"
    assert traced == []


async def test_a_write_in_flight_when_the_deadline_passes_lands_before_a_new_owner_can_take_the_marker(
    harness, monkeypatch
):
    log = WriteLog()
    a, b, _ = _fenced_cluster(monkeypatch, log)
    _lose_the_cancel_and_the_renewals(a)
    a.saver.delay = FENCE_WRITE_TIMEOUT * 0.75  # the longest write the bound lets through, nearly

    async def turn(request):
        yield TextMessageStartBody(message_id="m")
        fence = current_write_fence()
        await asyncio.sleep(max(0.0, fence.remaining() - 0.02))  # the check passes, and the write outlives the deadline
        await a.write()
        log.add("A", "write returned")
        await asyncio.sleep(3600)

    first = harness(turn, a.registry).connect()
    first.client(type="user_message", message_id="t1", text="?")
    second = harness(answering, b.registry).connect()
    second.client(type="user_message", message_id="t2", text="!")
    taken = ("marker", "B took it for t2")
    await until(lambda: taken in log.entries)

    assert ("A", "write returned") in log.entries
    assert log.index("A", "write returned") < log.index(*taken)
    assert ("A", "write") not in log.after(taken)


async def test_one_failed_bus_command_for_another_conversation_does_not_starve_the_renewals(harness, monkeypatch):
    from agent_host.conversation_bus import BusUnavailable

    log = WriteLog()
    a, _, shared = _fenced_cluster(monkeypatch, log)
    gate = Gate()
    sock = harness(gate.turn, a.registry).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    guard = a.registry.running(CONV).guard
    real_xadd = shared._t.xadd

    async def slow_once(*args, **kwargs):
        monkeypatch.setattr(shared._t, "xadd", real_xadd)
        raise TimeoutError("Timeout reading from dragonfly:6379")

    monkeypatch.setattr(shared._t, "xadd", slow_once)
    with pytest.raises(BusUnavailable):
        await a.registry.bus().publish_frame("another-conversation", {"turn_id": "x", "seq": 1})

    await asyncio.sleep(FENCE_TTL * 2)  # the bus stays marked down for 5 s, well past the turn's deadline

    assert not guard.fenced()
    assert sock.events()[-1]["type"] != "RUN_FINISHED"
    gate.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")
    assert sock.events()[-1]["outcome"] == "answered"


async def test_a_renewal_that_fails_is_tried_again_before_the_deadline(monkeypatch):
    monkeypatch.setattr(chat_fencing, "RENEW_RETRY_SECONDS", 1.0)
    monkeypatch.setattr(chat_fencing, "running_renew_interval", lambda: 3.0)

    assert chat_fencing._renew_wait(None) == 3.0
    assert chat_fencing._renew_wait(None, retrying=True) == 1.0
    guard = SimpleNamespace(remaining=lambda: 0.4)
    assert chat_fencing._renew_wait(guard, retrying=True) == 0.4


async def test_a_renewal_that_finds_the_marker_gone_fences_the_turn_and_cancels_it_with_a_terminal(
    harness, monkeypatch, persisted
):
    log = WriteLog()
    a, _, _ = _fenced_cluster(monkeypatch, log)
    gate = Gate()
    sock = harness(gate.turn, a.registry).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: "TEXT_MESSAGE_CONTENT" in _types(sock.events()))
    guard = a.registry.running(CONV).guard

    async def lost(conversation_id, turn_id):
        return False

    monkeypatch.setattr(a.registry.bus(), "renew_running", lost)
    await until(lambda: _last(sock) == "RUN_FINISHED")
    await asyncio.gather(*after_terminal_writes.PERSIST_TASKS)

    assert sock.events()[-1]["outcome"] == "cancelled"
    assert gate.torn_down  # the graph run was cancelled, not abandoned
    assert guard.fenced()
    assert persisted == []  # it had streamed prose, and a turn that lost its conversation persists none of it


async def test_an_owner_cut_off_from_dragonfly_past_its_window_cancels_itself_and_sends_only_its_terminal(
    harness, monkeypatch
):
    log = WriteLog()
    a, _, shared = _fenced_cluster(monkeypatch, log)
    gate = Gate()
    sock = harness(gate.turn, a.registry).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    await until(lambda: "TEXT_MESSAGE_CONTENT" in [event["type"] for event in sock.events()])
    _bus_down(monkeypatch, shared, "expire_if_value", "publish", "xadd", "get")
    heard = len(sock.events())

    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.events()[-1]["outcome"] == "cancelled"
    assert gate.torn_down
    assert [event["type"] for event in sock.events()[heard:]] == ["RUN_FINISHED"]  # no frame but the terminal


async def test_two_questions_racing_from_an_empty_marker_never_run_at_once(harness, monkeypatch):
    log = WriteLog()
    a, b, _ = _fenced_cluster(monkeypatch, log)
    first = harness(a.turn, a.registry).connect()
    second = harness(b.turn, b.registry).connect()

    first.client(type="user_message", message_id="t1", text="?")
    second.client(type="user_message", message_id="t2", text="!")  # the same tick, another replica, another turn id
    await until(lambda: sum(what.startswith("start ") for _, what in log.entries) >= 2)

    running = 0
    for _, what in log.entries:
        running += what.startswith("start ") - what.startswith("end ")
        assert running <= 1, log.entries  # a second turn started before the first had ended
    takes = [what for who, what in log.entries if who == "marker"]
    assert len(takes) == 2  # one took it, and the other only after that one had stopped and given it back
    first_end = next(entry for entry in log.entries if entry[1].startswith("end "))
    assert log.entries.index(first_end) < log.index("marker", takes[1])


async def test_with_affinity_on_an_owner_that_cannot_renew_keeps_running_as_before(harness, monkeypatch):
    from agent_host import conversation_bus

    monkeypatch.delenv("CHAT_AFFINITY", raising=False)
    monkeypatch.setattr(conversation_bus, "RUNNING_TTL_SECONDS", FENCE_TTL)
    owner, _, shared = _replicas()
    gate = Gate()
    sock = harness(gate.turn, owner).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    assert owner.running(CONV).guard is None
    _bus_down(monkeypatch, shared, "expire_if_value", "publish", "xadd", "get")

    await asyncio.sleep(FENCE_TTL * 2)  # twice the marker's life, with no renewal getting through

    assert owner.running(CONV) is not None
    assert sock.events()[-1]["type"] != "RUN_FINISHED"
    gate.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")
    assert sock.events()[-1]["outcome"] == "answered"


async def test_a_finished_turn_takes_its_fence_off_so_the_stage_frames_behind_it_still_go_out(harness, monkeypatch):
    log = WriteLog()
    a, _, _ = _fenced_cluster(monkeypatch, log)
    sock = harness(answering, a.registry).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")
    guard = a.registry.wire(CONV, "t1")._guard

    assert guard is not None
    await asyncio.sleep(FENCE_TTL)  # past the old deadline, with nobody renewing any more

    assert not guard.fenced()


_POSTHOG_SESSION = "0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70"


def _contributions_seen_by(seen: list):

    async def turn(request):
        seen.append(snapshot_contributions())
        yield TextMessageStartBody(message_id="m")
        yield _finished(request)

    return turn


async def test_the_posthog_session_of_a_turn_becomes_trace_metadata_when_identity_is_on(harness, monkeypatch):
    monkeypatch.setenv(IDENTITY_ATTRIBUTES_ENV, "true")
    seen: list = []
    sock = harness(_contributions_seen_by(seen)).connect()
    sock.client(type="user_message", message_id="t1", text="?", posthog_session_id=_POSTHOG_SESSION)
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen[0]["metadata"] == {"$posthog_session_id": _POSTHOG_SESSION, "turn_surface": "chat"}


async def test_a_turn_without_identity_attributes_keeps_the_session_off_the_trace(harness, monkeypatch):
    monkeypatch.delenv(IDENTITY_ATTRIBUTES_ENV, raising=False)
    seen: list = []
    sock = harness(_contributions_seen_by(seen)).connect()
    sock.client(type="user_message", message_id="t1", text="?", posthog_session_id=_POSTHOG_SESSION)
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen[0]["metadata"] == {"turn_surface": "chat"}


async def test_a_malformed_session_id_costs_the_replay_link_and_not_the_turn(harness, monkeypatch):
    monkeypatch.setenv(IDENTITY_ATTRIBUTES_ENV, "true")
    seen: list = []
    sock = harness(_contributions_seen_by(seen)).connect()
    sock.client(type="user_message", message_id="t1", text="?", posthog_session_id="not-a-uuid")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.events()[-1]["outcome"] == "answered"
    assert "$posthog_session_id" not in seen[0]["metadata"]


class Steered:
    def __init__(self, wanted: int = 1) -> None:
        self.wanted = wanted
        self.read: list[str] = []
        self.release = asyncio.Event()
        self.torn_down = False

    async def turn(self, request):
        from agent.common.steering import current_steer_inbox
        from agent.common.wire_steer import SteerAppliedBody
        from agent.common.wire_steer import SteerAppliedValue

        inbox = current_steer_inbox()
        try:
            yield TextMessageStartBody(message_id="m")
            while len(self.read) < self.wanted and not self.release.is_set():
                for note in inbox.take():
                    self.read.append(note.text)
                    yield SteerAppliedBody(value=SteerAppliedValue(steer_id=note.steer_id, round=2))
                await asyncio.sleep(0.01)
            await self.release.wait()
            yield _finished(request, text="Die Treppe.")
        finally:
            self.torn_down = True


async def test_a_note_reaches_the_running_turn_and_is_acknowledged_on_its_seq(harness):
    steered = Steered()
    h = harness(steered.turn)
    sock = h.connect()
    sock.client(type="user_message", message_id="t1", text="Markier die Tür.")
    await until(lambda: _last(sock) == "TEXT_MESSAGE_START")

    sock.client(type="steer", turn_id="t1", steer_id="s1", text="nicht die Tür, die Treppe")
    await until(lambda: steered.read)
    steered.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    events = sock.events()
    assert _types(events) == [
        "RUN_STARTED",
        "TEXT_MESSAGE_START",
        "steer_received",
        "steer_applied",
        "RUN_FINISHED",
    ]
    assert events[2]["value"] == {"steer_id": "s1", "text": "nicht die Tür, die Treppe"}
    assert events[3]["value"] == {"steer_id": "s1", "round": 2}
    assert [event["seq"] for event in events] == list(range(1, 6))
    assert events[-1]["outcome"] == "answered"
    assert len(h.sessions.opened) == 1
    assert sock.rejected() == []


async def test_a_resent_note_is_taken_once(harness):
    steered = Steered(wanted=2)
    sock = harness(steered.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events())

    for _ in range(2):
        sock.client(type="steer", turn_id="t1", steer_id="s1", text="die Treppe")
    await until(lambda: steered.read)
    await asyncio.sleep(0.05)
    steered.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert _types(sock.events()).count("steer_received") == 1
    assert steered.read == ["die Treppe"]
    assert sock.rejected() == []


async def test_a_colleague_cannot_steer_the_asker_s_turn(harness):
    steered = Steered()
    h = harness(steered.turn)
    asker = h.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: asker.events())
    colleague = h.connect(token="tok-colleague")

    colleague.client(type="steer", turn_id="t1", steer_id="s1", text="die Treppe")
    await until(lambda: colleague.rejected())
    steered.release.set()
    await until(lambda: _last(asker) == "RUN_FINISHED")

    assert colleague.rejected() == [{"of": "steer", "code": "not_asker"}]
    assert steered.read == []


async def test_stopping_one_subagent_leaves_the_turn_running_and_only_the_asker_may(harness):
    from agent.common.subagent_runs import current_subagent_runs

    release = asyncio.Event()
    ended: list[object] = []

    async def turn(request):
        yield TextMessageStartBody(message_id="m")
        ended.append(await current_subagent_runs().run("r1", "Geländer", asyncio.sleep(3600, "report")))
        await release.wait()
        yield RunFinishedBody(outcome="answered", result=TurnResult(message_id="m", text="Fertig."))

    h = harness(turn)
    asker = h.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: asker.events())
    colleague = h.connect(token="tok-colleague")
    colleague.client(type="cancel_turn", turn_id="t1", subagent_run_id="r1")
    await until(lambda: colleague.rejected())
    assert [refusal["code"] for refusal in colleague.rejected()] == ["not_asker"]
    assert ended == []

    asker.client(type="cancel_turn", turn_id="t1", subagent_run_id="r1")
    await until(lambda: ended)
    release.set()
    await until(lambda: _last(asker) == "RUN_FINISHED")

    assert ended == [None]
    assert asker.events()[-1]["outcome"] == "answered"


async def test_a_note_for_no_running_turn_is_turn_not_found(harness):
    sock = harness().connect()
    sock.client(type="steer", turn_id="gone", steer_id="s1", text="die Treppe")
    await until(lambda: sock.rejected())

    assert sock.rejected() == [{"of": "steer", "code": "turn_not_found"}]


async def test_the_note_past_the_cap_is_refused_and_the_turn_runs_on(harness):
    from agent.common.steering import MAX_STEERS_PER_TURN

    gate = Gate()
    sock = harness(gate.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)

    for index in range(MAX_STEERS_PER_TURN + 1):
        sock.client(type="steer", turn_id="t1", steer_id=f"s{index}", text=f"Notiz {index}")
    await until(lambda: sock.rejected())
    gate.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.rejected() == [{"of": "steer", "code": "steer_limit"}]
    assert _types(sock.events()).count("steer_received") == MAX_STEERS_PER_TURN
    assert sock.events()[-1]["outcome"] == "answered"


async def test_a_note_reaches_the_turn_masked(harness, office):
    steered = Steered()
    sock = harness(steered.turn).connect(headers=_office_envelope())
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events())

    sock.client(type="steer", turn_id="t1", steer_id="s1", text=f"Konto ist {_IBAN}")
    await until(lambda: steered.read)
    steered.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert steered.read == ["Konto ist [IBAN entfernt]"]
    received = [event for event in sock.events() if event.get("name") == "steer_received"]
    assert received[0]["value"]["text"] == "Konto ist [IBAN entfernt]"


async def test_a_note_received_by_another_replica_reaches_the_owner_s_turn(harness):
    owner, relay, _ = _replicas()
    steered = Steered()
    asker = harness(steered.turn, owner).connect()
    asker_elsewhere = harness(steered.turn, relay).connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: asker.events())
    await asyncio.sleep(0.02)  # the owner's input subscription lands

    asker_elsewhere.client(type="steer", turn_id="t1", steer_id="s1", text="die Treppe")
    await until(lambda: steered.read)
    steered.release.set()
    await until(lambda: _last(asker) == "RUN_FINISHED")

    assert steered.read == ["die Treppe"]
    assert "steer_received" in _types(asker.events())
    assert asker_elsewhere.rejected() == []


async def _a_turn_that_reads_when_told(harness, *registry):
    from agent.common.steering import current_steer_inbox

    gate, read = asyncio.Event(), []

    async def turn(request):
        inbox = current_steer_inbox()
        yield TextMessageStartBody(message_id="m")
        await gate.wait()
        read.extend(note.text for note in inbox.take())
        yield _finished(request, text="Die Tür.")

    sock = harness(turn, *registry).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "TEXT_MESSAGE_START")
    return sock, gate, read


async def test_a_note_taken_back_in_time_is_never_read(harness):
    sock, gate, read = await _a_turn_that_reads_when_told(harness)

    sock.client(type="steer", turn_id="t1", steer_id="s1", text="die Treppe")
    sock.client(type="withdraw_steer", turn_id="t1", steer_id="s1")
    sock.client(type="withdraw_steer", turn_id="t1", steer_id="s1")
    await until(lambda: "steer_withdrawn" in _types(sock.events()))
    gate.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert read == []
    assert sock.events()[3]["value"] == {"steer_id": "s1"}
    assert _types(sock.events()).count("steer_withdrawn") == 1
    assert sock.rejected() == []


async def test_a_note_already_read_is_not_given_back(harness):
    steered = Steered()
    sock = harness(steered.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: sock.events())
    sock.client(type="steer", turn_id="t1", steer_id="s1", text="die Treppe")
    await until(lambda: steered.read)

    sock.client(type="withdraw_steer", turn_id="t1", steer_id="s1")
    await until(lambda: sock.rejected())
    steered.release.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert sock.rejected() == [{"of": "withdraw_steer", "code": "steer_read"}]
    assert "steer_withdrawn" not in _types(sock.events())


async def test_a_colleague_cannot_take_the_asker_s_note_back(harness):
    steered = Steered(wanted=2)
    h = harness(steered.turn)
    asker = h.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: asker.events())
    colleague = h.connect(token="tok-colleague")

    colleague.client(type="withdraw_steer", turn_id="t1", steer_id="s1")
    await until(lambda: colleague.rejected())
    asker.client(type="steer", turn_id="t1", steer_id="s1", text="die Treppe")
    await until(lambda: steered.read)
    steered.release.set()
    await until(lambda: _last(asker) == "RUN_FINISHED")

    assert colleague.rejected() == [{"of": "withdraw_steer", "code": "not_asker"}]


async def test_a_note_is_taken_back_through_another_replica(harness):
    owner, relay, _ = _replicas()
    sock, gate, read = await _a_turn_that_reads_when_told(harness, owner)
    elsewhere = harness(None, relay).connect()
    await asyncio.sleep(0.02)  # the owner's input subscription lands

    sock.client(type="steer", turn_id="t1", steer_id="s1", text="die Treppe")
    await until(lambda: "steer_received" in _types(sock.events()))
    elsewhere.client(type="withdraw_steer", turn_id="t1", steer_id="s1")
    await until(lambda: "steer_withdrawn" in _types(sock.events()))
    gate.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert read == []
    assert elsewhere.rejected() == []


async def test_a_note_is_read_by_the_real_graph_in_its_next_round_and_holds_back_a_write(harness, monkeypatch):
    from unittest.mock import MagicMock
    from unittest.mock import patch

    from agent_testing.deep_chat import ScriptedChatModel
    from agent_testing.deep_chat import deep_chat
    from langchain_core.messages import AIMessage
    from langchain_core.messages import HumanMessage
    from langchain_core.messages import ToolMessage
    from langchain_core.tools import tool

    from agent.citations.entries import SourceEntry
    from agent.citations.registry import SourceRegistry
    from agent.common.steering import HELD_FOR_STEER
    from agent.core.deep.harness import DeepChatHarness
    from agent.core.models import ConversationState

    ran: list[str] = []
    deciding, steered = asyncio.Event(), asyncio.Event()

    @tool("look", description="Look at a page.")
    def look(page: int) -> str:
        ran.append("look")
        return "Tür links, Treppe rechts"

    @tool("call_operation", description="Run an operation of the workspace.")
    def door(name: str, input: dict) -> str:
        ran.append(f"mark:{input['body']['target']}")
        return "ok"

    def mark(target: str, call_id: str) -> dict:
        return {
            "name": "call_operation",
            "args": {"name": "annotation-create", "input": {"body": {"target": target}}},
            "id": call_id,
        }

    replies = [
        AIMessage(
            content="",
            tool_calls=[
                {"name": "look", "args": {"page": 1}, "id": "l1"},
                mark("Tür", "m1"),
            ],
        ),
        AIMessage(content="", tool_calls=[mark("Treppe", "m2")]),
        AIMessage(content="Die Treppe ist markiert."),
    ]

    class _Deciding(ScriptedChatModel):
        async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
            if not self.requests:
                deciding.set()
                await steered.wait()  # the person types while the model decides
            return self._reply(list(messages), kwargs)

    model = _Deciding(script=replies)

    async def graph_turn(request, model=model):
        agent = DeepChatHarness(deep_chat(model, [look, door]))
        with (
            patch.object(SourceRegistry, "all_sources", return_value=[SourceEntry(url="https://example.com")]),
            patch("agent.core.answer_pipeline.verify_citations") as verify,
            patch("agent.core.answer_pipeline.sanitize_report") as sanitize,
        ):
            verify.side_effect = lambda content, reg, reference_sources=None, **_: MagicMock(
                verified_report=content, removed_citations=[]
            )
            sanitize.side_effect = lambda content: MagicMock(sanitized_report=content)
            final = None
            async for item in agent.stream(ConversationState(messages=[HumanMessage(content=request.text)]), "c-1"):
                if isinstance(item, ConversationState):
                    final = item
                else:
                    yield item
        yield _finished(request, text=str(final.messages[-1].content))

    # The first turn of a process loads the language model and the drawing modules: load them before the clock runs.
    warm = ScriptedChatModel(script=[replies[0].model_copy(deep=True), AIMessage(content="Fertig.")])
    asked = SimpleNamespace(conversation_id="warm", message_id="w", text="Markier die Tür.")
    async for _ in graph_turn(asked, model=warm):
        pass
    ran.clear()

    sock = harness(graph_turn).connect()
    sock.client(type="user_message", message_id="t1", text="Markier die Tür.")
    await until(lambda: deciding.is_set() or _last(sock) == "RUN_ERROR")
    assert deciding.is_set(), sock.events()[-1]
    sock.client(type="steer", turn_id="t1", steer_id="s1", text="nicht die Tür, die Treppe")
    await until(lambda: "steer_received" in _types(sock.events()))
    steered.set()
    await until(lambda: _last(sock) == "RUN_FINISHED")

    names = _types(sock.events())
    assert names.index("steer_received") < names.index("steer_applied") < names.index("RUN_FINISHED")
    applied = next(event for event in sock.events() if event.get("name") == "steer_applied")
    assert applied["value"] == {"steer_id": "s1", "round": 2}
    held = next(event for event in sock.events() if event.get("step", {}).get("id") == "status:steered:0")
    assert held["step"]["detail"] == {"round": 0, "withheld": 1}
    assert ran == ["look", "mark:Treppe"]
    second = model.requests[1]
    assert isinstance(second[-1], HumanMessage) and "nicht die Tür, die Treppe" in second[-1].content
    assert any(isinstance(m, ToolMessage) and m.content == HELD_FOR_STEER for m in second)
    assert sock.events()[-1]["result"]["text"] == "Die Treppe ist markiert."


async def test_an_if_idle_question_never_supersedes_and_may_be_sent_again_later(harness):
    gate = Gate()
    h = harness(gate.turn)
    asker = h.connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    wake = h.connect()

    wake.client(type="user_message", message_id="w1", text="@agent?", if_idle=True)
    await until(lambda: wake.rejected())
    assert wake.rejected() == [{"of": "user_message", "code": "busy", "message": chat_socket.BUSY_REFUSAL}]
    assert not gate.torn_down  # the typed turn runs on
    assert len(h.sessions.opened) == 1

    gate.release.set()
    await until(lambda: _last(asker) == "RUN_FINISHED")
    wake.client(type="user_message", message_id="w1", text="@agent?", if_idle=True)
    await until(lambda: _last(wake, "w1") == "RUN_FINISHED")
    assert wake.events("w1")[-1]["outcome"] == "answered"  # the same id ran: the refusal claimed nothing


async def test_an_if_idle_question_is_busy_while_another_replica_runs_the_conversation(harness):
    owner, relay, _ = _replicas()
    gate = Gate()
    asker = harness(gate.turn, owner).connect()
    asker.client(type="user_message", message_id="t1", text="?")
    await until(lambda: gate.calls)
    wake = harness(gate.turn, relay).connect()

    wake.client(type="user_message", message_id="w1", text="@agent?", if_idle=True)
    await until(lambda: wake.rejected())

    assert [value["code"] for value in wake.rejected()] == ["busy"]
    assert not gate.torn_down
    gate.release.set()
    await until(lambda: _last(asker) == "RUN_FINISHED")


async def test_an_idle_conversation_runs_an_if_idle_question(harness):
    sock = harness().connect()
    sock.client(type="user_message", message_id="w1", text="@agent?", if_idle=True)
    await until(lambda: _last(sock, "w1") == "RUN_FINISHED")

    assert sock.events("w1")[-1]["outcome"] == "answered"


async def test_the_event_that_woke_a_turn_is_on_its_trace(harness):
    seen: list = []
    sock = harness(_contributions_seen_by(seen)).connect()
    trigger = {"kind": "thread_mention", "event_id": "reply-7", "annotation_id": "a-1"}
    sock.client(type="user_message", message_id="t1", text="@agent?", trigger=trigger)
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert seen[0]["metadata"]["turn_trigger"] == "thread_mention"
    assert seen[0]["metadata"]["trigger_event_id"] == "reply-7"
    assert "trigger:thread_mention" in seen[0]["tags"]


async def test_a_headless_socket_s_caller_skips_the_clarifier_and_says_it_is_headless():
    sock = FakeSocket(headers=[(b"x-chat-mode", b"headless")])

    assert (await authenticate_websocket_connection(sock))["headless"] is True


OUTCOME_SCHEMA = (
    Path(__file__).resolve().parents[3] / "apps" / "workspace" / "tests" / "fixtures" / "turn-outcome.schema.json"
)
HEADLESS = [(b"x-chat-mode", b"headless")]
WAKE = "aaaaaaaa-0000-4000-8000-000000000001"
WAKE_2 = "aaaaaaaa-0000-4000-8000-000000000002"
WAKE_3 = "aaaaaaaa-0000-4000-8000-000000000003"


class _Bff(SimpleNamespace): ...


@pytest.fixture
def bff(monkeypatch, persisted) -> _Bff:
    seen = _Bff(outcomes=[], rows_before=[], attempts=0, answer=(200, {"settled": True}))
    real_client = httpx.AsyncClient

    def reply(request: httpx.Request) -> httpx.Response:
        if request.url.path != "/api/internal/turns/outcome":
            return httpx.Response(404, json={})
        seen.attempts += 1
        assert request.headers["x-internal-token"] == _SECRET
        if isinstance(seen.answer, Exception):
            raise seen.answer
        seen.outcomes.append(json.loads(request.content))
        seen.rows_before.append(len(persisted))
        status, body = seen.answer
        return httpx.Response(status, json=body)

    def client(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        return real_client(*args, transport=httpx.MockTransport(reply), **kwargs)

    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://frontend:3000")
    monkeypatch.setattr(chat_socket_internal.httpx, "AsyncClient", client)
    return seen


@pytest.fixture(scope="module")
def outcome_contract() -> dict[str, Draft202012Validator]:
    schema = json.loads(OUTCOME_SCHEMA.read_text(encoding="utf-8"))
    return {
        name: Draft202012Validator({**schema["$defs"][name], "$defs": schema["$defs"]}, format_checker=FormatChecker())
        for name in ("TurnOutcomeRequest", "TurnOutcomeResponse")
    }


async def _settle_background() -> None:
    await asyncio.gather(*after_terminal_writes.PERSIST_TASKS, return_exceptions=True)


async def test_a_headless_turn_reports_its_outcome_once_after_its_row_is_written(harness, bff, outcome_contract):
    sock = harness().connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: bff.outcomes)
    await _settle_background()

    assert bff.outcomes == [{"conversationId": CONV, "turnId": WAKE, "outcome": "answered"}]
    assert bff.rows_before == [1]  # the answer row went first
    outcome_contract["TurnOutcomeRequest"].validate(bff.outcomes[0])
    outcome_contract["TurnOutcomeResponse"].validate(bff.answer[1])


async def test_a_headless_turn_hands_its_steps_over_after_its_row_and_its_outcome_does_not_wait_on_them(
    harness, bff, persisted, monkeypatch
):
    handed: list[tuple[Any, ...]] = []
    stuck = asyncio.Event()

    async def steps(*args: Any) -> bool:
        handed.append((*args, len(persisted)))
        await stuck.wait()  # a slow or failing route, retried
        return True

    monkeypatch.setattr(chat_turn, "post_internal_turn_steps", steps)

    async def stepping(request):
        yield StepStartedBody(step=ToolStep(id="tool:1", tool="knowledge_search"))
        yield TextMessageStartBody(message_id="m")
        yield TextMessageContentBody(message_id="m", delta="Antwort.")
        yield StepFinishedBody(step=ToolStep(id="tool:1", tool="knowledge_search", status="ok"))
        yield _finished(request, text="Antwort.")

    sock = harness(stepping).connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: bff.outcomes)  # told while the steps are still on their way

    [(conversation_id, _organization_id, turn_id, frames, rows_before)] = handed
    assert (conversation_id, turn_id) == (CONV, WAKE)  # the question is the turn's own row
    assert [(frame["type"], frame["step"]["id"]) for frame in frames] == [
        ("STEP_STARTED", "tool:1"),
        ("STEP_FINISHED", "tool:1"),
    ]
    assert rows_before == 1  # after the answer row
    stuck.set()
    await _settle_background()


async def test_a_turn_that_took_no_step_hands_nothing_over(harness, monkeypatch):
    handed: list[tuple[Any, ...]] = []

    async def steps(*args: Any) -> bool:
        handed.append(args)
        return True

    monkeypatch.setattr(chat_turn, "post_internal_turn_steps", steps)

    async def plain(request):
        yield _finished(request, text="Antwort.")

    sock = harness(plain).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")
    await _settle_background()

    assert handed == []


async def test_a_refused_headless_turn_reports_its_reason(harness, bff, outcome_contract):
    async def refused(request):
        yield _finished(request, text="Das Monatsbudget ist aufgebraucht.", outcome="refused")

    sock = harness(refused).connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: bff.outcomes)
    await _settle_background()

    assert bff.outcomes == [
        {
            "conversationId": CONV,
            "turnId": WAKE,
            "outcome": "refused",
            "reason": "Das Monatsbudget ist aufgebraucht.",
        }
    ]
    outcome_contract["TurnOutcomeRequest"].validate(bff.outcomes[0])


async def test_a_stopped_headless_turn_reports_stopped(harness, bff, outcome_contract):
    gate = Gate()
    sock = harness(gate.turn).connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: gate.calls)
    sock.client(type="cancel_turn", turn_id=WAKE)
    await until(lambda: bff.outcomes)
    await _settle_background()

    assert sock.events(WAKE)[-1]["outcome"] == "cancelled"
    assert bff.outcomes == [{"conversationId": CONV, "turnId": WAKE, "outcome": "stopped"}]
    outcome_contract["TurnOutcomeRequest"].validate(bff.outcomes[0])


async def test_a_failed_headless_turn_reports_failed_with_the_reader_s_words_never_the_trace(
    harness, bff, outcome_contract, persisted
):
    async def failing(request):
        yield TextMessageStartBody(message_id="m")
        raise RuntimeError('Traceback: File "/srv/secret.py", line 7, KeyError: org_42')

    sock = harness(failing).connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: bff.outcomes)
    await _settle_background()

    [report] = bff.outcomes
    assert (report["outcome"], report["turnId"]) == ("failed", WAKE)
    assert report["reason"] == sock.events(WAKE)[-1]["message"]
    assert "secret" not in report["reason"] and "Traceback" not in report["reason"]
    assert persisted == []
    outcome_contract["TurnOutcomeRequest"].validate(report)


async def test_a_headless_turn_with_no_result_reports_failed_once(harness, bff, outcome_contract):
    async def silent(request):
        yield TextMessageStartBody(message_id="m")

    sock = harness(silent).connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: bff.outcomes)
    await _settle_background()

    assert [report["outcome"] for report in bff.outcomes] == ["failed"]
    assert [event["type"] for event in sock.events(WAKE)].count("RUN_ERROR") == 1
    outcome_contract["TurnOutcomeRequest"].validate(bff.outcomes[0])


async def test_a_headless_question_the_fence_refuses_still_reports(harness, bff, monkeypatch, outcome_contract):
    owner, _, shared = _replicas()
    monkeypatch.setenv("CHAT_AFFINITY", "0")
    _bus_down(monkeypatch, shared, "set_nx", "get", "publish", "xadd")
    sock = harness(answering, owner).connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: bff.outcomes)
    await _settle_background()

    assert [(report["outcome"], report["turnId"]) for report in bff.outcomes] == [("refused", WAKE)]
    outcome_contract["TurnOutcomeRequest"].validate(bff.outcomes[0])


async def test_a_browser_turn_reports_nothing(harness, bff, persisted):
    sock = harness().connect()
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: persisted)
    await _settle_background()

    assert bff.outcomes == [] and bff.attempts == 0


@pytest.mark.parametrize("answer", [httpx.ConnectError("refused"), (500, {"error": "down"})])
async def test_a_failing_bff_neither_breaks_nor_holds_the_turn(harness, bff, persisted, answer):
    bff.answer = answer
    sock = harness().connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: _last(sock, WAKE) == "RUN_FINISHED")
    await _settle_background()

    assert sock.events(WAKE)[-1]["outcome"] == "answered"
    assert persisted and persisted[0]["text"] == "Antwort [1]."
    await until(lambda: bff.attempts >= 3)
    await asyncio.sleep(0.05)
    assert bff.attempts == 3  # retried briefly, then given up on and logged

    sock.client(type="user_message", message_id=WAKE_2, text="??")  # the socket serves on
    await until(lambda: _last(sock, WAKE_2) == "RUN_FINISHED")


@pytest.mark.parametrize("drain_timeout", [5.0, 0.05], ids=["finishes", "cut_short"])
async def test_a_drain_ends_only_once_the_outcome_of_its_headless_turn_is_reported(harness, monkeypatch, drain_timeout):
    reported: list[str] = []

    async def slow_notice(**report):
        await asyncio.sleep(0.2)
        reported.append(report["outcome"])
        return True

    monkeypatch.setattr(chat_turn, "post_internal_turn_outcome", slow_notice)
    gate = Gate()
    h = harness(gate.turn)
    sock = h.connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(lambda: gate.calls)

    draining = asyncio.create_task(h.registry.drain(timeout=drain_timeout))
    if drain_timeout > 1:
        gate.release.set()  # it finishes inside the drain; otherwise the drain cancels it
    await draining

    assert reported == (["answered"] if drain_timeout > 1 else ["stopped"])


def test_a_drain_waits_longer_than_the_workflow_teardown_of_the_turns_it_cancels():
    from agent_host import workflow_stream

    assert after_terminal_writes.drain_cancel_grace() > workflow_stream.PRODUCER_TEARDOWN_SECONDS


async def test_a_drain_reports_the_outcome_of_a_headless_turn_whose_teardown_hangs(harness, monkeypatch):
    from agent_host import workflow_stream

    monkeypatch.setattr(workflow_stream, "PRODUCER_TEARDOWN_SECONDS", 0.2)
    monkeypatch.setattr(after_terminal_writes, "DRAIN_CANCEL_MARGIN_SECONDS", 0.3)
    reported: list[str] = []

    async def notice(**report):
        reported.append(report["outcome"])
        return True

    monkeypatch.setattr(chat_turn, "post_internal_turn_outcome", notice)
    started, unstuck = asyncio.Event(), asyncio.Event()

    async def stubborn(request):
        try:
            yield TextMessageStartBody(message_id="m")
            started.set()
            await asyncio.sleep(3600)
        finally:
            await asyncio.shield(unstuck.wait())  # a call on a connection that went away with its pod

    h = harness(stubborn)
    sock = h.connect(headers=HEADLESS)
    sock.client(type="user_message", message_id=WAKE, text="?")
    await until(started.is_set)
    try:
        assert await h.registry.drain(timeout=0.01) == 1
    finally:
        unstuck.set()

    assert reported == ["stopped"]


async def test_a_headless_turn_whose_id_no_wake_mints_reports_nothing(harness, bff, persisted):
    sock = harness().connect(headers=HEADLESS)
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: persisted)
    await _settle_background()

    assert bff.attempts == 0


MARK = "33333333-0000-4000-8000-000000000003"
MARKED_DOCUMENT = "11111111-0000-4000-8000-000000000001"
THREAD = {
    "focus_region": {"page": 2, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.2, "annotation_id": MARK},
    "reply_in_thread": True,
    "focus_document_id": MARKED_DOCUMENT,
}
SIGNED = _envelope({"conversationId": CONV, "userId": "user_asker", "organizationId": "org-1"})


@pytest.fixture
def thread_posts(monkeypatch) -> list[tuple[dict, Any]]:
    made: list[tuple[dict, Any]] = []

    def post(name: str, request: dict, envelope: Any, **kwargs: Any) -> Any:
        assert name == "call-operation"
        made.append(({**request, "answerMessageId": kwargs.get("answer_message_id")}, envelope))
        return SimpleNamespace(is_error=False, text="ok")

    monkeypatch.setattr(client, "call_tool_result", post)
    return made


def _thread_turn(*, replied: bool = False, text: str = "Die Tür ist zu schmal [1].", fail: bool = False):

    async def turn(request):
        if replied:
            note_thread_post(MARK)
        settle_thread_reply()  # what `leave_canvas` does in the real workflow's `finally`
        if fail:
            raise RuntimeError("model gone")
        yield _finished(request, text=text)

    return turn


async def test_a_thread_question_the_model_left_unanswered_is_answered_in_the_thread(
    harness, thread_posts, bff, persisted
):
    sock = harness(_thread_turn()).connect(headers=[*SIGNED, *HEADLESS])
    sock.client(type="user_message", message_id=WAKE, text="@agent reicht die Tür?", **THREAD)
    await until(lambda: bff.outcomes)
    await _settle_background()

    [(payload, envelope)] = thread_posts
    answer = answer_message_id(CONV, WAKE)
    assert payload == {
        **as_merged_call(
            {
                "name": annotation_reply.REPLY_OPERATION,
                "input": {
                    "id": MARKED_DOCUMENT,
                    "annotationId": MARK,
                    "body": "Die Tür ist zu schmal.",
                    "idempotencyKey": f"{answer}:thread-reply",
                },
            }
        ),
        "answerMessageId": answer,
    }
    assert payload["name"] == "issue-comment-change"
    assert (envelope.header, envelope.signature) == (SIGNED[0][1].decode(), SIGNED[1][1].decode())
    assert [report["outcome"] for report in bff.outcomes] == ["answered"]


async def test_a_thread_the_model_replied_in_gets_nothing_more(harness, thread_posts, persisted):
    sock = harness(_thread_turn(replied=True)).connect(headers=SIGNED)
    sock.client(type="user_message", message_id=WAKE, text="?", **THREAD)
    await until(lambda: persisted)
    await _settle_background()

    assert thread_posts == []


async def test_a_question_asked_outside_a_thread_posts_into_none(harness, thread_posts, persisted):
    sock = harness(_thread_turn()).connect(headers=SIGNED)
    sock.client(type="user_message", message_id=WAKE, text="?", focus_region=THREAD["focus_region"])
    await until(lambda: persisted)
    await _settle_background()

    assert thread_posts == []


async def test_a_failed_thread_turn_posts_nothing(harness, thread_posts, bff):
    sock = harness(_thread_turn(fail=True)).connect(headers=[*SIGNED, *HEADLESS])
    sock.client(type="user_message", message_id=WAKE, text="?", **THREAD)
    await until(lambda: bff.outcomes)
    await _settle_background()

    assert thread_posts == []
    assert [report["outcome"] for report in bff.outcomes] == ["failed"]


async def test_a_stopped_thread_turn_posts_nothing(harness, thread_posts, persisted):
    release = asyncio.Event()

    async def waiting(request):
        settle_thread_reply()
        yield TextMessageStartBody(message_id="m")
        yield TextMessageContentBody(message_id="m", delta="Die Tür ")
        await release.wait()
        yield _finished(request, text="Die Tür ist zu schmal.")

    sock = harness(waiting).connect(headers=SIGNED)
    sock.client(type="user_message", message_id=WAKE, text="?", **THREAD)
    await until(lambda: len(sock.events(WAKE)) >= 3)
    sock.client(type="cancel_turn", turn_id=WAKE)
    await until(lambda: persisted)
    await _settle_background()

    assert persisted[0]["metadata"]["stopped"] is True
    assert thread_posts == []


async def test_one_turn_s_reply_is_not_the_next_turn_s(harness, thread_posts, persisted):
    turns = iter([_thread_turn(replied=True), _thread_turn(text="Zweite Antwort."), _thread_turn(text="Dritte.")])

    async def next_turn(request):
        async for body in next(turns)(request):
            yield body

    sock = harness(next_turn).connect(headers=SIGNED)
    sock.client(type="user_message", message_id=WAKE, text="?", **THREAD)
    await until(lambda: len(persisted) == 1)
    sock.client(type="user_message", message_id=WAKE_2, text="??", **THREAD)
    await until(lambda: len(persisted) == 2)
    sock.client(type="user_message", message_id=WAKE_3, text="???")
    await until(lambda: len(persisted) == 3)
    await _settle_background()

    assert [(payload["input"]["body"], payload["answerMessageId"]) for payload, _ in thread_posts] == [
        ("Zweite Antwort.", answer_message_id(CONV, WAKE_2))
    ]


async def test_a_turn_whose_only_search_was_literal_scores_navigate(harness, monkeypatch):
    from agent.common.turn_status import status_step

    scored: list[tuple[str, float | str]] = []

    def capture(scores, **_):
        scored.extend((score.name, score.value) for score in scores)
        return len(scores)

    monkeypatch.setattr(chat_run, "emit_scores", capture)

    async def turn(request):
        yield StepStartedBody(step=ToolStep(id="tool:1", tool="knowledge_search"))
        yield StepFinishedBody(step=status_step("literal-search:abc", channel="technical", match="exact"))
        yield StepFinishedBody(step=ToolStep(id="tool:1", tool="knowledge_search", status="ok"))
        yield _finished(request)

    sock = harness(turn).connect()
    sock.client(type="user_message", message_id="t1", text="Wo steht Brandabschnitt?")
    await until(lambda: _last(sock) == "RUN_FINISHED")
    await _settle_background()

    assert ("file-tools-used", "navigate") in scored


def test_a_service_token_turn_is_filed_under_the_envelope_user_not_internal():
    wire = chat_wire.TurnWire(CONV, "t1", ChatRegistry().publish)
    internal = {"type": "internal"}

    bare = chat_turn.RunningTurn(wire=wire, asker_subject=None)
    signed = chat_turn.RunningTurn(wire=wire, asker_subject=None, envelope_user_id="user_01")
    verified = chat_turn.RunningTurn(wire=wire, asker_subject="user_02", envelope_user_id="user_01")

    assert chat_run.trace_user_id(bare, internal) == "internal"
    assert chat_run.trace_user_id(signed, internal) == "user_01"
    assert chat_run.trace_user_id(verified, internal) == "user_02"


@pytest.fixture
def product_events(monkeypatch) -> list[tuple[str, dict]]:
    sent: list[tuple[str, dict]] = []
    monkeypatch.setattr(posthog_client, "capture", lambda event, **kwargs: sent.append((event, kwargs)) or True)
    return sent


def _finished_events(sent: list[tuple[str, dict]]) -> list[dict]:
    return [kwargs for event, kwargs in sent if event == "answer_finished"]


async def _settled_finished_events(sent: list[tuple[str, dict]]) -> list[dict]:
    await until(lambda: _finished_events(sent))
    await _settle_background()
    await asyncio.sleep(0.05)
    return _finished_events(sent)


async def test_an_answered_chat_turn_sends_answer_finished_once_with_its_ids(harness, product_events):
    sock = harness().connect()
    sock.client(type="user_message", message_id="t1", text="Wie lang?", reasoning_effort="high")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    [sent] = await _settled_finished_events(product_events)
    properties = sent["properties"]
    assert sent["distinct_id"] == "user_asker"
    assert {key: properties[key] for key in ("outcome", "message_id", "conversation_id", "effort", "door")} == {
        "outcome": "ok",
        "message_id": answer_message_id(CONV, "t1"),
        "conversation_id": CONV,
        "effort": "high",
        "door": "chat",
    }
    assert properties["session_source"] == "ui"
    assert isinstance(properties["duration_ms"], int) and properties["duration_ms"] >= 0
    assert "trigger" not in properties


async def test_a_turn_that_fails_before_it_streams_sends_answer_finished_error_once(harness, product_events):
    async def failing(request):
        raise RuntimeError("the model is down")
        yield  # pragma: no cover - makes this an async generator

    sock = harness(failing).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_ERROR")

    [sent] = await _settled_finished_events(product_events)
    assert (sent["properties"]["outcome"], sent["properties"]["error_code"]) == ("error", "workflow_error")
    assert [event for event, _ in product_events].count("answer_failed") == 1


async def test_a_stopped_turn_sends_answer_finished_aborted_once(harness, persisted, product_events):
    gate = Gate()
    sock = harness(gate.turn).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: "TEXT_MESSAGE_CONTENT" in _types(sock.events()))
    sock.client(type="cancel_turn", turn_id="t1")
    await until(lambda: persisted)
    sock.client(type="cancel_turn", turn_id="t1")  # a second Stop finds no turn and sends nothing
    await until(lambda: sock.rejected())

    assert [sent["properties"]["outcome"] for sent in await _settled_finished_events(product_events)] == ["aborted"]


async def test_a_question_the_fence_refuses_sends_answer_finished_refused(harness, monkeypatch, product_events):
    owner, _, shared = _replicas()
    monkeypatch.setenv("CHAT_AFFINITY", "0")
    _bus_down(monkeypatch, shared, "set_nx", "get", "publish", "xadd")
    sock = harness(answering, owner).connect()
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    assert [sent["properties"]["outcome"] for sent in await _settled_finished_events(product_events)] == ["refused"]


async def test_an_ask_through_an_agent_door_names_that_door_and_session_source(harness, bff, product_events):
    door = [(b"x-turn-door", b"a2a"), (b"x-turn-session-source", b"script")]
    sock = harness().connect(headers=[*HEADLESS, *door])
    trigger = {"kind": "agent_consult", "event_id": WAKE, "annotation_id": None}
    sock.client(type="user_message", message_id=WAKE, text="?", trigger=trigger, if_idle=True)
    await until(lambda: bff.outcomes)

    [sent] = await _settled_finished_events(product_events)
    properties = sent["properties"]
    assert (properties["door"], properties["session_source"], properties["trigger"]) == (
        "a2a",
        "script",
        "agent_consult",
    )
    assert properties["outcome"] == "ok"


async def test_a_browser_socket_cannot_name_an_agent_door(harness, product_events):
    sock = harness().connect(headers=[(b"x-turn-door", b"mcp"), (b"x-turn-session-source", b"mcp")])
    sock.client(type="user_message", message_id="t1", text="?")
    await until(lambda: _last(sock) == "RUN_FINISHED")

    [sent] = await _settled_finished_events(product_events)
    assert (sent["properties"]["door"], sent["properties"]["session_source"]) == ("chat", "ui")


async def test_a_wake_is_an_event_door_a_person_s_act_woke(harness, bff, product_events):
    sock = harness().connect(headers=HEADLESS)
    trigger = {"kind": "thread_mention", "event_id": "reply-7", "annotation_id": "a-1"}
    sock.client(type="user_message", message_id=WAKE, text="?", trigger=trigger)
    await until(lambda: bff.outcomes)

    [sent] = await _settled_finished_events(product_events)
    properties = sent["properties"]
    assert (properties["door"], properties["session_source"], properties["trigger"]) == (
        "event",
        "ui",
        "thread_mention",
    )


def test_the_door_headers_are_the_ones_the_bff_sends_and_its_proxy_strips():
    workspace = Path(__file__).resolve().parents[3] / "apps" / "workspace" / "bff"
    sender = (workspace / "turns" / "headless-mode.ts").read_text(encoding="utf-8")
    proxy = (workspace / "proxy" / "ws-upgrade-headers.js").read_text(encoding="utf-8")
    for header in (answer_finished.DOOR_HEADER, answer_finished.SESSION_SOURCE_HEADER):
        assert f"'{header}'" in sender
        assert f"'{header}'" in proxy
