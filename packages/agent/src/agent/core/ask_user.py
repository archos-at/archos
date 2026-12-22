from __future__ import annotations

import json
import logging
from collections.abc import Sequence
from typing import Any
from typing import Literal
from typing import TypedDict

from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import StructuredTool
from langgraph.prebuilt.tool_node import ToolRuntime
from langgraph.types import interrupt

from agent.auth.request_identity import headless_turn_requested
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.core.answer_pipeline import this_turn
from agent.core.deep.resume import ASK_USER
from agent.core.deep.resume import NOT_ANSWERED as CLOSED_UNANSWERED

logger = logging.getLogger(__name__)

MIN_OPTIONS = 2
"""Fewer than two labels is not a choice; that question belongs in the prose."""

MAX_OPTIONS = 6
"""More than six stops being the "small, enumerable set" this tool is for."""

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
Ask the person one multiple-choice question in the middle of your answer, wait for their pick, and \
continue this same turn with what they chose. They see the question with the options as buttons.

Use it when no assumption is safe or the person must decide, and you can name 2 to 6 concrete options \
that lead to different work: the two IFC models in the project, the three Bundesländer the question could \
mean, two document versions that both match, or readings of an ambiguous question that need different \
lookups. If you cannot list the options, this is not the tool.

Options that would change only the wording of the answer are no reason to interrupt: answer under the \
likelier one and name the assumption where you use it ("Ich gehe von Bauklasse 4 aus; für eine andere \
Klasse gilt …"), because the person can correct a named assumption in one message. Nor is it for what a \
search or another tool can establish, or the project context already states: look that up. An open \
question ("welcher Zeitraum?") goes in your answer as prose. One ask_user per turn; a second call \
returns an instruction to answer with a stated assumption. In a turn an event woke, nobody is watching and \
it is refused: answer with a stated assumption instead.

`question`: the whole question in the person's language, with its framing sentence; it stands above \
the options. `options`: 2 to 6 short labels, one per choice, a label and not a sentence \
("Ifc2x3_SampleCastle.ifc", not "Das Schloss-Modell, das letzte Woche hochgeladen wurde"). The person \
may also type an answer or decline; you get back what they said and continue from there."""


def _normalize_options(options: list[str] | str | None) -> list[str]:
    if options is None:
        return []
    if isinstance(options, str):
        text = options.strip()
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError, TypeError:
            parsed = [part for part in text.split("\n")] if "\n" in text else text.split(",")
        options = parsed if isinstance(parsed, list) else [str(parsed)]
    return [str(option).strip() for option in options if str(option).strip()]


def _is_decline(reply: str) -> bool:
    return reply.strip().strip(".!").lower() in DECLINE_REPLIES


def _reject_arguments(question: str, labels: list[str]) -> str | None:
    if not question:
        return f"Error: `question` was empty. {_FALL_BACK_TO_ASSUMPTION}"
    if len(labels) < MIN_OPTIONS:
        return (
            f"Error: ask_user needs at least {MIN_OPTIONS} options — it is for a choice between "
            f"alternatives you can name. {_FALL_BACK_TO_ASSUMPTION}"
        )
    if len(labels) > MAX_OPTIONS:
        return (
            f"Error: ask_user takes at most {MAX_OPTIONS} options; you passed {len(labels)}. "
            f"A list that long is not a quick choice. {_FALL_BACK_TO_ASSUMPTION}"
        )
    return None


_HEADLESS = (
    "Nobody is watching this turn live: it was started by an event, not typed, so a question here would "
    "never be answered. Do not wait. If you need something from the person, ask it where you were "
    "addressed (in the Anmerkung's thread with `call_operation` `issue-comment-change` `act: add`, or in your "
    "answer), and meanwhile answer with the most reasonable assumption, saying which assumption you made."
)

ALREADY_ASKED = "You already asked the user once this turn."


def _headless() -> bool:
    try:
        return headless_turn_requested()
    except Exception:  # noqa: BLE001 - outside the API tier there is no caller to read
        return False


def _reply_for(answer: str, option_count: int) -> str:
    if _is_decline(answer):
        logger.info("ask_user: user declined to choose")
        return (
            "The user declined to choose. Answer now with the most reasonable assumption and say "
            "which assumption you made."
        )
    logger.info("ask_user: user answered a %d-option question", option_count)
    return f'The user answered: "{answer}". Continue your answer using this. Do not ask again this turn.'


NOT_ANSWERED = (
    "The person did not answer the question; they wrote the new message that follows instead. Decide from "
    "that message whether the question still matters, and answer with a stated assumption if it does."
)


class AskRequest(TypedDict):
    kind: Literal["ask_user"]
    question: str
    options: list[str]


def _put_to_the_person(message: Any, call_id: str | None) -> bool:
    return (
        isinstance(message, ToolMessage)
        and message.name == ASK_USER
        and message.tool_call_id != call_id
        and not str(message.content).startswith("Error:")
    )


def _asked_before(turn: Sequence[Any], call_id: str | None) -> bool:
    if any(_put_to_the_person(message, call_id) for message in turn):
        return True
    current = next((message for message in reversed(turn) if isinstance(message, AIMessage)), None)
    if current is not None:
        first = next((call for call in current.tool_calls if call.get("name") == ASK_USER), None)
        if first is not None and first.get("id") != call_id:
            return True
    return False


def ask_refusal(question: Any, options: Any, messages: Sequence[Any], call_id: str | None) -> str | None:
    rejection = _reject_arguments(str(question or "").strip(), _normalize_options(options))
    if rejection is not None:
        return rejection
    if _headless():
        return _HEADLESS
    if _asked_before(this_turn(messages), call_id):
        return f"{ALREADY_ASKED} {_FALL_BACK_TO_ASSUMPTION}"
    return None


def _answered(reply: Any, option_count: int) -> str:
    said = str(reply or "").strip()
    return NOT_ANSWERED if said == CLOSED_UNANSWERED else _reply_for(said, option_count)


async def _deep_ask_user(question: str, options: list[str] | str, runtime: ToolRuntime) -> str:
    messages = list(runtime.state.get("messages", [])) if isinstance(runtime.state, dict) else []
    refusal = ask_refusal(question, options, messages, runtime.tool_call_id)
    if refusal is not None:
        return refusal
    labels = _normalize_options(options)
    reply = interrupt(AskRequest(kind=ASK_USER, question=str(question).strip(), options=labels))
    return _answered(reply, len(labels))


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
    coroutine=_deep_ask_user, name=ASK_USER, description=_TOOL_DESCRIPTION
)
