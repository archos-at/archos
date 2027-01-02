from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import logging
from collections.abc import AsyncIterator
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Iterator
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

from deepagents.middleware.summarization import SUMMARIZATION_EVENT_KEY
from deepagents.middleware.summarization import SummarizationMiddleware
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langchain_core.runnables import RunnableConfig

from agent import project_context
from agent.auth.errors import AuthError
from agent.cards.registry import get_card_registry
from agent.citations.passage_ids import passage_ids_in
from agent.citations.session import begin_turn_capture
from agent.citations.session import end_turn_capture
from agent.citations.session import get_session_registry
from agent.citations.session import record_turn_capture
from agent.citations.session import reset_session_registry
from agent.common import LLMProvider
from agent.common.action_rows import ToolStepCallback
from agent.common.budget_snapshot import BudgetExceededError
from agent.common.canned_replies import BUDGET_SPENT_MESSAGE
from agent.common.canned_replies import BUDGET_SPENT_MESSAGE_EN
from agent.common.canned_replies import GENERIC_ERROR_MESSAGE
from agent.common.canned_replies import GENERIC_ERROR_MESSAGE_EN
from agent.common.canned_replies import ZDR_MODEL_REFUSED_MESSAGE
from agent.common.canned_replies import ZDR_MODEL_REFUSED_MESSAGE_EN
from agent.common.claim_judge import Evidence
from agent.common.claim_judge import Passage
from agent.common.deep_thread import deep_thread_id
from agent.common.grounding_block import end_grounding_capture
from agent.common.licensed_recall import open_grounding_capture
from agent.common.message_utils import content_to_text
from agent.common.message_utils import turn_question
from agent.common.office_key_failure import office_key_failure
from agent.common.office_key_failure import office_key_message
from agent.common.openrouter import is_data_policy_refusal
from agent.common.profiler import profiled_span
from agent.common.prompt_caching import begin_stable_prefix
from agent.common.prompt_caching import end_stable_prefix
from agent.common.question_language import question_language
from agent.common.reasoning_settings import effort_of
from agent.common.retrieval_ledger import build_retrieval_ledger
from agent.common.tool_scope import scope_refusals
from agent.common.turn_status import begin_lane_capture
from agent.common.turn_status import end_lane_capture
from agent.common.turn_status import get_lane_captures
from agent.common.wire_v2 import EventBody
from agent.core.answer_check import PendingCheck
from agent.core.answer_check import answer_judge
from agent.core.answer_pipeline import answer_index
from agent.core.answer_pipeline import this_turn
from agent.core.live_answer import LiveAnswer
from agent.core.models import ConversationState
from agent.core.models import ResearchAgentState
from agent.observability.langfuse_trace_attributes import begin_turn_prompt_link
from agent.observability.langfuse_trace_attributes import end_turn_prompt_link
from agent.observability.langfuse_trace_attributes import record_trace_metadata
from agent.skills.events import emit_skills_offered
from agent.stages.confidence_check import hand_over_check
from agent.tools.bim.measurement_sources import begin_measurement_capture
from agent.tools.bim.measurement_sources import end_measurement_capture
from agent.tools.documents.tools import turn_drafts
from agent.turn.answer_stream import MessagesAnswerRelay
from agent.turn.earlier_messages import EarlierMessages

from .backend import DRAFTS_KEY
from .build import DeepChat
from .colleague_lines import ColleagueLines
from .context import ChatTurnContext
from .head import SKILLS_KEY
from .head import turn_skills
from .head import withdraw_personal
from .import_legacy import import_legacy_thread
from .middleware.grounding import begin_full_results
from .middleware.grounding import bind_registry
from .middleware.grounding import end_full_results
from .middleware.guards import DISABLED_SOURCES
from .middleware.guards import OUT_OF_SCOPE
from .middleware.guards import turn_disabled_sources
from .middleware.prompt import STATIC_KEY
from .middleware.prompt import prepare_turn
from .middleware.steering import ASKER_NAME
from .middleware.turn import TURN_LLM_PROVIDER
from .middleware.turn import turn_llm_provider
from .restore_thread import has_answer
from .restore_thread import restore_thread
from .resume import awaiting_input
from .resume import turn_input
from .summarization import TURN_CONTEXT_WINDOW
from .summarization import compaction_limits
from .summarization import turn_context_window

logger = logging.getLogger(__name__)

ANSWER_RESULT_KEY = "answer_result"
STATE_KEYS = ("research_truncated",)
ANSWER_LIFTS: tuple[tuple[str, str], ...] = (
    ("observed_routing", "routing_decision"),
    ("verified_sources", "verified_sources"),
    ("read_sources", "read_sources"),
    ("files_not_read", "files_not_read"),
    ("citations_removed", "citations_removed"),
    ("skills_activated", "skills_activated"),
    ("skills_hidden", "skills_hidden"),
    ("answer_meta", "answer_meta"),
    ("retrieval_ledger", "retrieval_ledger"),
    ("quote_stamps", "quote_stamps"),
    ("confidence_pending", "confidence_pending"),
    ("answer_lookup_found_nothing", "lookup_found_nothing"),
    ("answer_rests_on_records", "rests_on_records"),
    ("reasoning_effort", "reasoning_effort"),
)

STREAM_MODES = ["custom", "messages"]
RECURSION_LIMIT = 9_999

LoadEarlier = Callable[[str], Awaitable[EarlierMessages]]


def thread_config(thread_id: str) -> RunnableConfig:
    return {"configurable": {"thread_id": deep_thread_id(thread_id)}}


def _failure_text(error: Exception, asked: Sequence[BaseMessage]) -> str:
    if isinstance(error, AuthError):
        return str(error)
    foreign = question_language(asked).instructs
    if is_data_policy_refusal(error):
        return ZDR_MODEL_REFUSED_MESSAGE_EN if foreign else ZDR_MODEL_REFUSED_MESSAGE
    if failure := office_key_failure(error):
        return office_key_message(failure, english=foreign)
    return GENERIC_ERROR_MESSAGE_EN if foreign else GENERIC_ERROR_MESSAGE


def _budget_spent(error: BudgetExceededError, asked: Sequence[BaseMessage]) -> BudgetExceededError:
    foreign = question_language(asked).instructs
    return BudgetExceededError(error.scope, BUDGET_SPENT_MESSAGE_EN if foreign else BUDGET_SPENT_MESSAGE)


def _live(handed: frozenset[int]) -> LiveAnswer | None:
    registry = get_session_registry()
    return LiveAnswer(registry, handed=handed) if registry is not None else None


def answer_research_state(values: Mapping[str, Any]) -> ResearchAgentState | None:
    result = values.get(ANSWER_RESULT_KEY)
    if not isinstance(result, Mapping):
        return None
    fields = {name: value for name, value in result.items() if name in ResearchAgentState.model_fields}
    fields.pop("messages", None)
    return ResearchAgentState(messages=[], **fields)


def deep_pending_check(values: Mapping[str, Any], judge: Any) -> PendingCheck | None:
    result = values.get(ANSWER_RESULT_KEY)
    raw = result.get("evidence") if isinstance(result, Mapping) else None
    if not isinstance(raw, Mapping):
        return None
    evidence = Evidence(**{**raw, "passages": tuple(Passage(**passage) for passage in raw.get("passages") or ())})
    if not (result.get("source_lookup_attempted") or evidence.drew_on_anything()):
        return None
    return PendingCheck(evidence, judge)


def _turn_cards() -> list[dict[str, Any]]:
    registry = get_card_registry()
    return registry.snapshot() if registry is not None else []


async def _relayed(namespace: tuple, mode: str, chunk: Any, relay: MessagesAnswerRelay | None) -> list[Any]:
    bodies = await _streamed(namespace, mode, chunk, relay)
    return bodies if relay is None else [*bodies, *relay.new_proposals()]


async def _streamed(namespace: tuple, mode: str, chunk: Any, relay: MessagesAnswerRelay | None) -> list[Any]:
    if mode == "custom":
        return [chunk]
    if mode != "messages" or namespace or relay is None:
        return []
    message, metadata = chunk
    return await relay.feed(message, metadata)


def assembled_state(
    state: ConversationState,
    values: Mapping[str, Any],
    *,
    provider: LLMProvider,
    skills: Any = None,
    lane_hits: Any = (),
) -> ConversationState:
    messages: list[BaseMessage] = list(values.get("messages") or [])
    research = answer_research_state(values)
    lifted = {field: getattr(research, source) for source, field in ANSWER_LIFTS} if research is not None else {}
    kept = {name: values[name] for name in STATE_KEYS if values.get(name) is not None}
    update: dict[str, Any] = {
        "routing_decision": "shallow",
        **{field: value for field, value in lifted.items() if value is not None},
        **kept,
        "reasoning_effort": effort_of(provider.get()),
    }
    update["retrieval_ledger"] = build_retrieval_ledger(values.get("retrieval_rounds"), lane_hits) or None
    if skills is not None:
        update["skills_activated"] = list(skills.activated)
        update["skills_hidden"] = list(skills.hidden_activated) or None
    turn = state.model_copy(update=update)
    turn.messages = messages
    settled = (values.get(ANSWER_RESULT_KEY) or {}).get("content")
    index = answer_index(messages)
    if isinstance(settled, str) and index is not None:
        turn.messages = [*messages[:index], messages[index].model_copy(update={"content": settled})]
    return turn


class DeepChatHarness:
    def __init__(
        self, chat: DeepChat, *, raises_failures: bool = False, load_earlier: LoadEarlier | None = None
    ) -> None:
        self.chat = chat
        self._raises_failures = raises_failures
        self._load_earlier = load_earlier
        self._lines = ColleagueLines(self._write_lines)
        self.graph = chat.graph
        self.tool_names = tuple(sorted(chat.graph.nodes["tools"].bound.tools_by_name))

    async def history(self, thread_id: str) -> list[BaseMessage]:
        snapshot = await self.graph.aget_state(thread_config(thread_id))
        return list((getattr(snapshot, "values", None) or {}).get("messages") or [])

    async def _summarization_event(self, thread_id: str) -> dict[str, Any] | None:
        snapshot = await self.graph.aget_state(thread_config(thread_id))
        event = (getattr(snapshot, "values", None) or {}).get(SUMMARIZATION_EVENT_KEY)
        return event if isinstance(event, dict) else None

    async def seen(self, context: ChatTurnContext, thread_id: str, history: list[BaseMessage]) -> list[BaseMessage]:
        event = await self._summarization_event(thread_id)
        withdrawal = withdraw_personal(context, history, event)
        if withdrawal is not None:
            update: dict[str, Any] = {"messages": withdrawal.messages}
            if withdrawal.event is not None:
                update[SUMMARIZATION_EVENT_KEY] = withdrawal.event
            await self.graph.aupdate_state(thread_config(thread_id), update)
            history, event = await self.history(thread_id), withdrawal.event or event
        return SummarizationMiddleware._apply_event_to_messages(history, event)

    async def _context(self, state: ConversationState, conversation_id: str, thread: str) -> ChatTurnContext:
        provider = await turn_llm_provider(self.chat.provider)
        window = await turn_context_window(provider)
        limits = compaction_limits(window)
        record_trace_metadata(
            context_window=window, compact_at_tokens=limits.compact_at, compact_keep_tokens=limits.keep
        )
        extras: dict[str, Any] = {
            TURN_LLM_PROVIDER: provider,
            TURN_CONTEXT_WINDOW: window,
            DISABLED_SOURCES: turn_disabled_sources(state),
            OUT_OF_SCOPE: scope_refusals(list(self.chat.tools)),
            DRAFTS_KEY: await turn_drafts(),
            SKILLS_KEY: await self._skills(),
        }
        asker = (state.user_info or {}).get("name")
        if asker:
            extras[ASKER_NAME] = asker
        return ChatTurnContext(conversation_id=conversation_id, thread_id=thread, turn=state, extras=extras)

    async def _skills(self) -> Any:
        from agent.core.register import _resolve_skill_runtime

        config = self.chat.research_config
        skills = await _resolve_skill_runtime(config) if config is not None else None
        if skills is not None:
            emit_skills_offered(skills)
            record_trace_metadata(skills_offered=len(skills.skills))
        return skills

    async def stream(
        self, state: ConversationState, thread_id: str | None = None
    ) -> AsyncIterator[EventBody | ConversationState]:
        conversation_id = project_context.get_conversation_id_from_context() or thread_id or ""
        legacy_thread = thread_id or conversation_id
        thread = deep_thread_id(legacy_thread)
        async with self._lines.held_for_turn(thread):
            async for item in self._turn(state, conversation_id, thread, legacy_thread):
                yield item

    async def _turn(
        self, state: ConversationState, conversation_id: str, thread: str, legacy_thread: str
    ) -> AsyncIterator[EventBody | ConversationState]:
        with profiled_span("shallow_research"), _turn_captures(), contextlib.ExitStack() as prefix:
            context = await self._context(state, conversation_id, thread)
            history = await self._history_or_restored(thread, legacy_thread, conversation_id)
            _number_after(history)
            seen = await self.seen(context, thread, history)
            question = turn_question(state.messages) or HumanMessage(content="")
            asked = HumanMessage(content=content_to_text(question.content))
            opening = await prepare_turn(context, seen, asked, self.tool_names)
            prefix.enter_context(_stable_prefix(context.extras[STATIC_KEY], conversation_id))
            async for item in self._answered(state, context, history, opening):
                yield item

    async def _history_or_restored(self, thread: str, legacy_thread: str, conversation_id: str) -> list[BaseMessage]:
        history = await self.history(thread)
        if has_answer(history) or not legacy_thread:
            return history
        config = thread_config(thread)
        if not history and await import_legacy_thread(self.graph, legacy_thread, config):
            return await self.history(thread)
        if self._load_earlier is None:
            return history
        restored = await restore_thread(self.graph, config, await self._load_earlier(conversation_id))
        record_trace_metadata(thread_restored=restored or None)
        return await self.history(thread) if restored else history

    async def _answered(
        self,
        state: ConversationState,
        context: ChatTurnContext,
        history: list[BaseMessage],
        opening: list[BaseMessage],
    ) -> AsyncIterator[EventBody | ConversationState]:
        grounding = await open_grounding_capture(state.licensed_text_allowed, [*history, *state.messages])
        try:
            async for body in self._run(context, opening):
                yield body
            final = await self._final(state, context)
        except BudgetExceededError as error:
            raise _budget_spent(error, state.messages) from error
        except Exception as error:
            if self._raises_failures:
                raise
            logger.exception("Deep chat turn failed")
            final = state.model_copy(update={"routing_decision": "error"})
            final.messages = [*state.messages, AIMessage(content=_failure_text(error, state.messages))]
        finally:
            end_grounding_capture(grounding)
        yield final

    async def _final(self, state: ConversationState, context: ChatTurnContext) -> ConversationState:
        config: RunnableConfig = {"configurable": {"thread_id": context.thread_id}}
        values = (await self.graph.aget_state(config)).values
        provider: LLMProvider = context.extras[TURN_LLM_PROVIDER]
        skills = turn_skills(context)
        final = assembled_state(state, values, provider=provider, skills=skills, lane_hits=get_lane_captures())
        final.pending_interaction = await awaiting_input(self.graph, config)
        final.confidence_pending = await asyncio.to_thread(self._hand_over_check, values, final)
        return final

    async def _run(self, context: ChatTurnContext, opening: list[BaseMessage]) -> AsyncIterator[EventBody]:
        config: RunnableConfig = {
            "configurable": {"thread_id": context.thread_id},
            "callbacks": [ToolStepCallback()],
            "recursion_limit": RECURSION_LIMIT,
        }
        start = await turn_input(self.graph, config, opening)
        if start.resumed:
            _capture_what_was_read(await self.history(context.thread_id))
        if start.extras:
            context = dataclasses.replace(context, extras={**context.extras, **start.extras})
        relay = MessagesAnswerRelay.for_turn(_live, _turn_cards)
        run = self.graph.astream(
            start.graph_input, config=config, context=context, stream_mode=STREAM_MODES, subgraphs=True
        )
        bodies = (
            body async for namespace, mode, chunk in run for body in await _relayed(namespace, mode, chunk, relay)
        )
        async with contextlib.aclosing(run):
            async for body in bodies:
                yield body
        for body in await relay.close() if relay is not None else ():
            yield body

    def _hand_over_check(self, values: Mapping[str, Any], final: ConversationState) -> bool:
        if final.pending_interaction is not None:
            return False
        pending = deep_pending_check(values, answer_judge(self.chat.models.get("claim_judge")))
        research = answer_research_state(values)
        if pending is None or research is None:
            return False
        return hand_over_check(pending, research.confidence_gates)

    async def append_context_message(self, thread_id: str, text: str) -> None:
        if not thread_id or not text:
            return
        await self._lines.add(deep_thread_id(thread_id), text)
        logger.info("Deep chat: ingested %d chars of context (thread %s)", len(text), thread_id)

    async def _write_lines(self, thread: str, lines: list[str]) -> None:
        messages = [HumanMessage(content=line) for line in lines]
        await self.graph.aupdate_state(thread_config(thread), {"messages": messages})


def _number_after(history: list[BaseMessage]) -> None:
    registry = get_session_registry()
    if registry is not None:
        registry.continue_after(
            passage_id
            for message in history
            if isinstance(message, ToolMessage)
            for passage_id in passage_ids_in(content_to_text(message.content))
        )


@contextlib.contextmanager
def _stable_prefix(static_prompt: str, conversation_id: str) -> Iterator[None]:
    token = begin_stable_prefix(static_prompt, session=conversation_id or None)
    try:
        yield
    finally:
        end_stable_prefix(token)


def _capture_what_was_read(messages: Sequence[BaseMessage]) -> None:
    registry = get_session_registry()
    if registry is None:
        return
    read = [content_to_text(message.content) for message in this_turn(messages) if isinstance(message, ToolMessage)]
    ids = dict.fromkeys(passage_id for text in read for passage_id in passage_ids_in(text))
    record_turn_capture([passage.entry for passage_id in ids if (passage := registry.passage(passage_id))])


@contextlib.contextmanager
def _turn_captures() -> Iterator[None]:
    prompt_link = begin_turn_prompt_link()
    _registry, registry_token = bind_registry()
    turn_capture = begin_turn_capture()
    measurement_capture = begin_measurement_capture()
    lane_capture = begin_lane_capture()
    full_results = begin_full_results()
    try:
        yield
    finally:
        end_full_results(full_results)
        end_lane_capture(lane_capture)
        end_measurement_capture(measurement_capture)
        end_turn_capture(turn_capture)
        end_turn_prompt_link(prompt_link)
        if registry_token is not None:
            reset_session_registry(registry_token)
