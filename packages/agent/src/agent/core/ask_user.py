from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any
from typing import Literal
from typing import TypedDict

from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import StructuredTool
from langgraph.prebuilt.tool_node import ToolRuntime
from langgraph.types import interrupt
from pydantic import BaseModel
from pydantic import Field
from pydantic import ValidationError
from pydantic import model_validator

from agent.auth.request_identity import headless_turn_requested
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.wire_interaction import Question
from agent.core.answer_pipeline import this_turn
from agent.core.ask_options import normalize_options
from agent.core.deep.resume import ASK_USER
from agent.core.deep.resume import NOT_ANSWERED as CLOSED_UNANSWERED

logger = logging.getLogger(__name__)

MAX_QUESTIONS = 4

MAX_ASKS_PER_TURN = 4

_FALL_BACK_TO_ASSUMPTION = (
    "No question was put to the user. Answer now with the most reasonable assumption and say plainly "
    "which assumption you made, so the user can correct it in their next message."
)
"""What the agent is told whenever the prompt could not be delivered.

Never an error the model has to interpret: the useful next move is always the
same, and a model told only "failed" tends to ask the question in prose anyway
and end the turn — the exact behaviour this tool exists to replace.
"""

DECLINE_REPLIES = frozenset(
    {
        "skip",
        "egal",
        "weiss nicht",
        "weiß nicht",
        "keine ahnung",
        "keine angabe",
        "don't know",
        "dont know",
        "no idea",
        "",
    }
)
"""Replies that mean "decide for me" rather than naming a choice.

Kept literal and short: `skip` is the control word the rest of the product
already teaches (``clarify.SKIP_COMMANDS``), and the German entries are
here because this is a German-first product and "egal" is what people type.
"""

_TOOL_DESCRIPTION = """\
Ask the person one to four questions as a card, wait, and continue this same turn with their answers. They \
answer with one press or in their own words, can upload a file, or leave a question to you. It is how you ask \
anything: a question written into your reply ends the turn and leaves them to type. Use it readily, as a \
colleague does before starting work:

- The work is theirs to shape: a presentation, a letter, a concept, a room programme, a schedule, a tender, a \
checklist, a look. Ask what only they know, such as who it is for, what it has to achieve, what is fixed, how long.
- Something only they have is missing: a file, a name, a number, a date, what the mail should say.
- The request fits two things: two models, two versions, two buildings, two readings that lead to different work.
- Long work reaches a fork, both ways are reasonable and the wrong one would be done again.
- What you found needs their decision before you can go on.

First read what the project, the files and this conversation already say, so that you ask nothing they told you \
and your options come from their own material. Ask only what changes what you do next, together in one call, the \
most important first. A later call is for what the answers opened.

Do not ask where there is one right answer, where the request already says everything, for leave to do what they \
asked, or once they told you to decide. A small choice that is easy to change you make yourself and name it \
("Ich gehe von Bauklasse 4 aus").

Each of `questions`: `question`, one short sentence in the person's language, without what you found so far, \
which belongs in your text before the call; `header`, a word or two naming its subject; `options`, two to six \
different things you would really do, each a `label` of a few words ("Ifc2x3_SampleCastle.ifc", not "Das \
Schloss-Modell, das letzte Woche hochgeladen wurde") and a `description` of what it leads to where the label does \
not say it. The option you would choose comes first with `recommended`, and its `description` says why. No options \
at all when only their own words can answer ("Was soll in der Mail stehen?"). `multi_select` when several may \
hold. `takes_file` when a file answers it best: they upload it right there. `colors`, hex values, on every option \
that stands for a colour; an option that stands for a whole look gives paper, ink and accent in that order and \
its typeface in `face`, and is drawn as a page. Never offer "other" or "you decide": both are always there. In a \
turn an event woke nobody is watching and the call is refused: answer with a stated assumption instead."""


def _is_decline(reply: str) -> bool:
    return reply.strip().strip(".!").lower() in DECLINE_REPLIES


def _question_from(asked: Any) -> Any:
    if not isinstance(asked, Mapping):
        return asked
    options = asked.get("options")
    listed = options if isinstance(options, list) else normalize_options(options)
    return {**asked, "options": [{"label": option} if isinstance(option, str) else option for option in listed]}


def questions_from(arguments: Any) -> Any:
    if not isinstance(arguments, Mapping):
        return arguments
    asked = arguments.get("questions")
    if isinstance(asked, str):
        try:
            asked = json.loads(asked)
        except json.JSONDecodeError:
            return arguments
    if asked is None and "question" in arguments:
        asked = [{"question": arguments["question"], "options": arguments.get("options")}]
    return {"questions": [_question_from(entry) for entry in asked] if isinstance(asked, list) else asked}


class AskUserInput(BaseModel):
    questions: list[Question] = Field(min_length=1, max_length=MAX_QUESTIONS)

    @model_validator(mode="before")
    @classmethod
    def _any_shape(cls, arguments: Any) -> Any:
        return questions_from(arguments)


def _reject_arguments(questions: Sequence[Question]) -> str | None:
    for asked in questions:
        if not asked.question.strip():
            return f"Error: a `question` was empty. {_FALL_BACK_TO_ASSUMPTION}"
        if len(asked.options) == 1 and not asked.takes_file:
            return (
                f'Error: "{asked.question}" has a single option, which is no choice. Name what else you would do, '
                "or give no options and let the person answer in their own words."
            )
    return None


_HEADLESS = (
    "Nobody is watching this turn live: it was started by an event, not typed, so a question here would "
    "never be answered. Do not wait. If you need something from the person, ask it where you were "
    "addressed (in the Anmerkung's thread with `call_operation` `issue-comment-change` `act: add`, or in your "
    "answer), and meanwhile answer with the most reasonable assumption, saying which assumption you made."
)

ONE_CARD_AT_A_TIME = (
    "Not asked: the person sees one card at a time, and your first `ask_user` of this step is on it. Once they "
    "answered, ask what is still open, all of it in one call."
)

ALREADY_ASKED = "You asked the person often enough this turn."


def _headless() -> bool:
    try:
        return headless_turn_requested()
    except Exception:  # noqa: BLE001 - outside the API tier there is no caller to read
        return False


ANSWERED = "The user answered:"

DECLINED = "The user declined to choose."


def _reply_for(answer: str, question_count: int) -> str:
    if _is_decline(answer):
        logger.info("ask_user: user declined to choose")
        return f"{DECLINED} Answer now with the most reasonable assumption and say which assumption you made."
    logger.info("ask_user: user answered %d question(s)", question_count)
    return (
        f'{ANSWERED} "{answer}". Continue your answer using this. Where they left a question to you '
        '("You decide"), decide, '
        "say what you decided, and never ask for it again: a file they did not give does not exist, so work "
        "without it. A file they named is attached to this conversation."
    )


NOT_ANSWERED = (
    "The person did not answer the question; they wrote the new message that follows instead. Decide from "
    "that message whether the question still matters, and answer with a stated assumption if it does."
)


class AskRequest(TypedDict):
    kind: Literal["ask_user"]
    question: str
    questions: list[dict[str, Any]]


def _answered_by_the_person(message: Any, call_id: str | None) -> bool:
    return (
        isinstance(message, ToolMessage)
        and message.name == ASK_USER
        and message.tool_call_id != call_id
        and str(message.content).startswith((ANSWERED, DECLINED, NOT_ANSWERED))
    )


def _rounds_used_up(turn: Sequence[Any], call_id: str | None) -> bool:
    return sum(_answered_by_the_person(message, call_id) for message in turn) >= MAX_ASKS_PER_TURN


def _reaches_the_person(call: Mapping[str, Any]) -> bool:
    try:
        return _reject_arguments(AskUserInput.model_validate(call.get("args")).questions) is None
    except ValidationError:
        return False


def _beside_another_ask(turn: Sequence[Any], call_id: str | None) -> bool:
    current = next((message for message in reversed(turn) if isinstance(message, AIMessage)), None)
    calls = current.tool_calls if current else []
    first = next((call for call in calls if call.get("name") == ASK_USER and _reaches_the_person(call)), None)
    return first is not None and first.get("id") != call_id


def ask_refusal(questions: Sequence[Question], messages: Sequence[Any], call_id: str | None) -> str | None:
    rejection = _reject_arguments(questions)
    if rejection is not None:
        return rejection
    if _headless():
        return _HEADLESS
    turn = this_turn(messages)
    if _beside_another_ask(turn, call_id):
        return ONE_CARD_AT_A_TIME
    if _rounds_used_up(turn, call_id):
        return f"{ALREADY_ASKED} {_FALL_BACK_TO_ASSUMPTION}"
    return None


def _answered(reply: Any, question_count: int) -> str:
    said = str(reply or "").strip()
    return NOT_ANSWERED if said == CLOSED_UNANSWERED else _reply_for(said, question_count)


async def _deep_ask_user(questions: list[Question], runtime: ToolRuntime) -> str:
    asked = [Question.model_validate(question) for question in questions]
    messages = list(runtime.state.get("messages", [])) if isinstance(runtime.state, dict) else []
    refusal = ask_refusal(asked, messages, runtime.tool_call_id)
    if refusal is not None:
        return refusal
    request = AskRequest(
        kind=ASK_USER,
        question="\n\n".join(question.question.strip() for question in asked),
        questions=[question.model_dump(mode="json") for question in asked],
    )
    return _answered(interrupt(request), len(asked))


declare(
    ToolDeclaration(
        name=ASK_USER,
        nat_type=None,
        chat=True,
        evidence=NotASource("asks the reader a question"),
        corpus=None,
        status=None,
        step=None,
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.NOT_CALLABLE,
        restricted=Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "asks the reader; reads nothing"),
    )
)

deep_ask_user_tool = StructuredTool.from_function(
    coroutine=_deep_ask_user, name=ASK_USER, description=_TOOL_DESCRIPTION, args_schema=AskUserInput
)
