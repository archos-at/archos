from __future__ import annotations

import pytest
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
from agent.core.ask_user import MAX_ASKS_PER_TURN
from agent.core.ask_user import deep_ask_user_tool

ASK = {
    "questions": [
        {
            "question": "Welche Farbe trägt das Büro?",
            "header": "Farbe",
            "multi_select": True,
            "options": [
                {
                    "label": "Marine vom Briefkopf",
                    "recommended": True,
                    "description": "Ruhig, für Titel",
                    "colors": ["#1d2b3a"],
                },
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
    assert [option.recommended for option in prompt.questions[0].options] == [True, False]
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


async def test_the_answers_may_open_more_rounds_up_to_the_limit():
    person = Person(*[REPLY] * (MAX_ASKS_PER_TURN + 1))
    asks = [_asking(f"i{round_}") for round_ in range(MAX_ASKS_PER_TURN + 1)]
    values = await _turn(*asks, ANSWER, person=person)

    assert len(person.prompts) == MAX_ASKS_PER_TURN
    assert ALREADY_ASKED in _replies(values)[-1]


async def test_refused_calls_use_up_no_round():
    person = Person(REPLY)
    unusable = [_asking(f"x{round_}", questions=[{"question": ""}]) for round_ in range(MAX_ASKS_PER_TURN)]
    values = await _turn(*unusable, _asking(), ANSWER, person=person)

    assert len(person.prompts) == 1
    assert ALREADY_ASKED not in "".join(_replies(values))


@pytest.mark.parametrize("first", [ASK["questions"], [{"question": ""}]])
async def test_of_two_calls_in_one_step_the_first_usable_one_is_put(first):
    person = Person(REPLY)
    both = [call(ASK_USER, "a", questions=first), call(ASK_USER, "b", **ASK)]
    await _turn(AIMessage(content="", tool_calls=both), ANSWER, person=person)

    assert len(person.prompts) == 1


async def test_a_question_only_their_own_words_answer_has_no_options():
    person = Person("Die Pläne sind fertig.")
    values = await _turn(_asking(questions=[{"question": "Was soll in der Mail stehen?"}]), ANSWER, person=person)

    assert person.prompts[0].questions[0].options == []
    assert "Die Pläne sind fertig." in _replies(values)[0]


async def test_a_turn_nobody_watches_asks_nothing():
    person = Person(REPLY)
    with user_context({"type": "internal", "headless": True}):
        await _turn(_asking(), ANSWER, person=person)
    assert person.prompts == []
