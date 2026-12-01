from __future__ import annotations

from agent_testing.deep_outer import Person
from agent_testing.deep_outer import call
from agent_testing.deep_outer import config
from agent_testing.deep_outer import outer_agent
from agent_testing.deep_outer import run_turn
from agent_testing.deep_outer import scripted
from agent_testing.deep_outer import turn_context
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langgraph.types import Command

from agent.auth.request_identity import user_context
from agent.core.answer_pipeline import this_turn
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import NOT_ANSWERED
from agent.core.ask_user import deep_ask_user_tool
from agent.core.deep.interrupts import superseded_reply
from nat.plugin_api import HumanPromptRadio

QUESTION = "Wie hoch ist das Gebäude?"
ASK = {"question": "Welches Modell meinst du?", "options": ["Castle.ifc", "Institute.ifc"]}
ANSWER = AIMessage(content="Das Schloss ist 21 m hoch.")


def _asking(call_id: str = "a1", **args) -> AIMessage:
    return AIMessage(content="", tool_calls=[call(ASK_USER, call_id, **(args or ASK))])


def _reply(values: dict, call_id: str = "a1") -> str:
    return next(m.content for m in values["messages"] if isinstance(m, ToolMessage) and m.tool_call_id == call_id)


class TestTheQuestionReachesThePerson:
    async def test_the_pick_comes_back_to_the_model_in_the_same_turn(self):
        person = Person("Castle.ifc")
        model = scripted(_asking(), ANSWER)

        values = await run_turn(outer_agent(model, [deep_ask_user_tool]), QUESTION, person=person)

        prompt = person.prompts[0]
        assert isinstance(prompt, HumanPromptRadio)
        assert prompt.text == ASK["question"]
        assert [option.value for option in prompt.options] == ASK["options"]
        assert "Castle.ifc" in _reply(values)
        assert values["messages"][-1].content == ANSWER.content

    async def test_free_text_and_decline(self):
        values = await run_turn(
            outer_agent(scripted(_asking(), ANSWER), [deep_ask_user_tool]), QUESTION, person=Person("aus dem Archiv")
        )
        assert "aus dem Archiv" in _reply(values)

        values = await run_turn(
            outer_agent(scripted(_asking(), ANSWER), [deep_ask_user_tool]),
            QUESTION,
            person=Person("egal"),
            thread_id="t2",
        )
        assert "declined" in _reply(values) and "assumption" in _reply(values)

    async def test_options_may_arrive_as_a_json_string(self):
        person = Person("A.ifc")
        model = scripted(_asking(question="Welches Modell?", options='["A.ifc", "B.ifc"]'), ANSWER)

        await run_turn(outer_agent(model, [deep_ask_user_tool]), QUESTION, person=person)

        assert [option.value for option in person.prompts[0].options] == ["A.ifc", "B.ifc"]


class TestAnUndeliveredQuestionDegradesToAnAssumption:
    async def test_timeout(self):
        values = await run_turn(
            outer_agent(scripted(_asking(), ANSWER), [deep_ask_user_tool]), QUESTION, person=Person(TimeoutError())
        )
        assert "did not answer" in _reply(values) and "assumption" in _reply(values)

    async def test_no_channel(self):
        values = await run_turn(
            outer_agent(scripted(_asking(), ANSWER), [deep_ask_user_tool]),
            QUESTION,
            person=Person(NotImplementedError()),
        )
        assert "No channel" in _reply(values)

    async def test_unexpected_failure(self):
        values = await run_turn(
            outer_agent(scripted(_asking(), ANSWER), [deep_ask_user_tool]),
            QUESTION,
            person=Person(RuntimeError("gone")),
        )
        assert "could not be delivered" in _reply(values)


class TestRefusalsAskNobody:
    async def test_bad_arguments(self):
        for args, expected in (
            ({"question": "Welches?", "options": ["A.ifc"]}, "at least 2 options"),
            ({"question": "Welches?", "options": [f"{i}.ifc" for i in range(7)]}, "at most 6 options"),
            ({"question": "   ", "options": ["A", "B"]}, "empty"),
        ):
            person = Person()
            values = await run_turn(
                outer_agent(scripted(_asking(**args), ANSWER), [deep_ask_user_tool]),
                QUESTION,
                person=person,
                thread_id=expected,
            )
            assert person.prompts == []
            assert expected in _reply(values)

    async def test_only_one_question_per_turn_across_rounds(self):
        person = Person("Castle.ifc")
        model = scripted(_asking("a1"), _asking("a2", question="Und welches Geschoss?", options=["EG", "OG"]), ANSWER)

        values = await run_turn(outer_agent(model, [deep_ask_user_tool]), QUESTION, person=person)

        assert len(person.prompts) == 1
        assert "already asked the user once this turn" in _reply(values, "a2")

    async def test_only_one_of_two_parallel_questions_is_asked(self):
        person = Person("Castle.ifc")
        second = call(ASK_USER, "a2", question="Und welches Geschoss?", options=["EG", "OG"])
        model = scripted(AIMessage(content="", tool_calls=[call(ASK_USER, "a1", **ASK), second]), ANSWER)

        values = await run_turn(outer_agent(model, [deep_ask_user_tool]), QUESTION, person=person)

        assert len(person.prompts) == 1
        assert "Castle.ifc" in _reply(values, "a1")
        assert "already asked" in _reply(values, "a2")

    async def test_a_new_turn_may_ask_again(self):
        person = Person("Castle.ifc", "Institute.ifc")
        agent = outer_agent(scripted(_asking("a1"), ANSWER, _asking("a2"), ANSWER), [deep_ask_user_tool])

        await run_turn(agent, QUESTION, person=person)
        values = await run_turn(agent, "Und das andere?", person=person)

        assert len(person.prompts) == 2
        assert "Institute.ifc" in _reply(values, "a2")

    async def test_a_headless_turn_is_never_asked(self):
        person = Person()
        with user_context({"type": "internal", "headless": True}):
            values = await run_turn(
                outer_agent(scripted(_asking(), ANSWER), [deep_ask_user_tool]), QUESTION, person=person
            )

        assert person.prompts == []
        assert "canvas__reply" in _reply(values)


class TestANewMessageIsNotAnAnswer:
    async def test_the_model_hears_the_question_went_unanswered_and_reads_the_new_message(self):
        model = scripted(_asking(), AIMessage(content="Zur Dachneigung: 30°."))
        agent = outer_agent(model, [deep_ask_user_tool])
        cfg = config("sup")
        async for _ in agent.astream(
            {"messages": [HumanMessage(content=QUESTION)]}, config=cfg, context=turn_context("sup")
        ):
            pass
        pending = (await agent.aget_state(cfg)).interrupts
        assert len(pending) == 1 and pending[0].value["question"] == ASK["question"]

        resume = {pending[0].id: superseded_reply(pending[0].value, "Welche Dachneigung hat das Haus?")}
        async for _ in agent.astream(Command(resume=resume), config=cfg, context=turn_context("sup")):
            pass
        values = (await agent.aget_state(cfg)).values

        assert _reply(values) == NOT_ANSWERED
        assert this_turn(values["messages"]) == [values["messages"][-1]], "the new message is the new turn"
        assert values["messages"][-2].content == "Welche Dachneigung hat das Haus?"
        assert model.requests[-1][-1].content == "Welche Dachneigung hat das Haus?"
