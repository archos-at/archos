from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain.agents.middleware import AgentMiddleware
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common import LLMProvider
from agent.common import turn_status
from agent.common.grounding_block import TRACE_LANES_MARKER
from agent.common.grounding_block import strip_trace_lanes
from agent.common.model_vision import current_chat_model
from agent.common.retrieval_rounds import REPEAT_FETCH_PREFIX
from agent.knowledge.restricted_use import COLLECTIONS_READ_KEY
from agent.knowledge.restricted_use import _call_reads

SEEN: list[str | None] = []

_RESULT = (
    "Found 1 relevant document(s):\n\n--- Result 1 ---\n"
    "Source: OIB-Richtlinie 2, Ausgabe Mai 2023\nCitation: oib-rl_2_ausgabe_mai_2023.pdf, p.3\n\n"
    "Diese Richtlinie gilt für …\n\n## Trace-Lanes\n"
    '{"lanes": [{"key": "building_law_oib", "sources": [{"name": "oib-rl_2_ausgabe_mai_2023.pdf"}]}]}\n'
)


@tool(description="Look at a page.")
def look(page: int) -> str:
    SEEN.append(current_chat_model())
    return f"Seite {page}"


@tool(description="Search the OIB knowledge corpus.")
def knowledge_search(query: str) -> str:
    turn_status.record_lane_hit("oib-rl_2_ausgabe_mai_2023.pdf", title="OIB-Richtlinie 2, Ausgabe Mai 2023")
    reads = _call_reads.get()
    if reads is not None:
        reads.add("proj_p1_r0123456789ab")
    return _RESULT


@pytest.fixture(autouse=True)
def _clean_slate():
    SEEN.clear()
    turn_status._retrieval_round.set(None)
    yield
    turn_status._retrieval_round.set(None)


class TestTheTurnModel:
    async def test_the_turn_model_answers_and_the_tool_reads_its_name(self):
        boot = ScriptedChatModel(model_name="boot/model")
        turn = ScriptedChatModel(
            model_name="deepseek/deepseek-v4-pro",
            script=[batch(call("look", "l1", page=2)), AIMessage(content="Die Antwort [1].")],
        )
        provider = MagicMock(spec=LLMProvider)
        provider.get = MagicMock(return_value=turn)

        await DeepRounds(boot, [look], provider=provider).turn("Was ist auf Seite 2?")

        assert boot.calls == [], "the boot model answered instead of the turn's model"
        assert len(turn.calls) == 2
        assert SEEN == ["deepseek/deepseek-v4-pro"]
        assert current_chat_model() is None


class _StripLanes(AgentMiddleware):
    async def awrap_tool_call(self, request, handler):
        result = await handler(request)
        return result.model_copy(update={"content": strip_trace_lanes(str(result.content))})


class TestWhatTheRepeatCarries:
    async def test_a_repeat_carries_what_the_inner_stack_returned_not_the_raw_tool_text(self):
        model = ScriptedChatModel(
            script=[
                batch(call("knowledge_search", "c1", query="OIB 2")),
                batch(call("knowledge_search", "c2", query="OIB 2")),
                AIMessage(content="Die OIB 2 [1]."),
            ]
        )
        run = await DeepRounds(model, [knowledge_search], inner=[_StripLanes()]).turn("was weißt du über die OIB 2")

        assert TRACE_LANES_MARKER not in run.answer_for("c1")
        repeat = run.answer_for("c2")
        assert repeat.startswith(REPEAT_FETCH_PREFIX)
        assert "Citation: oib-rl_2_ausgabe_mai_2023.pdf, p.3" in repeat
        assert TRACE_LANES_MARKER not in repeat

    async def test_what_a_call_read_reaches_the_turn(self):
        model = ScriptedChatModel(
            script=[batch(call("knowledge_search", "c1", query="OIB 2")), AIMessage(content="Die OIB 2 [1].")]
        )
        capture = turn_status.begin_lane_capture()
        try:
            run = await DeepRounds(model, [knowledge_search]).turn()
            hits = turn_status.get_lane_captures()
        finally:
            turn_status.end_lane_capture(capture)

        assert [hit["name"] for hit in hits] == ["oib-rl_2_ausgabe_mai_2023.pdf"]
        (message,) = [m for m in run.messages if getattr(m, "tool_call_id", None) == "c1"]
        assert message.response_metadata[COLLECTIONS_READ_KEY] == ["proj_p1_r0123456789ab"]
