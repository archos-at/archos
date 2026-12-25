from __future__ import annotations

import base64
import hashlib
import hmac
import json
from typing import Any

import pytest

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import bff_http
from agent.tools.workspace import presenters
from agent.tools.workspace import register as workspace

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind

PROJECT = "3f8b0d2e-0000-4000-8000-000000000001"
OTHER_PROJECT = "3f8b0d2e-0000-4000-8000-000000000002"
OP = presenters.TASK_DELEGATE_OPERATION

ACCEPTED = {
    "taskId": "task-1",
    "kind": "submission_check",
    "title": "Einreichcheck: Bauansuchen Haus A",
    "status": "running",
    "conversationId": "s_conv_2",
    "dueAt": "2026-09-18T23:59:59.999Z",
    "scheduled": False,
    "nextRunAt": None,
}


def door_answer(structured: dict[str, Any] | None, *, text: str = "ok", is_error: bool = False) -> str:
    result: dict[str, Any] = {"content": [{"type": "text", "text": text}], "isError": is_error}
    if structured is not None:
        result["structuredContent"] = structured
    return json.dumps({"jsonrpc": "2.0", "id": 1, "result": result})


def signed_turn(project: str | None) -> dict[str, str]:
    payload: dict[str, Any] = {
        "organizationId": "org_1",
        "userId": "user_1",
        "conversationId": "conv-1",
        "issuedAt": 1_757_500_000_000,
    }
    if project is not None:
        payload["projectId"] = project
    raw = json.dumps(payload)
    header = base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")
    signature = hmac.new(SECRET.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return {"x-request-context": header, "x-request-context-sig": signature}


@pytest.fixture(autouse=True)
def _backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")


@pytest.fixture
def answers() -> list[str]:
    return []


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch, answers: list[str]) -> list[Any]:
    requests: list[Any] = []

    def _open(request: Any, timeout: float) -> _Response:
        requests.append(request)
        return _Response(answers.pop(0) if answers else door_answer(ACCEPTED))

    monkeypatch.setattr(bff_http._opener, "open", _open)
    return requests


@pytest.fixture
def registry() -> Any:
    bound = CardRegistry()
    token = set_card_registry(bound)
    yield bound
    reset_card_registry(token)


def in_project(monkeypatch: pytest.MonkeyPatch, project: str | None = PROJECT) -> None:
    bind(monkeypatch, signed_turn(project))


def sent_input(request: Any) -> dict[str, Any]:
    return json.loads(request.data)["params"]["arguments"]["input"]


def task_cards(registry: CardRegistry) -> list[dict[str, Any]]:
    return [card for card in registry.snapshot() if card["type"] == "task_created"]


BODY = {"kind": "submission_check", "goal": "Mach den Einreichcheck bis Freitag", "due": "2026-09-18"}


async def delegate(arguments: dict[str, Any] | None = None) -> str:
    asked = arguments if arguments is not None else {"params": {"id": PROJECT}, "body": BODY}
    return await workspace.run_call("task-change", {"act": "delegate", **asked})


class TestPrepare:
    async def test_it_fills_the_project_of_the_turn_when_the_call_names_none(self, monkeypatch) -> None:
        in_project(monkeypatch)
        prepared = await presenters.PRESENTERS[OP].prepare({"name": OP, "input": {"body": BODY}})
        assert prepared["input"]["params"] == {"id": PROJECT}
        assert prepared["input"]["body"] == BODY

    async def test_it_keeps_a_named_project_that_is_the_turns_own(self, monkeypatch) -> None:
        in_project(monkeypatch)
        prepared = await presenters.PRESENTERS[OP].prepare(
            {"name": OP, "input": {"params": {"id": PROJECT}, "body": BODY}}
        )
        assert prepared["input"]["params"] == {"id": PROJECT}

    async def test_it_refuses_a_project_other_than_the_turns(self, monkeypatch, sent) -> None:
        in_project(monkeypatch)
        answer = await delegate({"params": {"id": OTHER_PROJECT}, "body": BODY})
        assert "another one" in answer
        assert sent == []

    async def test_a_turn_with_no_project_delegates_nothing(self, monkeypatch, sent) -> None:
        in_project(monkeypatch, project=None)
        answer = await delegate()
        assert "no project" in answer
        assert sent == []

    async def test_an_empty_goal_is_refused_as_a_misfit_and_nothing_is_posted(self, monkeypatch, sent, emitted) -> None:
        in_project(monkeypatch)
        answer = await delegate({"params": {"id": PROJECT}, "body": {**BODY, "goal": "   "}})
        assert "description" in answer
        assert sent == []
        assert [step.failure for step in emitted.steps if step.kind == "action"] == [None, "misfit"]

    async def test_the_goal_is_collapsed_and_one_too_long_is_refused_whole(self, monkeypatch, sent, answers) -> None:
        in_project(monkeypatch)
        await delegate({"params": {"id": PROJECT}, "body": {**BODY, "goal": "  Schreib   den\n  Aktenvermerk  "}})
        assert sent_input(sent[-1])["body"]["goal"] == "Schreib den Aktenvermerk"

        posted = len(sent)
        answer = await delegate(
            {"params": {"id": PROJECT}, "body": {**BODY, "goal": "x" * (presenters.TASK_GOAL_MAX_CHARS + 50)}}
        )
        assert "at most 500 characters; this one has 550" in answer
        assert len(sent) == posted

    async def test_a_refusal_reaches_the_model_as_its_answer_not_as_an_error(self, monkeypatch) -> None:
        in_project(monkeypatch, project=None)
        assert (await delegate()).startswith("Error:")


class TestTheWire:
    async def test_it_posts_the_task_to_the_project_of_the_turn_as_one_call(self, monkeypatch, sent) -> None:
        in_project(monkeypatch)
        await delegate({"body": BODY})

        (request,) = sent
        assert request.full_url == "http://bff.test/api/mcp"
        assert json.loads(request.data)["params"]["arguments"]["name"] == "task-change"
        assert sent_input(request) == {"act": "delegate", "params": {"id": PROJECT}, "body": BODY}

    async def test_it_echoes_the_envelope_of_its_own_turn(self, monkeypatch, sent) -> None:
        in_project(monkeypatch)
        await delegate({"body": BODY})
        assert sent[0].get_header("X-request-context") == signed_turn(PROJECT)["x-request-context"]

    async def test_a_run_with_no_envelope_delegates_nothing(self, monkeypatch, sent) -> None:
        bind(monkeypatch, {})
        answer = await delegate()
        assert "signed request context" in answer
        assert sent == []


class TestWhatTheReaderSees:
    async def test_it_emits_one_task_created_card_from_the_answer(self, monkeypatch, sent, registry) -> None:
        in_project(monkeypatch)
        await delegate()

        (card,) = task_cards(registry)
        assert card["task_id"] == "task-1"
        assert card["title"] == "Einreichcheck: Bauansuchen Haus A"
        assert card["conversation_id"] == "s_conv_2"
        assert card["due_at"] == "2026-09-18T23:59:59.999Z"
        assert card["goal"] == "Mach den Einreichcheck bis Freitag"
        assert card["kind"] == "submission_check"

    async def test_the_answer_says_the_work_is_running_and_not_done(self, monkeypatch, sent) -> None:
        in_project(monkeypatch)
        answer = await delegate()
        assert "Task created" in answer
        assert "NOT done" in answer

    async def test_a_scheduled_answer_says_the_plan_stands_and_nothing_ran_yet(
        self, monkeypatch, sent, answers, registry
    ) -> None:
        in_project(monkeypatch)
        answers.append(door_answer({**ACCEPTED, "scheduled": True, "nextRunAt": "2026-09-21T08:00:00.000Z"}))
        answer = await delegate({"params": {"id": PROJECT}, "body": {**BODY, "cadence": "0 8 * * 1"}})
        assert "Schedule created" in answer
        assert "not now" in answer
        assert "The first run is planned for 2026-09-21T08:00:00.000Z." in answer
        assert "NOT done" not in answer

    async def test_a_refusal_from_the_route_says_nothing_was_created(
        self, monkeypatch, sent, answers, registry
    ) -> None:
        in_project(monkeypatch)
        answers.append(
            door_answer(None, text="the workspace refused: Tasks and schedules are not available", is_error=True)
        )
        answer = await delegate()
        assert "was not accepted" in answer
        assert "not available" in answer
        assert task_cards(registry) == []

    async def test_a_missing_card_registry_does_not_cost_the_delegation(self, monkeypatch, sent) -> None:
        in_project(monkeypatch)
        answer = await delegate()
        assert "Task created" in answer
        assert len(sent) == 1

    async def test_a_rate_limited_door_is_told_to_call_again(self, monkeypatch, sent, answers) -> None:
        in_project(monkeypatch)
        answers.append(door_answer({"problem": {"status": 429}}, text="x", is_error=True))
        assert await delegate() == workspace.RATE_LIMITED
