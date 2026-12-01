from __future__ import annotations

import contextlib
import logging
from collections.abc import AsyncIterator
from collections.abc import Iterator
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.runnables import RunnableConfig
from langgraph.types import Command
from langgraph.types import Interrupt

from agent import project_context
from agent.auth.errors import AuthError
from agent.citations.session import begin_turn_capture
from agent.citations.session import end_turn_capture
from agent.citations.session import reset_session_registry
from agent.common import LLMProvider
from agent.common import LLMRole
from agent.common import unavailable_source_ids
from agent.common.action_rows import ToolStepCallback
from agent.common.budget_snapshot import BudgetExceededError
from agent.common.canned_replies import GENERIC_ERROR_MESSAGE
from agent.common.canned_replies import ZDR_MODEL_REFUSED_MESSAGE
from agent.common.grounding_block import end_grounding_capture
from agent.common.law_gate import law_sources_withheld
from agent.common.licensed_recall import open_grounding_capture
from agent.common.openrouter import is_data_policy_refusal
from agent.common.profiler import profiled_span
from agent.common.prompt_caching import begin_stable_prefix
from agent.common.prompt_caching import end_stable_prefix
from agent.common.reasoning_settings import effort_of
from agent.common.turn_status import begin_lane_capture
from agent.common.turn_status import end_lane_capture
from agent.common.wire_v2 import EventBody
from agent.core.models import ConversationState
from agent.core.prompt import stamp_static_prompt_for_turn
from agent.core.source_capture import _bind_registry
from agent.core.turn_tools import scope_refusals
from agent.observability.langfuse_trace_attributes import begin_turn_prompt_link
from agent.observability.langfuse_trace_attributes import end_turn_prompt_link
from agent.observability.langfuse_trace_attributes import record_trace_metadata
from agent.skills.events import emit_skills_offered
from agent.tools.bim.measurement_sources import begin_measurement_capture
from agent.tools.bim.measurement_sources import end_measurement_capture
from agent.tools.documents.tools import turn_drafts

from .build import DeepChat
from .context import ChatTurnContext
from .runtime import DeepTurn
from .runtime import bound_deep_turn
from .seams import AnswerSinkFactory
from .seams import InterruptBridge
from .seams import MemoryFilesRenderer
from .seams import UnansweredInterrupts
from .seams import no_memory_files
from .seams import silent_answer

logger = logging.getLogger(__name__)

DEEP_THREAD_SUFFIX = ":deep"
ANSWER_RESULT_KEY = "answer_result"
HANDOFF_KEYS = ("run_id", "run_message_id", "routing_decision", "escalation_reason", "deep_research_declined")
STREAM_MODES = ["custom", "messages", "updates"]


def deep_thread_id(thread_id: str) -> str:
    return thread_id if thread_id.endswith(DEEP_THREAD_SUFFIX) else f"{thread_id}{DEEP_THREAD_SUFFIX}"


def thread_config(thread_id: str) -> RunnableConfig:
    return {"configurable": {"thread_id": deep_thread_id(thread_id)}}


def _question(state: ConversationState) -> HumanMessage:
    asked = next((m for m in reversed(state.messages) if isinstance(m, HumanMessage)), None)
    return asked if asked is not None else HumanMessage(content="")


def _failure_text(error: Exception) -> str:
    if isinstance(error, AuthError):
        return str(error)
    if is_data_policy_refusal(error):
        return ZDR_MODEL_REFUSED_MESSAGE
    return GENERIC_ERROR_MESSAGE


def assembled_state(
    state: ConversationState, values: dict[str, Any], *, provider: LLMProvider, skills: Any = None
) -> ConversationState:
    messages: list[BaseMessage] = list(values.get("messages") or [])
    lifted = {
        name: value
        for name, value in (values.get(ANSWER_RESULT_KEY) or {}).items()
        if name in ConversationState.model_fields and name != "messages"
    }
    handoff = {name: values[name] for name in HANDOFF_KEYS if values.get(name) is not None}
    update: dict[str, Any] = {
        "routing_decision": "shallow",
        **lifted,
        **handoff,
        "reasoning_effort": effort_of(provider.get(LLMRole.RESEARCHER)),
    }
    if skills is not None:
        update["skills_activated"] = list(skills.activated)
        update["skills_hidden"] = list(skills.hidden_activated) or None
    turn = state.model_copy(update=update)
    turn.messages = messages
    return turn


class DeepChatHarness:
    def __init__(
        self,
        chat: DeepChat,
        *,
        answer_sink: AnswerSinkFactory = silent_answer,
        interrupts: InterruptBridge | None = None,
        memory_files: MemoryFilesRenderer = no_memory_files,
    ) -> None:
        self.chat = chat
        self.graph = chat.graph
        self.answer_sink = answer_sink
        self.interrupts = interrupts or UnansweredInterrupts()
        self.memory_files = memory_files

    async def history(self, thread_id: str) -> list[BaseMessage]:
        snapshot = await self.graph.aget_state(thread_config(thread_id))
        return list((getattr(snapshot, "values", None) or {}).get("messages") or [])

    async def has_thread(self, thread_id: str) -> bool:
        return bool(await self.history(thread_id))

    async def _turn(self, state: ConversationState, context: ChatTurnContext) -> DeepTurn:
        from agent.core.register import _active_provider
        from agent.core.register import _resolve_skill_runtime

        config = self.chat.research_config
        skills = await _resolve_skill_runtime(config, None) if config is not None else None
        if skills is not None:
            emit_skills_offered(skills)
            record_trace_metadata(skills_offered=len(skills.skills))
        return DeepTurn(
            conversation_id=context.conversation_id or None,
            provider=await _active_provider(self.chat.provider),
            drafts=await turn_drafts(),
            skills=skills,
            memory_files=dict(self.memory_files(context)),
            disabled_sources=frozenset(
                unavailable_source_ids(state.data_sources) | law_sources_withheld(reads_turn_sources=True)
            ),
            out_of_scope=scope_refusals(list(self.chat.tools)),
            static_prompt=await stamp_static_prompt_for_turn(state.messages),
        )

    async def stream(
        self, state: ConversationState, thread_id: str | None = None
    ) -> AsyncIterator[EventBody | ConversationState]:
        conversation_id = project_context.get_conversation_id_from_context() or thread_id or ""
        thread = deep_thread_id(thread_id or conversation_id)
        context = ChatTurnContext(conversation_id=conversation_id, thread_id=thread, turn=state)
        turn = await self._turn(state, context)
        with profiled_span("shallow_research"), bound_deep_turn(turn), _turn_captures(turn, conversation_id):
            history = await self.history(thread)
            grounding = await open_grounding_capture(state.licensed_text_allowed, [*history, *state.messages])
            try:
                async for body in self._run(state, context):
                    yield body
                values = (await self.graph.aget_state({"configurable": {"thread_id": thread}})).values
                final = assembled_state(state, values, provider=turn.provider, skills=turn.skills)
            except BudgetExceededError:
                raise
            except Exception as error:  # noqa: BLE001 - the turn answers with an error rather than dying
                logger.exception("Deep chat turn failed")
                final = state.model_copy(update={"routing_decision": "error"})
                final.messages = [*state.messages, AIMessage(content=_failure_text(error))]
            finally:
                end_grounding_capture(grounding)
        yield final

    async def _run(self, state: ConversationState, context: ChatTurnContext) -> AsyncIterator[EventBody]:
        config: RunnableConfig = {
            "configurable": {"thread_id": context.thread_id},
            "callbacks": [ToolStepCallback()],
        }
        sink = self.answer_sink(context)
        command: Any = {"messages": [_question(state)]}
        while command is not None:
            pending: list[Interrupt] = []
            run = self.graph.astream(command, config=config, context=context, stream_mode=STREAM_MODES, subgraphs=True)
            async with contextlib.aclosing(run) as chunks:
                async for namespace, mode, chunk in chunks:
                    if mode == "custom":
                        yield chunk
                    elif mode == "messages" and not namespace:
                        message, metadata = chunk
                        for body in sink.chunk(message, metadata):
                            yield body
                    elif mode == "updates" and not namespace and "__interrupt__" in chunk:
                        pending.extend(chunk["__interrupt__"])
            command = await self.interrupts.resume(pending, context) if pending else None
            if command is not None and not isinstance(command, Command):
                raise TypeError(f"An interrupt bridge resumes with a Command, not {type(command).__name__}")
        for body in sink.finish():
            yield body

    async def append_context_message(self, thread_id: str, text: str) -> None:
        if not thread_id or not text:
            return
        await self.graph.aupdate_state(thread_config(thread_id), {"messages": [HumanMessage(content=text)]})
        logger.info("Deep chat: ingested %d chars of context (thread %s)", len(text), thread_id)


@contextlib.contextmanager
def _turn_captures(turn: DeepTurn, conversation_id: str) -> Iterator[None]:
    prompt_link = begin_turn_prompt_link()
    stable_prefix = begin_stable_prefix(turn.static_prompt, session=conversation_id or None)
    _registry, registry_token = _bind_registry()
    turn_capture = begin_turn_capture()
    measurement_capture = begin_measurement_capture()
    lane_capture = begin_lane_capture()
    try:
        yield
    finally:
        end_lane_capture(lane_capture)
        end_measurement_capture(measurement_capture)
        end_turn_capture(turn_capture)
        end_stable_prefix(stable_prefix)
        end_turn_prompt_link(prompt_link)
        if registry_token is not None:
            reset_session_registry(registry_token)
