from __future__ import annotations

import asyncio
import contextvars
import json
import logging
import time
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from agent.common.bff_http import SignedEnvelope
from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import TurnResult
from agent_host import internal_api
from agent_host import internal_retry
from agent_host.chat_registry import ChatRegistry
from agent_host.chat_turn import persist_turn_result
from agent_host.internal_api import MessageWrite
from agent_host.internal_api import SaveOutcome
from agent_host.late_answers import KEEP_SECONDS
from agent_host.late_answers import MAX_ANSWERS
from agent_host.late_answers import MAX_BYTES
from agent_host.late_answers import LateAnswers
from agent_host.late_answers import TurnSteps
from agent_host.late_answers import late_answers
from agent_host.late_answers import reset_late_answers_for_tests

ENVELOPE = SignedEnvelope(header="signed", signature="ab12")
SECRET_TEXT = "Die Stiege ist 1,20 m breit."
STEPS = TurnSteps("question-1", [{"type": "STEP_STARTED", "step": {"id": "tool:1"}}])


def _write(message_id: str = "answer-1", text: str = SECRET_TEXT) -> MessageWrite:
    payload = {"organizationId": "org_1", "id": message_id, "role": "assistant", "content": text}
    return MessageWrite("s_1", "org_1", payload, ENVELOPE)


async def _until(condition: Callable[[], bool]) -> None:
    deadline = time.monotonic() + 2
    while not condition():
        assert time.monotonic() < deadline, "condition never held"
        await asyncio.sleep(0.002)


class Server:
    def __init__(self, *outcomes: SaveOutcome) -> None:
        self.outcomes = list(outcomes)
        self.saves: list[MessageWrite] = []
        self.steps: list[TurnSteps] = []

    async def save(self, write: MessageWrite) -> SaveOutcome:
        self.saves.append(write)
        return self.outcomes.pop(0) if len(self.outcomes) > 1 else self.outcomes[0]

    async def send_steps(self, _write: MessageWrite, steps: TurnSteps) -> None:
        self.steps.append(steps)

    def answers(self, **limits: Any) -> LateAnswers:
        return LateAnswers(**{"delays": (0.001,), **limits}, save=self.save, send_steps=self.send_steps)


@pytest.fixture(autouse=True)
def _logged(caplog):
    caplog.set_level(logging.INFO)
    reset_late_answers_for_tests()
    yield
    assert SECRET_TEXT not in caplog.text
    reset_late_answers_for_tests()


async def test_an_answer_is_saved_with_its_envelope_and_steps_once_the_chat_exists(caplog):
    server = Server(SaveOutcome.NOT_CREATED, SaveOutcome.UNAVAILABLE, SaveOutcome.SAVED)
    kept = server.answers()
    kept.keep(_write(), STEPS, SaveOutcome.NOT_CREATED)
    await _until(lambda: bool(server.steps))

    assert server.saves == [_write()] * 3
    assert server.steps == [STEPS]
    assert (len(kept), kept.bytes_held) == (0, 0)
    assert "Answer answer-1 of conversation s_1 was saved" in caplog.text


@pytest.mark.parametrize("final", [SaveOutcome.DELETED, SaveOutcome.NO_ACCESS, SaveOutcome.REFUSED])
async def test_a_final_answer_of_the_server_ends_the_waiting_at_once(caplog, final):
    server = Server(SaveOutcome.NOT_CREATED, final)
    kept = server.answers()
    kept.keep(_write(), STEPS, SaveOutcome.NOT_CREATED)
    await _until(lambda: len(kept) == 0)

    assert len(server.saves) == 2
    assert server.steps == []
    assert f"Answer answer-1 of conversation s_1 is given up after 0s: {final}" in caplog.text


async def test_a_first_save_the_server_refused_for_good_is_counted_and_never_kept(caplog):
    server = Server(SaveOutcome.SAVED)
    kept = server.answers()
    kept.keep(_write(), None, SaveOutcome.DELETED)
    assert len(kept) == 0
    assert "given up after 0s: deleted" in caplog.text


async def test_the_waiting_ends_when_the_time_is_over(caplog):
    server = Server(SaveOutcome.NOT_CREATED)
    kept = server.answers(keep_seconds=0.03)
    kept.keep(_write(), None, SaveOutcome.NOT_CREATED)
    await _until(lambda: len(kept) == 0)
    assert "time_over" in caplog.text


async def test_the_oldest_makes_room_when_there_are_too_many(caplog):
    kept = Server(SaveOutcome.NOT_CREATED).answers(max_answers=2, delays=(60,))
    for name in ("a", "b", "c"):
        kept.keep(_write(name), None, SaveOutcome.NOT_CREATED)
    assert len(kept) == 2
    assert "Answer a of conversation s_1 is given up after 0s: full" in caplog.text


async def test_bytes_are_bounded_too_and_count_the_steps(caplog):
    kept = Server(SaveOutcome.UNAVAILABLE).answers(max_bytes=5_000, delays=(60,))
    kept.keep(_write("a", "ä" * 1_000), TurnSteps("q", [{"value": "x" * 1_500}]), SaveOutcome.UNAVAILABLE)
    assert 3_500 < kept.bytes_held < 4_000
    kept.keep(_write("b", "x" * 1_500), None, SaveOutcome.UNAVAILABLE)
    assert len(kept) == 1
    assert "Answer a of conversation s_1 is given up after 0s: full" in caplog.text

    kept.keep(_write("huge", "x" * 6_000), None, SaveOutcome.UNAVAILABLE)
    assert len(kept) == 1
    assert "Answer huge of conversation s_1 is given up after 0s: full" in caplog.text


async def test_a_waiting_answer_holds_on_to_nothing_of_its_turn():
    of_the_turn: contextvars.ContextVar[object | None] = contextvars.ContextVar("of_the_turn", default=None)
    of_the_turn.set(object())
    seen: list[object | None] = []

    async def save(_write: MessageWrite) -> SaveOutcome:
        seen.append(of_the_turn.get())
        return SaveOutcome.SAVED

    kept = LateAnswers(delays=(0,), save=save)
    kept.keep(_write(), None, SaveOutcome.NOT_CREATED)
    await _until(lambda: bool(seen))
    assert seen == [None]


async def test_a_stopping_host_tries_once_more_at_once_and_keeps_nothing_new(caplog):
    server = Server(SaveOutcome.SAVED)
    kept = server.answers(delays=(60,))
    kept.keep(_write(), STEPS, SaveOutcome.NOT_CREATED)
    await asyncio.wait_for(kept.drain(1), timeout=0.5)
    assert len(server.saves) == 1
    assert server.steps == [STEPS]

    kept.keep(_write("late"), None, SaveOutcome.NOT_CREATED)
    assert len(kept) == 0
    assert "Answer late of conversation s_1 is given up after 0s: shutdown" in caplog.text


async def test_a_stopping_host_waits_no_longer_than_its_grace_period(caplog):
    async def never(_write: MessageWrite) -> SaveOutcome:
        await asyncio.Event().wait()
        return SaveOutcome.SAVED

    kept = LateAnswers(delays=(60,), save=never)
    kept.keep(_write(), None, SaveOutcome.NOT_CREATED)
    await asyncio.wait_for(kept.drain(0.05), timeout=0.5)
    assert len(kept) == 0
    assert "shutdown" in caplog.text


class Route:
    def __init__(self, *answers: tuple[int, dict[str, Any]]) -> None:
        self.answers = list(answers)
        self.requests: list[httpx.Request] = []

    def reply(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        status, body = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        return httpx.Response(status, json=body)


@pytest.fixture
def route(monkeypatch):
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://frontend:3000")
    monkeypatch.setenv("INTERNAL_API_TOKEN", "a-real-secret-token")
    monkeypatch.setattr(internal_retry, "RETRY_DELAYS_SECONDS", (0.0, 0.0))
    real = httpx.AsyncClient
    current = Route((201, {}))
    monkeypatch.setattr(
        internal_api.httpx, "AsyncClient", lambda **_: real(transport=httpx.MockTransport(lambda r: current.reply(r)))
    )
    return current


NOT_CREATED = (404, {"code": "CONVERSATION_NOT_CREATED"})
FINISHED = RunFinishedBody(outcome="answered", result=TurnResult(message_id="answer-1", text=SECRET_TEXT))


async def _finish(envelope: SignedEnvelope | None = ENVELOPE) -> bool:
    return await persist_turn_result(
        conversation_id="s_1", organization_id="org_1", finished=FINISHED, envelope=envelope
    )


async def test_an_answer_whose_chat_is_not_there_yet_waits_and_returns_to_the_turn(route):
    route.answers = [NOT_CREATED]
    assert await _finish() is False
    assert len(late_answers()) == 1
    [request] = route.requests
    assert (request.headers["x-request-context"], request.headers["x-request-context-sig"]) == ("signed", "ab12")
    assert json.loads(request.content)["createdAt"]


async def test_a_waiting_answer_keeps_the_time_it_was_finished(route):
    route.answers = [NOT_CREATED, (201, {})]
    await _finish()
    await late_answers().drain(1)
    first, second = (json.loads(request.content) for request in route.requests)
    assert first == second


@pytest.mark.parametrize(
    ("answer", "waits"),
    [
        (NOT_CREATED, True),
        ((503, {"code": "SERVICE_UNAVAILABLE"}), True),
        ((500, {"code": "INTERNAL"}), True),
        ((404, {"code": "NOT_FOUND"}), False),
        ((404, {}), False),
        ((403, {"code": "FORBIDDEN"}), False),
        ((410, {"code": "CONVERSATION_DELETED"}), False),
        ((401, {"code": "UNAUTHORIZED"}), False),
    ],
)
async def test_only_a_chat_not_created_yet_or_a_server_in_trouble_is_waited_for(route, answer, waits):
    route.answers = [answer]
    await _finish()
    assert len(late_answers()) == (1 if waits else 0)


async def test_an_answer_without_a_signed_asker_is_saved_once_as_before_and_never_kept(route):
    route.answers = [NOT_CREATED]
    assert await _finish(envelope=None) is False
    assert len(late_answers()) == 0
    [request] = route.requests
    assert "x-request-context" not in request.headers


async def test_the_registry_drain_gives_waiting_answers_their_last_try(route):
    route.answers = [NOT_CREATED, (201, {})]
    await _finish()
    await asyncio.wait_for(ChatRegistry().drain(0), timeout=1)
    assert len(route.requests) == 2
    assert len(late_answers()) == 0


def test_the_limits_of_one_host():
    assert (KEEP_SECONDS, MAX_ANSWERS, MAX_BYTES) == (900, 200, 20_000_000)
