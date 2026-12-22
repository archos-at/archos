from __future__ import annotations

from agent_testing.deep_outer import Person
from agent_testing.deep_outer import call
from agent_testing.deep_outer import outer_agent
from agent_testing.deep_outer import run_turn
from agent_testing.deep_outer import scripted
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage

from agent.auth.request_identity import user_context
from agent.core.ask_user import ALREADY_ASKED
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import deep_ask_user_tool

ASK = {
    "questions": [
        {
            "question": "Welche Farbe trägt das Büro?",
            "header": "Farbe",
            "multi_select": True,
            "options": [
                {"label": "Marine vom Briefkopf", "description": "Ruhig, für Titel", "colors": ["#1d2b3a"]},
                {"label": "Grün der Bautafel", "colors": ["#1f6b52"], "face": "Source Serif 4"},
            ],
        },
        {"question": "Haben Sie eine Word-Datei, die so aussieht?", "takes_file": True},
    ],
}
ANSWER = AIMessage(content="Entwurf steht.")
REPLY = "Welche Farbe trägt das Büro?\nGrün der Bautafel\n\nHaben Sie eine Word-Datei, die so aussieht?\nBrief.docx"


def _asking(call_id: str = "i1", **changes) -> AIMessage:
    return AIMessage(content="", tool_calls=[call(ASK_USER, call_id, **{**ASK, **changes})])


def _replies(values: dict) -> list[str]:
    return [str(message.content) for message in values["messages"] if isinstance(message, ToolMessage)]


async def _turn(*said: AIMessage, person: Person) -> dict:
    return await run_turn(outer_agent(scripted(*said), [deep_ask_user_tool]), "Entwirf unser Aussehen", person=person)


async def test_the_person_sees_every_question_and_the_turn_goes_on_with_the_answers():
    person = Person(REPLY)
    values = await _turn(_asking(), ANSWER, person=person)

    prompt = person.prompts[0]
    assert [asked.question for asked in prompt.questions] == [q["question"] for q in ASK["questions"]]
    assert prompt.questions[0].multi_select
    assert prompt.questions[0].options[1].colors == ["#1f6b52"]
    assert prompt.questions[0].options[1].face == "Source Serif 4"
    assert prompt.questions[1].takes_file
    assert "Grün der Bautafel" in _replies(values)[0]
    assert values["messages"][-1].content == ANSWER.content


async def test_a_question_nobody_could_answer_is_sent_back_and_may_be_corrected():
    person = Person(REPLY)
    bare = [{"question": "Welche Farbe?", "options": [{"label": "Rot"}]}]
    values = await _turn(_asking("i1", questions=bare), _asking("i2"), ANSWER, person=person)

    assert len(person.prompts) == 1
    assert _replies(values)[0].startswith("Error:")


async def test_the_answers_may_open_one_more_round_and_no_third():
    person = Person(REPLY, "Ruhig", "Laut")
    values = await _turn(_asking("i1"), _asking("i2"), _asking("i3"), ANSWER, person=person)

    assert len(person.prompts) == 2
    assert ALREADY_ASKED in _replies(values)[2]


async def test_a_turn_nobody_watches_asks_nothing():
    person = Person(REPLY)
    with user_context({"type": "internal", "headless": True}):
        await _turn(_asking(), ANSWER, person=person)
    assert person.prompts == []
