from __future__ import annotations

import asyncio
import logging
from typing import Any

import httpx
import openai
import pytest
from agent_testing.intake import JOB
from agent_testing.intake import NEEDS
from agent_testing.intake import NEEDS_BODY
from agent_testing.intake import recorded_all
from agent_testing.intake import wire_errors
from langchain.agents.middleware import model_retry as langchain_retry
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.outputs import ChatResult
from pydantic import PrivateAttr

from agent.agents.intake import finishing
from agent.agents.intake.agent import ProjectIntakeAgent
from agent.agents.intake.models import IntakeAgentState
from agent.agents.intake.read_log import current_read_log
from agent.common import LLMProvider
from agent.common.cost_tracking import BudgetExceededError


class ScriptedModel(BaseChatModel):
    _script: list[AIMessage] = PrivateAttr(default_factory=list)
    _seen: list[list[Any]] = PrivateAttr(default_factory=list)

    def __init__(self, script: list[AIMessage], **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._script = list(script)

    @property
    def _llm_type(self) -> str:
        return "scripted"

    @property
    def seen(self) -> list[list[Any]]:
        return self._seen

    def bind_tools(self, tools: Any, **kwargs: Any) -> ScriptedModel:
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kwargs) -> ChatResult:
        self._seen.append(list(messages))
        message = self._script.pop(0) if len(self._script) > 1 else self._script[0]
        calls = [{**call, "id": f"{call['name']}-{len(self._seen)}"} for call in message.tool_calls]
        message = message.model_copy(update={"tool_calls": calls}) if calls else message
        return ChatResult(generations=[ChatGeneration(message=message)])


def _call(name: str, **arguments: Any) -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": arguments, "id": name}])


def _agent(model: BaseChatModel, **kwargs: Any) -> ProjectIntakeAgent:
    provider = LLMProvider()
    provider.set_default(model)
    return ProjectIntakeAgent(llm_provider=provider, tools=[], job_id=JOB, **kwargs)


def _state() -> IntakeAgentState:
    return IntakeAgentState(messages=[HumanMessage(content="Neue Dokumente hochgeladen")], organization_id="org-1")


READ_AND_RECORD = [
    _call("read_document", file_name="Baubeschreibung.pdf", pages=[2, 3]),
    _call(
        "record_values",
        values=[
            {
                "key": "storeys_above_ground@bldg1",
                "value": 3,
                "file_name": "Baubeschreibung.pdf",
                "page": 3,
                "quote": "Das Gebäude hat drei oberirdische Geschoße",
            }
        ],
    ),
]


@pytest.fixture
def needs_covered_after_record():
    calls: list[dict[str, Any]] = []

    def answer(body: dict[str, Any]) -> dict[str, Any]:
        calls.append(body)
        if len(calls) == 1:
            return NEEDS_BODY
        return {**NEEDS_BODY, "needs": [{**NEEDS[0], "state": "suggested", "decisive": False}, *NEEDS[1:]]}

    return answer


class TestTheLoop:
    async def test_it_starts_from_the_needs_reads_records_and_finishes_once(
        self, signed_run, route, project, intake_schema, needs_covered_after_record
    ):
        fake = route(record=recorded_all(), needs=needs_covered_after_record)
        model = ScriptedModel([*READ_AND_RECORD, _call("finish_intake", summary="Drei Geschoße gefunden.")])

        result = await _agent(model).run(_state())

        first = model.seen[0]
        opening = next(message for message in first if isinstance(message, HumanMessage)).content
        assert "storeys_above_ground@bldg1" in opening and "Occasion: Neue Dokumente hochgeladen" in opening
        assert "What the last reading found" not in opening, "no note before a first reading finished"
        assert [body["op"] for body in fake.bodies()] == ["needs", "progress", "record", "needs", "finish"]
        assert [body["filesOpened"] for body in fake.bodies("progress")] == [["Baubeschreibung.pdf"]]
        assert wire_errors(intake_schema, fake) == []
        (finish,) = fake.bodies("finish")
        assert finish["documentsRead"] == ["Baubeschreibung.pdf"]
        assert finish["summary"] == "Drei Geschoße gefunden."
        assert result.outcome["ended"] == "model" and result.outcome["suggested"] == 1
        assert len(model.seen) == 3, "finish_intake ends the loop: no model call after it"
        assert current_read_log() is None, "the run's read log is unbound after the run"

    async def test_a_model_that_stops_without_finishing_is_finished_in_code(self, signed_run, route, project):
        fake = route(record=recorded_all())
        model = ScriptedModel([*READ_AND_RECORD, AIMessage(content="Ich habe drei Geschoße gefunden.")])

        result = await _agent(model).run(_state())

        (finish,) = fake.bodies("finish")
        assert finish["summary"] == "Ich habe drei Geschoße gefunden."
        assert result.outcome["ended"] == "model_without_finish" and result.outcome["finished"]

    async def test_a_model_call_the_provider_refuses_is_asked_again(self, signed_run, route, project, monkeypatch):
        async def at_once(_delay: float) -> None:
            return None

        class Recovering(ScriptedModel):
            def _generate(self, messages, stop=None, run_manager=None, **kwargs) -> ChatResult:
                if not self.seen:
                    self.seen.append(list(messages))
                    request = httpx.Request("POST", "https://models.example.test")
                    raise openai.APIStatusError("overloaded", response=httpx.Response(503, request=request), body=None)
                return super()._generate(messages, stop, run_manager, **kwargs)

        monkeypatch.setattr(langchain_retry.asyncio, "sleep", at_once)
        fake = route()

        result = await _agent(Recovering([_call("finish_intake", summary="Fertig.")])).run(_state())

        (finish,) = fake.bodies("finish")
        assert finish["summary"] == "Fertig." and result.outcome["ended"] == "model"

    async def test_a_model_that_never_stops_is_finished_at_the_step_budget(self, signed_run, route, project):
        fake = route()
        model = ScriptedModel([_call("read_document", file_name="Baubeschreibung.pdf")])

        result = await _agent(model, max_tool_steps=3).run(_state())

        (finish,) = fake.bodies("finish")
        assert "Schrittbudget" in finish["summary"]
        assert result.outcome["ended"] == "step_limit"

    async def test_a_slow_model_is_finished_at_the_time_budget(self, signed_run, route, project):
        class SlowModel(ScriptedModel):
            async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
                await asyncio.sleep(5)
                return self._generate(messages)

        fake = route()
        result = await _agent(SlowModel([AIMessage(content="x")]), max_run_seconds=0.05).run(_state())

        (finish,) = fake.bodies("finish")
        assert "Zeitbudget" in finish["summary"]
        assert result.outcome["ended"] == "time_budget"

    async def test_a_failing_model_still_finishes(self, signed_run, route, project):
        class BrokenModel(ScriptedModel):
            def _generate(self, messages, stop=None, run_manager=None, **kwargs):
                raise RuntimeError("provider down")

        fake = route()
        result = await _agent(BrokenModel([AIMessage(content="x")])).run(_state())

        assert len(fake.bodies("finish")) == 1
        assert result.outcome["ended"] == "error"

    async def test_an_exhausted_budget_finishes_without_an_error_log(self, signed_run, route, project, caplog):
        class BudgetModel(ScriptedModel):
            def _generate(self, messages, stop=None, run_manager=None, **kwargs):
                raise BudgetExceededError("organization")

        fake = route()
        with caplog.at_level(logging.INFO):
            result = await _agent(BudgetModel([AIMessage(content="x")])).run(_state())

        (finish,) = fake.bodies("finish")
        assert "Nutzungsbudget" in finish["summary"]
        assert result.outcome["ended"] == "llm_budget"
        assert not [record for record in caplog.records if record.levelno >= logging.ERROR]


class TestTheFinishHold:
    async def test_a_first_finish_with_decisive_needs_open_and_files_unread_is_held_once(
        self, signed_run, route, project
    ):
        fake = route(record=recorded_all())
        model = ScriptedModel([*READ_AND_RECORD, _call("finish_intake", summary="Drei Geschoße gefunden.")])

        result = await _agent(model).run(_state())

        ops = [body["op"] for body in fake.bodies() if body["op"] != "progress"]
        assert ops == ["needs", "record", "needs", "finish"]
        held = model.seen[3][-1].content
        assert held.startswith("Not finished yet.") and "storeys_above_ground@bldg1" in held
        assert "Einreichplan.pdf" in held and "Baubeschreibung.pdf" not in held
        assert len(model.seen) == 4, "the second call finishes, and nothing runs after it"
        assert result.outcome["ended"] == "model" and result.outcome["finish_held"] is True

    async def test_past_the_step_budget_the_finish_is_never_held(self, signed_run, route, project):
        fake = route(record=recorded_all())
        model = ScriptedModel([*READ_AND_RECORD, _call("finish_intake", summary="Budget aufgebraucht.")])

        result = await _agent(model, max_tool_steps=2).run(_state())

        assert [body["op"] for body in fake.bodies() if body["op"] != "progress"] == ["needs", "record", "finish"]
        assert result.outcome["ended"] == "model" and result.outcome["finish_held"] is False

    async def test_a_model_that_never_finishes_after_a_hold_is_still_finished_in_code(self, signed_run, route, project):
        fake = route(record=recorded_all())
        model = ScriptedModel(
            [*READ_AND_RECORD, _call("finish_intake", summary="Fertig."), AIMessage(content="Ich höre hier auf.")]
        )

        result = await _agent(model).run(_state())

        (finish,) = fake.bodies("finish")
        assert finish["summary"] == "Ich höre hier auf."
        assert result.outcome["ended"] == "model_without_finish" and result.outcome["finished"]


class TestAFinishTheWorkspaceDoesNotTake:
    @pytest.fixture
    def waited(self, monkeypatch) -> list[float]:
        waited: list[float] = []

        async def wait(seconds: float) -> None:
            waited.append(seconds)

        monkeypatch.setattr(finishing, "sleep", wait)
        return waited

    @staticmethod
    def _down_for(tries: int) -> Any:
        failures = iter(([TimeoutError("timed out"), 503] * tries)[:tries])
        return lambda _body: next(failures, {"status": "ready"})

    async def test_a_short_outage_is_waited_out_and_the_summary_arrives(self, signed_run, route, project, waited):
        fake = route(record=recorded_all(), finish=self._down_for(2))
        model = ScriptedModel([*READ_AND_RECORD, _call("finish_intake", summary="Drei Geschoße gefunden.")])

        result = await _agent(model).run(_state())

        sent = [(body["summary"], body["documentsRead"]) for body in fake.bodies("finish")]
        assert sent == [("Drei Geschoße gefunden.", ["Baubeschreibung.pdf"])] * 3
        assert waited == list(finishing.FINISH_RETRY_SECONDS[:2])
        assert result.outcome["finished"] and result.outcome["finish_status"] == "ready"
        assert len(model.seen) == 4, "held once, then finished: no model call after it"

    async def test_after_a_longer_one_the_model_may_finish_again(self, signed_run, route, project, waited):
        fake = route(record=recorded_all(), finish=self._down_for(1 + len(finishing.FINISH_RETRY_SECONDS)))
        model = ScriptedModel([*READ_AND_RECORD, _call("finish_intake", summary="Drei Geschoße gefunden.")])

        result = await _agent(model).run(_state())

        assert model.seen[-1][-1].content.startswith("Not finished: ")
        assert len(fake.bodies("finish")) == 2 + len(finishing.FINISH_RETRY_SECONDS)
        assert result.outcome["ended"] == "model" and result.outcome["finished"]

    async def test_the_models_own_summary_is_the_one_sent_in_the_end(self, signed_run, route, project, waited):
        fake = route(record=recorded_all(), finish=503)
        model = ScriptedModel(
            [*READ_AND_RECORD, *[_call("finish_intake", summary="Drei Geschoße.")] * 2, AIMessage(content="Fertig.")]
        )

        result = await _agent(model).run(_state())

        assert {body["summary"] for body in fake.bodies("finish")} == {"Drei Geschoße."}
        assert not result.outcome["finished"]
        assert result.messages[-1].content == "Drei Geschoße."

    async def test_a_reading_that_is_no_longer_current_is_not_sent_again(self, signed_run, route, project, waited):
        fake = route(record=recorded_all(), finish=409)
        model = ScriptedModel([*READ_AND_RECORD, _call("finish_intake", summary="Drei Geschoße gefunden.")])

        await _agent(model).run(_state())

        assert len(fake.bodies("finish")) == 1 and waited == []


class TestWhenNothingCanBeRecorded:
    async def test_a_run_without_an_envelope_reads_nothing_and_says_why(self, unsigned_run, route, project):
        fake = route()
        model = ScriptedModel([AIMessage(content="x")])

        result = await _agent(model).run(_state())

        assert fake.requests == []
        assert model.seen == [], "no model call for a run that can record nothing"
        assert "no signed identity" in result.messages[-1].content
        assert result.outcome["ended"] == "refused" and not result.outcome["finished"]

    async def test_a_stale_reading_is_not_finished(self, signed_run, route, project):
        fake = route(needs=409)
        result = await _agent(ScriptedModel([AIMessage(content="x")])).run(_state())

        assert fake.bodies("finish") == []
        assert result.outcome["ended"] == "refused"

    @pytest.mark.parametrize("status", [401, 403])
    async def test_an_identity_the_bff_refuses_is_not_finished(self, signed_run, route, project, status):
        fake = route(needs=status)
        result = await _agent(ScriptedModel([AIMessage(content="x")])).run(_state())

        assert fake.bodies("finish") == []
        assert result.outcome["ended"] == "refused" and not result.outcome["finished"]


class TestTheOpening:
    def test_it_is_the_projects_state_with_the_last_readings_note(self):
        from agent_testing.intake import NEEDS_BODY

        from agent.agents.intake.agent import first_message

        opening = first_message(
            "Neue Dokumente hochgeladen", {**NEEDS_BODY, "previousSummary": "Einreichplan gelesen; Fluchtniveau offen."}
        )
        assert "as it stands" in opening
        assert "What the last reading found (its own summary): Einreichplan gelesen; Fluchtniveau offen." in opening
        assert "storeys_above_ground@bldg1" in opening and "Baubeschreibung.pdf" in opening


class TestThePrompt:
    def test_it_names_every_tool_once_and_states_the_budget_as_information(self):
        from agent.agents.intake.agent import system_prompt

        rendered = system_prompt(max_steps=80, max_run_seconds=1200)
        assert "About 80 tool calls and 20 minutes" in rendered
        for tool in (
            "intake_needs",
            "list_files",
            "knowledge_search",
            "read_document",
            "read_passage",
            "record_values",
            "propose_building",
            "withdraw_values",
            "finish_intake",
        ):
            assert f"`{tool}`" in rendered, tool
