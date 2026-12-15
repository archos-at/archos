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
from agent.common.grounding_block import strip_trace_lanes
from agent.common.model_vision import current_chat_model
from agent.knowledge.restricted_use import COLLECTIONS_READ_KEY
from agent.knowledge.restricted_use import _call_reads

SEEN: list[str | None] = []

SKILLS_SEEN: list[object] = []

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


@tool(description="Run code.")
def execute(code: str) -> str:
    from agent.skills import current_skills

    SKILLS_SEEN.append(current_skills())
    return "status: ok"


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
    SKILLS_SEEN.clear()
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


class TestWhatACallReads:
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


class TestTheTurnsSkills:
    async def test_a_tool_sees_the_turns_skill_runtime_and_nothing_after(self):
        from agent.core.deep.head import SKILLS_KEY
        from agent.skills import SkillRuntime
        from agent.skills import current_skills
        from agent.skills.models import Skill

        runtime = SkillRuntime((Skill(name="calc", description="Rechnen.", body="b"),))
        model = ScriptedChatModel(script=[batch(call("execute", "e1", code="1")), AIMessage(content="Fertig.")])

        await DeepRounds(model, [execute]).turn("Rechne.", extras={SKILLS_KEY: runtime})

        assert SKILLS_SEEN == [runtime]
        assert current_skills() is None


KEYS_SEEN: list[str | None] = []


@tool(description="Add a member.")
def add_member(member: str) -> str:
    from agent.common.tool_call_scope import next_call_key

    KEYS_SEEN.append(next_call_key())
    return "added"


class TestTheToolCall:
    async def test_a_tool_reads_its_own_call_id_and_nothing_after(self):
        from agent.common.tool_call_scope import next_call_key

        KEYS_SEEN.clear()
        model = ScriptedChatModel(
            script=[
                batch(call("add_member", "a1", member="Anna"), call("add_member", "a2", member="Ben")),
                AIMessage(content="Fertig."),
            ]
        )

        await DeepRounds(model, [add_member]).turn("Füge Anna und Ben hinzu.")

        assert sorted(KEYS_SEEN) == ["a1:1", "a2:1"]
        assert next_call_key() is None
