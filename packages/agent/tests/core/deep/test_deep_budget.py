from __future__ import annotations

from typing import Any

import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common import turn_status
from agent.common.cost_tracking import CostTracker
from agent.common.cost_tracking import UsageEvent
from agent.common.cost_tracking import cost_tracker_var
from agent.common.retrieval_rounds import WIDTH_CAP_MESSAGE
from agent.core.deep.middleware.rounds import NO_TOOL_CALLS
from agent.core.deep.middleware.rounds import SYNTHESIS_ANCHOR

RAN: list[str] = []


@tool(description="Search the OIB knowledge corpus.")
def knowledge_search(query: str) -> str:
    RAN.append(f"knowledge_search:{query}")
    return f"Treffer zu: {query}"


@tool(description="Open a named passage of a known document.")
def read_passage(document: str) -> str:
    RAN.append(f"read_passage:{document}")
    return f"Passage aus {document}"


_TOOLS = [knowledge_search, read_passage]

_ANSWER = AIMessage(content="Die Antwort [1].")


def _spend(tracker: CostTracker, tokens: int) -> None:
    tracker.record(
        UsageEvent(
            model="m",
            requested_model="m",
            generation_id=None,
            prompt_tokens=tokens,
            completion_tokens=10,
            total_tokens=tokens + 10,
            cached_tokens=0,
            reasoning_tokens=0,
            cost_usd=0.0,
            cost_source="usage_field",
            is_byok=None,
        )
    )


@pytest.fixture(autouse=True)
def _clean_slate():
    RAN.clear()
    turn_status._retrieval_round.set(None)
    yield
    turn_status._retrieval_round.set(None)


@pytest.fixture
def tracker():
    tracker = CostTracker(organization_id="org-1")
    token = cost_tracker_var.set(tracker)
    yield tracker
    cost_tracker_var.reset(token)


def _anchored(messages: list[Any]) -> bool:
    return any(SYNTHESIS_ANCHOR in str(getattr(message, "content", "")) for message in messages)


class TestTheTokenBudgetIsTheStop:
    async def test_a_model_that_repeats_forever_is_stopped_by_what_it_spends(self, tracker, emitted):
        def reply(messages: list[Any]) -> AIMessage:
            if _anchored(messages):
                return AIMessage(content="Die Antwort aus dem, was da ist [1].")
            return batch(call("knowledge_search", f"r{len(messages)}", query="Fluchtweglänge GK4"))

        model = ScriptedChatModel(script=[reply], on_call=lambda _m: _spend(tracker, 400))

        run = await DeepRounds(model, _TOOLS, max_input_tokens=1000).turn()

        assert RAN == ["knowledge_search:Fluchtweglänge GK4"], "the repeated fetch ran once"
        assert run.messages[-1].content == "Die Antwort aus dem, was da ist [1]."
        assert run.values["research_truncated"] is True
        assert run.values["rounds"] == 3
        (record,) = [s for s in emitted.steps if s.id == "status:budget:input"]
        assert (record.detail["limit"], record.detail["spent"], record.detail["rounds"]) == (1000, 1200, 3)
        assert record.channel == turn_status.CHANNEL_TECHNICAL

    async def test_synthesis_keeps_the_tools_bound_and_forbids_calling_them(self, tracker):
        _spend(tracker, 1500)
        model = ScriptedChatModel(script=[_ANSWER])

        run = await DeepRounds(model, _TOOLS, max_input_tokens=1000).turn()

        (request,) = model.calls
        assert request["tool_choice"] == NO_TOOL_CALLS
        assert request["bound_tools"] == ["knowledge_search", "read_passage"], "the tool payload's cache shard holds"
        assert _anchored(request["messages"])
        assert not any(SYNTHESIS_ANCHOR in str(m.content) for m in run.messages), "the anchor is request-only"
        assert RAN == []
        assert run.values["research_truncated"] is True

    async def test_a_model_that_ignores_tool_choice_answers_tool_free(self, tracker):
        _spend(tracker, 1500)
        model = ScriptedChatModel(script=[batch(call("knowledge_search", "k", query="OIB 2")), _ANSWER])

        run = await DeepRounds(model, _TOOLS, max_input_tokens=1000).turn()

        assert [c.get("bound_tools") for c in model.calls] == [["knowledge_search", "read_passage"], None]
        assert RAN == []
        assert run.messages[-1].content == "Die Antwort [1]."
        assert run.asked() == [], "the ignored call never reached the transcript"

    @pytest.mark.parametrize("limit", [0, 100_000])
    async def test_the_stop_fires_only_at_a_set_limit(self, tracker, limit):
        _spend(tracker, 1500)
        unlimited = ScriptedChatModel(script=[batch(call("knowledge_search", "k", query="OIB 2")), _ANSWER])
        limited = ScriptedChatModel(script=[_ANSWER])

        free = await DeepRounds(unlimited, _TOOLS, max_input_tokens=limit + 2000 * bool(limit)).turn(thread="a")
        stopped = await DeepRounds(limited, _TOOLS, max_input_tokens=1000).turn(thread="b")

        assert RAN == ["knowledge_search:OIB 2"]
        assert free.values["research_truncated"] is None
        assert stopped.values["research_truncated"] is True

    async def test_the_next_turn_starts_with_a_fresh_cutoff(self, tracker):
        _spend(tracker, 1500)
        model = ScriptedChatModel(script=[_ANSWER, batch(call("knowledge_search", "k", query="OIB 2")), _ANSWER])
        rounds = DeepRounds(model, _TOOLS, max_input_tokens=1000)

        first = await rounds.turn()
        cost_tracker_var.set(CostTracker(organization_id="org-1"))
        run = await rounds.turn("Und weiter?")

        assert first.values["research_truncated"] is True
        assert RAN == ["knowledge_search:OIB 2"]
        assert run.values["research_truncated"] is None


class TestTheRoundWidthCap:
    async def test_a_round_wider_than_the_cap_runs_only_the_first_calls(self):
        model = ScriptedChatModel(
            script=[batch(*(call("read_passage", f"p{i}", document=f"Dok {i}") for i in range(4))), _ANSWER]
        )

        run = await DeepRounds(model, _TOOLS, max_calls_per_round=2).turn()

        assert set(RAN) == {"read_passage:Dok 0", "read_passage:Dok 1"}
        assert sorted(run.answered()) == sorted(run.asked()) == ["p0", "p1", "p2", "p3"]
        assert run.answer_for("p3") == WIDTH_CAP_MESSAGE

    async def test_a_capped_round_leaves_its_own_technical_record(self, emitted):
        model = ScriptedChatModel(
            script=[batch(*(call("read_passage", f"p{i}", document=f"Dok {i}") for i in range(5))), _ANSWER]
        )

        await DeepRounds(model, _TOOLS, max_calls_per_round=2).turn()

        (record,) = [step for step in emitted.steps if step.id.startswith("status:width")]
        assert record.id == "status:width:0"
        assert (record.detail["round"], record.detail["kept"], record.detail["withheld"]) == (0, 2, 3)

    async def test_the_cap_counts_what_would_run_not_what_was_asked(self):
        model = ScriptedChatModel(
            script=[
                batch(call("read_passage", "a", document="Dok A")),
                batch(
                    call("read_passage", "a2", document="Dok A"),
                    call("read_passage", "b", document="Dok B"),
                    call("read_passage", "c", document="Dok C"),
                ),
                _ANSWER,
            ]
        )

        run = await DeepRounds(model, _TOOLS, max_calls_per_round=2).turn()

        assert len(RAN) == 3
        assert WIDTH_CAP_MESSAGE not in [str(m.content) for m in run.messages]

    async def test_the_deferred_call_runs_when_it_is_issued_again(self):
        model = ScriptedChatModel(
            script=[
                batch(call("read_passage", "a", document="Dok A"), call("read_passage", "b", document="Dok B")),
                batch(call("read_passage", "b2", document="Dok B")),
                _ANSWER,
            ]
        )

        await DeepRounds(model, _TOOLS, max_calls_per_round=1).turn()

        assert RAN == ["read_passage:Dok A", "read_passage:Dok B"]


class TestAParallelRoundCostsOne:
    async def test_the_family_overview_is_two_rounds(self):
        model = ScriptedChatModel(
            script=[
                batch(call("knowledge_search", "k", query="OIB 2")),
                batch(*(call("read_passage", f"p{i}", document=f"OIB-Richtlinie 2 Teil {i}") for i in range(1, 6))),
                _ANSWER,
            ]
        )

        run = await DeepRounds(model, _TOOLS).turn()

        assert len(RAN) == 6
        assert run.values["rounds"] == 2
        assert [call_kwargs.get("parallel_tool_calls") for call_kwargs in model.calls] == [True, True, True]
