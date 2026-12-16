from __future__ import annotations

from agent_testing.deep_outer import Person
from agent_testing.deep_outer import Typed
from agent_testing.deep_outer import call
from agent_testing.deep_outer import outer_agent
from agent_testing.deep_outer import run_turn
from agent_testing.deep_outer import scripted
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage

from agent.auth.request_identity import user_context
from agent.common.turn_budget import without_turn_budget
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import NOT_ANSWERED
from agent.core.ask_user import deep_ask_user_tool

QUESTION = "Wie hoch ist das Gebäude?"
ASK = {"question": "Welches Modell meinst du?", "options": ["Castle.ifc", "Institute.ifc"]}
ANSWER = AIMessage(content="Das Schloss ist 21 m hoch.")


def _asking(call_id: str = "a1", **args) -> AIMessage:
    return AIMessage(content="", tool_calls=[call(ASK_USER, call_id, **(args or ASK))])


def _reply(values: dict, call_id: str = "a1") -> str:
    reply = next(m.content for m in values["messages"] if isinstance(m, ToolMessage) and m.tool_call_id == call_id)
    return without_turn_budget(reply)


class TestTheQuestionReachesThePerson:
    async def test_the_pick_comes_back_to_the_model_in_the_same_turn(self):
        person = Person("Castle.ifc")
        model = scripted(_asking(), ANSWER)

        values = await run_turn(outer_agent(model, [deep_ask_user_tool]), QUESTION, person=person)

        prompt = person.prompts[0]
        assert prompt.input == "choice"
        assert prompt.text == ASK["question"]
        assert [option.label for option in prompt.options] == ASK["options"]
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

        assert [option.label for option in person.prompts[0].options] == ["A.ifc", "B.ifc"]


class TestAnUnansweredQuestionStaysOpen:
    async def test_the_turn_ends_on_the_question_and_nothing_is_assumed(self):
        person = Person()
        values = await run_turn(outer_agent(scripted(_asking(), ANSWER), [deep_ask_user_tool]), QUESTION, person=person)

        assert [prompt.text for prompt in person.prompts] == [ASK["question"]]
        assert not any(isinstance(m, ToolMessage) for m in values["messages"])
        assert values["messages"][-1].tool_calls[0]["name"] == ASK_USER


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
        assert "`call_operation` `issue-comment-change` `act: add`" in _reply(values)


class TestANewMessageIsNotAnAnswer:
    async def test_the_model_hears_the_question_went_unanswered_and_reads_the_new_message(self):
        model = scripted(_asking(), AIMessage(content="Zur Dachneigung: 30°."))
        person = Person(Typed("Welche Dachneigung hat das Haus?"))

        values = await run_turn(outer_agent(model, [deep_ask_user_tool]), QUESTION, person=person)

        assert _reply(values) == NOT_ANSWERED
        assert values["messages"][-2].content == "Welche Dachneigung hat das Haus?"
        assert isinstance(values["messages"][-2], HumanMessage)
        assert (
            isinstance(values["messages"][-3], ToolMessage)
            and without_turn_budget(values["messages"][-3].content) == NOT_ANSWERED
        )
        assert model.requests[-1][-1].content == "Welche Dachneigung hat das Haus?"
