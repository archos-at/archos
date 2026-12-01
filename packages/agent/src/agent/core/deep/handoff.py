from __future__ import annotations

import logging
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Mapping
from typing import Any
from typing import Literal
from typing import Protocol
from typing import TypedDict

from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import BaseTool
from langchain_core.tools import StructuredTool
from langgraph.prebuilt.tool_node import ToolRuntime
from langgraph.types import Command
from langgraph.types import interrupt

from agent.agents.deep_researcher.models import DeepResearchAgentState
from agent.auth.errors import AuthError
from agent.auth.request_identity import headless_turn_requested
from agent.citations.entries import EmptySourceRegistryError
from agent.common.job_admission import JobAdmissionError
from agent.common.message_utils import content_to_text
from agent.common.platform_lessons import render_lessons_block
from agent.common.retrieval_status import emit_escalation
from agent.common.tool_validation import format_no_sources_message
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.resume import NOT_ANSWERED
from agent.core.models import ConversationState
from agent.turn.commission import CommissionedRun
from agent.turn.commission import CommissionRefused
from agent.turn.commission import commission_research_run

logger = logging.getLogger(__name__)

DEEP_RESEARCH = "deep_research"

DEEP_RESEARCH_UNAVAILABLE_NOTE = (
    "Hinweis: Eine Tiefenrecherche steht in diesem Arbeitsbereich derzeit nicht zur Verfügung. "
    "Ich habe die Frage direkt beantwortet, so weit die vorliegenden Quellen tragen. "
    "Grenzen Sie die Frage gern enger ein, dann komme ich näher heran."
)

CONFINED_DEEP_RESEARCH_NOTE = (
    "Hinweis: Aus dieser Unterhaltung lässt sich keine Tiefenrecherche starten, weil sie auf einen Ordner "
    "mit eingeschränktem Zugriff zugreift: Recherche, Titel und Bericht wären für alle im Projekt sichtbar, "
    "auch für Personen, die für diesen Ordner nicht freigegeben sind. Ich habe die Frage direkt beantwortet, "
    "so weit die vorliegenden Quellen tragen."
)

PLAN = "plan"

DESCRIPTION = """\
Commission a deep research run: a long investigation across many sources whose written report arrives \
in this conversation later, after this turn has ended. Use it only when the question needs a report \
across many sources that you cannot answer well within this turn; answer everything else yourself. \
`brief`: the research question with its scope and the jurisdiction, in the person's language. `plan`: \
3 to 7 short steps the research will take. The person sees the brief and the plan and approves, changes \
or declines them before anything starts. Once a run is commissioned, the turn ends; write nothing after it."""

DECLINED_NOTE = (
    "The person declined deep research in this conversation. Answer directly from what you can look up, "
    "and do not propose deep research again."
)

PLAN_UNANSWERED_NOTE = (
    "The person did not answer the research plan; they wrote the new message that follows instead, so no run "
    "was started. Decide from that message whether the plan still matters."
)

PLAN_APPROVE = "Recherche starten"
PLAN_DECLINE = "Ohne Recherche antworten"

_APPROVALS = frozenset({PLAN_APPROVE.casefold(), "approve", "ja", "yes", "ok", "start"})
_DECLINES = frozenset({PLAN_DECLINE.casefold(), "reject", "cancel", "nein", "no", "abbrechen", "stop"})

HEADLESS_NOTE = (
    "Nobody is watching this turn live, so nobody can approve a research plan; no run was started. Answer "
    "directly from what you can look up."
)

RUN_STARTED_NOTE = (
    "A deep research run was commissioned. Its report arrives in this conversation when it is done; "
    "nothing more is written this turn."
)

REPORT_DELIVERED_NOTE = "The deep research report was delivered to the person as the answer to this turn."

MAX_REASON_CHARS = 300


class PlanRequest(TypedDict):
    kind: Literal["plan"]
    question: str
    options: list[str]
    brief: str
    plan: list[str]


def plan_text(brief: str, plan: list[str]) -> str:
    steps = [f"- {step}" for step in plan if str(step).strip()]
    return "\n".join([brief, *([""] if steps else []), *steps])


class Commission(Protocol):
    async def __call__(self, question: str, *, data_sources: list[str] | None = None) -> CommissionedRun: ...


DeepResearchFn = Callable[[DeepResearchAgentState], Awaitable[DeepResearchAgentState]]


def turn_of(context: Any) -> ConversationState | None:
    return context.turn if isinstance(context, ChatTurnContext) else None


def refusal_note(turn: ConversationState | None, declined: bool | None) -> str | None:
    if turn is not None and turn.confined:
        return CONFINED_DEEP_RESEARCH_NOTE
    if turn is not None and not turn.deep_research_allowed:
        return DEEP_RESEARCH_UNAVAILABLE_NOTE
    if declined or (turn is not None and turn.deep_research_declined):
        return DECLINED_NOTE
    return None


def _headless() -> bool:
    try:
        return headless_turn_requested()
    except Exception:  # noqa: BLE001 - outside the API tier there is no caller to read
        return False


def _reply(runtime: ToolRuntime, text: str, *, then: tuple[Any, ...] = (), **fields: Any) -> Command:
    message = ToolMessage(content=text, tool_call_id=runtime.tool_call_id, name=DEEP_RESEARCH)
    return Command(update={**fields, "messages": [message, *then]})


async def _inline(
    runtime: ToolRuntime, brief: str, turn: ConversationState | None, deep_research_fn: DeepResearchFn
) -> Command:
    deep_state = DeepResearchAgentState(
        messages=[HumanMessage(content=brief)],
        data_sources=turn.data_sources if turn else None,
        available_documents=turn.available_documents if turn else None,
        user_info=turn.user_info if turn else None,
        project_context=turn.project_context if turn else None,
        platform_lessons=render_lessons_block(turn.platform_lessons) if turn else None,
    )
    try:
        result = await deep_research_fn(deep_state)
    except EmptySourceRegistryError as exc:
        logger.warning("Deep research produced no verifiable sources")
        return _reply(runtime, format_no_sources_message("deep research", exc.unavailable_tools, exc.available_count))
    except AuthError as exc:
        logger.warning("Auth error in deep research: %s", exc)
        return _reply(runtime, str(exc))
    report = content_to_text(result.messages[-1].content).strip() if result.messages else ""
    if not report:
        return _reply(runtime, "Deep research produced no report. Answer directly from what you can look up.")
    return _reply(
        runtime,
        REPORT_DELIVERED_NOTE,
        handoff_answer=report,
        routing_decision="deep",
        escalation_reason=brief[:MAX_REASON_CHARS] or None,
        citations_removed=result.citations_removed,
    )


def _approved_brief(runtime: ToolRuntime, brief: str, plan: list[str]) -> str | Command:
    request = PlanRequest(
        kind=PLAN, question=plan_text(brief, plan), options=[PLAN_APPROVE, PLAN_DECLINE], brief=brief, plan=plan
    )
    reply = str(interrupt(request) or "").strip()
    if reply == NOT_ANSWERED:
        return _reply(runtime, PLAN_UNANSWERED_NOTE)
    if reply.casefold() in _APPROVALS:
        return brief
    if reply.casefold() in _DECLINES:
        logger.info("Research plan declined; the conversation stays without deep research")
        return _reply(runtime, DECLINED_NOTE, deep_research_declined=True)
    return reply or brief


async def _commission(
    runtime: ToolRuntime,
    brief: str,
    turn: ConversationState | None,
    commission: Commission,
    deep_research_fn: DeepResearchFn,
) -> Command:
    try:
        run = await commission(brief, data_sources=turn.data_sources if turn else None)
    except JobAdmissionError as exc:
        logger.info("Research run refused by admission control: %s", exc)
        return _reply(runtime, str(exc), job_admission_rejected=True, retry_after_seconds=exc.retry_after_seconds)
    except CommissionRefused as refusal:
        if refusal.reason == "busy":
            return _reply(
                runtime, str(refusal), job_admission_rejected=True, retry_after_seconds=refusal.retry_after_seconds
            )
        if refusal.reason == "confined":
            return _reply(runtime, CONFINED_DEEP_RESEARCH_NOTE)
        if refusal.reason == "forbidden":
            return _reply(runtime, DEEP_RESEARCH_UNAVAILABLE_NOTE)
        logger.info("Question could not be commissioned (%s); researching in process", refusal.reason)
        return await _inline(runtime, brief, turn, deep_research_fn)
    return _reply(
        runtime,
        RUN_STARTED_NOTE,
        run_id=run.run_id,
        run_message_id=run.run_message_id,
        routing_decision="deep",
        escalation_reason=brief[:MAX_REASON_CHARS] or None,
    )


def deep_research_tool(
    deep_research_fn: DeepResearchFn, *, commission: Commission = commission_research_run
) -> BaseTool:
    async def deep_research(brief: str, plan: list[str], runtime: ToolRuntime) -> str | Command:
        turn = turn_of(runtime.context)
        state = runtime.state if isinstance(runtime.state, Mapping) else {}
        note = refusal_note(turn, state.get("deep_research_declined"))
        if note is not None:
            return note
        brief = " ".join(str(brief or "").split())
        if not brief:
            return "Error: `brief` was empty. Write the research question and its scope."
        if not (turn is not None and turn.skip_clarifier):
            if _headless():
                return HEADLESS_NOTE
            approved = _approved_brief(runtime, brief, [str(step).strip() for step in plan or [] if str(step).strip()])
            if isinstance(approved, Command):
                return approved
            brief = approved
        try:
            emit_escalation(brief)
        except Exception:  # noqa: BLE001 - a status line is never worth the answer
            logger.warning("Escalation notice failed to emit; commissioning anyway", exc_info=True)
        return await _commission(runtime, brief, turn, commission, deep_research_fn)

    return StructuredTool.from_function(coroutine=deep_research, name=DEEP_RESEARCH, description=DESCRIPTION)
