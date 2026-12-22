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

MIN_OPTIONS = 2
"""Fewer than two labels is not a choice; that question belongs in the prose."""

MAX_QUESTIONS = 4

MAX_ASKS_PER_TURN = 2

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
Ask the person up to 4 multiple-choice questions in the middle of your answer, wait for their answers, and \
continue this same turn with what they chose. They see one card per question with the options as buttons, \
can always write their own answer or leave a question to you, and send all answers together.

Two occasions. A choice only the person can make and no assumption is safe: the two IFC models in the \
project, two document versions that both match, readings of an ambiguous question that need different \
lookups. Or a piece of work that is theirs to shape, such as a look, a brief or a concept: then interview \
them before you start, two to four questions, each option something concrete you would really do, taken \
from what you read in their files.

Options that would change only the wording of the answer are no reason to interrupt: answer under the \
likelier one and name the assumption where you use it ("Ich gehe von Bauklasse 4 aus; für eine andere \
Klasse gilt …"), because the person can correct a named assumption in one message. Nor is it for what a \
search or another tool can establish, or the project context already states: look that up. An open \
question ("welcher Zeitraum?") goes in your answer as prose. Put everything you need into one call; a \
second call in the same turn is only for what the answers opened, and a third is refused. In a turn an \
event woke, nobody is watching and it is refused: answer with a stated assumption instead.

Each of `questions`: `question`, one short sentence in the person's language, without what you found so \
far, which belongs in your text before the call; `header`, a word or two naming its subject; `options`, 2 \
to 6, each a `label` of a few words ("Ifc2x3_SampleCastle.ifc", not "Das Schloss-Modell, das letzte Woche \
hochgeladen wurde"), a `description` of what it leads to where the label does not say it, and `colors`, \
hex values, on every option that stands for a colour. An option that stands for a whole look gives paper, ink \
and accent in that order and its typeface in `face`: it is drawn as a page. `multi_select` when \
several may hold. `takes_file` when a file answers it best, such as their own Word letterhead: they can \
upload it right there, and the question may then have no options. Never offer "other" or "you decide" as \
an option: both are always there."""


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
        if len(asked.options) < MIN_OPTIONS and not asked.takes_file:
            return (
                f'Error: "{asked.question}" needs at least {MIN_OPTIONS} options, or `takes_file`: it is for a choice '
                f"between alternatives you can name. {_FALL_BACK_TO_ASSUMPTION}"
            )
    return None


_HEADLESS = (
    "Nobody is watching this turn live: it was started by an event, not typed, so a question here would "
    "never be answered. Do not wait. If you need something from the person, ask it where you were "
    "addressed (in the Anmerkung's thread with `call_operation` `issue-comment-change` `act: add`, or in your "
    "answer), and meanwhile answer with the most reasonable assumption, saying which assumption you made."
)

ALREADY_ASKED = "You already asked the user this turn."


def _headless() -> bool:
    try:
        return headless_turn_requested()
    except Exception:  # noqa: BLE001 - outside the API tier there is no caller to read
        return False


def _reply_for(answer: str, question_count: int) -> str:
    if _is_decline(answer):
        logger.info("ask_user: user declined to choose")
        return (
            "The user declined to choose. Answer now with the most reasonable assumption and say "
            "which assumption you made."
        )
    logger.info("ask_user: user answered %d question(s)", question_count)
    return (
        f'The user answered: "{answer}". Continue your answer using this. Where they left a question to you '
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


def _put_to_the_person(message: Any, call_id: str | None) -> bool:
    return (
        isinstance(message, ToolMessage)
        and message.name == ASK_USER
        and message.tool_call_id != call_id
        and not str(message.content).startswith("Error:")
    )


def _asked_before(turn: Sequence[Any], call_id: str | None) -> bool:
    if sum(_put_to_the_person(message, call_id) for message in turn) >= MAX_ASKS_PER_TURN:
        return True
    current = next((message for message in reversed(turn) if isinstance(message, AIMessage)), None)
    if current is not None:
        first = next((call for call in current.tool_calls if call.get("name") == ASK_USER), None)
        if first is not None and first.get("id") != call_id:
            return True
    return False


def ask_refusal(questions: Sequence[Question], messages: Sequence[Any], call_id: str | None) -> str | None:
    rejection = _reject_arguments(questions)
    if rejection is not None:
        return rejection
    if _headless():
        return _HEADLESS
    if _asked_before(this_turn(messages), call_id):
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
