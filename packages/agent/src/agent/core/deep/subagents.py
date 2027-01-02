from __future__ import annotations

import asyncio
import functools
import logging
import re
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from uuid import uuid4

from langchain.agents import create_agent
from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain.agents.middleware import ToolCallLimitMiddleware
from langchain.agents.middleware import ToolErrorMiddleware
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langchain_core.runnables import RunnableConfig
from langgraph.graph.state import CompiledStateGraph
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.runtime import Runtime
from langgraph.store.base import BaseStore
from langgraph.types import Command

from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common import content_to_text
from agent.common import load_prompt
from agent.common import render_prompt_template
from agent.common import turn_clock
from agent.common.merged_routes import answered_in_turn
from agent.common.merged_routes import only_answers
from agent.common.merged_routes import unknown_name
from agent.common.message_utils import STEER_KEY
from agent.common.model_retry import model_retry
from agent.common.prompt_caching import begin_stable_prefix
from agent.common.prompt_caching import cached_system_message
from agent.common.prompt_caching import end_stable_prefix
from agent.common.steering import DOOR_CALL
from agent.common.subagent_runs import current_subagent_runs
from agent.common.tool_calls import tool_basename
from agent.common.turn_status import clip
from agent.common.turn_status import emit_step
from agent.common.turn_status import subagent_scope
from agent.common.wire_steps import SubagentStep
from agent.core.prompt import PROMPTS_DIR
from agent.tools.documents.tools import ESTATE_TOOL_NAMES
from agent.tools.documents.tools import chat_filesystem

from .context import ChatTurnContext
from .head import head_messages
from .middleware.grounding import GroundingMiddleware
from .middleware.grounding import hold_delegated
from .middleware.grounding import source_tool_names
from .middleware.guards import DEFAULT_MAX_TOOL_CALLS_PER_TURN
from .middleware.guards import ToolGuardMiddleware
from .middleware.guards import _tool_error
from .middleware.prompt import STATIC_KEY
from .middleware.prompt import render_turn_note
from .middleware.rounds import CUTOFF_INPUT_TOKENS
from .middleware.rounds import DEFAULT_MAX_INPUT_TOKENS_PER_TURN
from .middleware.rounds import RoundBudgetMiddleware
from .middleware.rounds import RoundState
from .middleware.steering import SteeringMiddleware
from .middleware.turn import TurnModelMiddleware
from .stack import BuildContext
from .summarization import reported_prompt_tokens
from .summarization import turn_compaction_limits

logger = logging.getLogger(__name__)

PROMPT_FILE = "subagent_deep.md"
SHARED_RULES = ("evidence", "legal_method")

SUBAGENT_TOOLS = frozenset({"search_operations", DOOR_CALL, "web_search", "read_web_page"})

MAX_TOOL_CALLS = 30
SHARE_OF_TURN_TOKENS = 0.75
SHARE_OF_TIME_LEFT = 0.95
RECURSION_LIMIT = 9_999
MAX_TITLE_CHARS = 80
MAX_FINDING_CHARS = 160
MAX_BRIEF_CHARS = 2_000
MAX_REPORT_CHARS = 6_000

READS_ONLY = (
    "Not executed: a subagent only reads. It changes nothing and shows the person nothing. Put into your report what "
    "should be changed or shown and why; your colleague does that."
)
UNKNOWN_NAME = (
    "Not executed: there is no {name}. This says nothing about whether it can be read: look the right name and input "
    "up with `search_operations` and call again."
)
OUT_OF_TIME = "No report: the time for this turn ran out before this subagent was done. Say what was not checked."
FAILED = "No report: this subagent failed. Look into the part that matters most yourself, or say what was not checked."
STOPPED = (
    "No report: the person stopped this subagent. Do not look into this part yourself, and say in a few words that it "
    "was left out."
)
EMPTY_REPORT = "No report: this subagent ended without writing one. Say what was not checked."

_PASSAGE_ID = re.compile(r"\s*\[S\d+(?:\s*,\s*S\d+)*\]")
_MARKUP = re.compile(r"^[#>\s-]+|[*`]+|__")


@dataclass(frozen=True)
class Assignment:
    title: str
    brief: str


@dataclass(frozen=True)
class Report:
    assignment: Assignment
    text: str
    read: tuple[ToolMessage, ...] = ()
    failed: bool = False
    stopped: bool = False
    notes: tuple[str, ...] = ()


@functools.cache
def _own_prompt() -> str:
    return render_prompt_template(load_prompt(PROMPTS_DIR, PROMPT_FILE)).strip()


def shared_rules(static_prompt: str) -> list[str]:
    found = (re.search(rf"<{tag}>.*?</{tag}>", static_prompt, re.DOTALL) for tag in SHARED_RULES)
    return [match.group(0) for match in found if match]


@functools.lru_cache(maxsize=4)
def subagent_prompt(static_prompt: str) -> str:
    return "\n\n".join([_own_prompt(), *shared_rules(static_prompt)])


def does_more_than_answer(call: dict[str, Any]) -> bool:
    asked = _asked_of_door(call)
    return asked is not None and not only_answers(*asked)


def _asked_of_door(call: dict[str, Any]) -> tuple[str, Any] | None:
    if tool_basename(str(call.get("name") or "")) != DOOR_CALL:
        return None
    args = call.get("args") or {}
    return str(args.get("name") or "").strip(), args.get("input")


def refusal(name: str, given: Any) -> str:
    unknown = unknown_name(name, given)
    return READS_ONLY if unknown is None else UNKNOWN_NAME.format(name=unknown)


class ReadsOnlyMiddleware(AgentMiddleware):
    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        call = request.tool_call
        asked = _asked_of_door(call)
        if asked is None:
            return await handler(request)
        if not only_answers(*asked):
            return ToolMessage(content=refusal(*asked), name=call["name"], tool_call_id=call["id"], status="error")
        if not answered_in_turn(*asked):
            return await handler(request)
        async with current_subagent_runs().in_turn:
            return await handler(request)


class SubagentPromptMiddleware(AgentMiddleware[Any, ChatTurnContext]):
    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        prompt = subagent_prompt(request.runtime.context.extras[STATIC_KEY])
        return await handler(request.override(system_message=cached_system_message(prompt)))


class SubagentBudgetMiddleware(RoundBudgetMiddleware):
    async def abefore_model(self, state: RoundState, runtime: Runtime[ChatTurnContext]) -> dict[str, Any] | None:
        full = reported_prompt_tokens(state["messages"]) >= turn_compaction_limits().compact_at
        if full and not state.get("synthesis"):
            return self._cut_short(state, CUTOFF_INPUT_TOKENS)
        return await super().abefore_model(state, runtime)


def compose_subagent(build: BuildContext, model: BaseChatModel, store: BaseStore, *, evict_tokens: int) -> Any:
    tools = [tool for tool in build.tools if tool_basename(tool.name) in SUBAGENT_TOOLS]
    turn_calls = getattr(build.config, "max_tool_calls_per_turn", DEFAULT_MAX_TOOL_CALLS_PER_TURN)
    turn_tokens = getattr(build.config, "max_input_tokens_per_turn", DEFAULT_MAX_INPUT_TOKENS_PER_TURN)
    calls = min(MAX_TOOL_CALLS, turn_calls)
    tokens = int(turn_tokens * SHARE_OF_TURN_TOKENS)
    graph: CompiledStateGraph = create_agent(
        model,
        tools=tools,
        middleware=[
            chat_filesystem(build.backend, evict_tokens=evict_tokens, tools=ESTATE_TOOL_NAMES),
            model_retry(),
            TurnModelMiddleware(),
            SteeringMiddleware(),
            SubagentPromptMiddleware(),
            SubagentBudgetMiddleware(max_input_tokens=tokens),
            ToolGuardMiddleware(max_tool_calls=calls, max_input_tokens=tokens),
            ToolCallLimitMiddleware(run_limit=calls, exit_behavior="continue"),
            ToolErrorMiddleware(on_error=_tool_error),
            ReadsOnlyMiddleware(),
            GroundingMiddleware(source_tool_names(build)),
        ],
        context_schema=ChatTurnContext,
        checkpointer=False,
        store=store,
        name="subagent",
    )
    return graph


def opening(context: ChatTurnContext, request: str, assignment: Assignment) -> list[BaseMessage]:
    brief = (
        f"<person_request>\n{request}\n</person_request>\n\n"
        f"<assignment>\n{assignment.title}\n\n{assignment.brief}\n</assignment>"
    )
    return [*head_messages(context, []), HumanMessage(render_turn_note(context, ())), HumanMessage(brief)]


def finding_of(report: str) -> str:
    first = report.strip().partition("\n")[0]
    return clip(_MARKUP.sub("", _PASSAGE_ID.sub("", first)), MAX_FINDING_CHARS)


def beyond_finding(report: str) -> str:
    rest = report.strip().partition("\n")[2]
    return _PASSAGE_ID.sub("", rest).strip()[:MAX_REPORT_CHARS]


def _seconds_left() -> float | None:
    clock = turn_clock.current()
    return None if clock is None else max(0.0, clock.left_for_lookups() * SHARE_OF_TIME_LEFT)


async def _report(graph: Any, context: ChatTurnContext, request: str, assignment: Assignment) -> Report:
    config: RunnableConfig = {"recursion_limit": RECURSION_LIMIT, "run_name": "subagent"}
    prefix = begin_stable_prefix(subagent_prompt(context.extras[STATIC_KEY]), session=context.conversation_id or None)
    no_cards = set_card_registry(None)
    try:
        async with asyncio.timeout(_seconds_left()):
            state = await graph.ainvoke(
                {"messages": opening(context, request, assignment)}, config=config, context=context
            )
    except TimeoutError:
        logger.warning("A subagent ran out of time")
        return Report(assignment, OUT_OF_TIME, failed=True)
    except Exception:  # noqa: BLE001 - the others' reports stand, and the colleague is told that this one is missing
        logger.warning("A subagent failed", exc_info=True)
        return Report(assignment, FAILED, failed=True)
    finally:
        reset_card_registry(no_cards)
        end_stable_prefix(prefix)
    messages = state["messages"]
    last = messages[-1]
    text = content_to_text(last.content or "").strip() if isinstance(last, AIMessage) else ""
    return Report(
        assignment, text or EMPTY_REPORT, tuple(hold_delegated(messages)), failed=not text, notes=_notes(messages)
    )


def _notes(messages: Sequence[BaseMessage]) -> tuple[str, ...]:
    return tuple(content_to_text(message.content) for message in messages if STEER_KEY in message.additional_kwargs)


def _ended(report: Report) -> dict[str, Any]:
    if report.stopped:
        return {"status": "stopped"}
    if report.failed:
        return {"status": "error"}
    return {"status": "ok", "finding": finding_of(report.text) or None, "report": beyond_finding(report.text) or None}


async def run_subagent(graph: Any, context: ChatTurnContext, request: str, assignment: Assignment) -> Report:
    run_id = uuid4().hex[:16]
    step = SubagentStep(
        id=f"subagent:{run_id}",
        title=clip(assignment.title, MAX_TITLE_CHARS),
        brief=assignment.brief[:MAX_BRIEF_CHARS],
    )
    emit_step(step, started=True)
    with subagent_scope(run_id):
        report = await current_subagent_runs().run(
            run_id, step.title, _report(graph, context, request, assignment)
        ) or Report(assignment, STOPPED, stopped=True)
    emit_step(step.model_copy(update=_ended(report)))
    return report


async def run_subagents(
    graph: Any, context: ChatTurnContext, request: str, assignments: Sequence[Assignment]
) -> list[Report]:
    return list(await asyncio.gather(*(run_subagent(graph, context, request, each) for each in assignments)))
