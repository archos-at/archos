from __future__ import annotations

import dataclasses
import uuid
from typing import TYPE_CHECKING
from typing import Any

from langchain_core.messages import ToolMessage

from agent.common.canned_replies import NO_RESPONSE_TEXT
from agent.common.turn_decision import current_turn_decision
from agent.common.wire_answer_gaps import FileNotRead
from agent.common.wire_v2 import InteractionRequestValue
from agent.common.wire_v2 import KeyedCard
from agent.common.wire_v2 import QuoteStamp
from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import TurnResult
from agent.common.wire_v2 import card_key
from agent.knowledge.project_memory import TurnMemoryNote
from agent.knowledge.restricted_use import drew_on_other_projects
from agent.memory.restriction import RestrictionEvidence
from agent.memory.restriction import restricted_digest_notes
from agent.memory.restriction import restriction_evidence
from agent.memory.shown_notes import ShownNotes
from agent.stages import TurnFacts
from agent.turn.refusals import refused_calls

if TYPE_CHECKING:
    from agent.core.models import ConversationState


def answer_message_id(conversation_id: str | None, turn_id: str | None) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"grid:assistant:{conversation_id}:{turn_id or 'default'}"))


def turn_answer_message_id(conversation_id: str | None) -> str:
    from agent.project_context import get_user_message_id_from_context

    return answer_message_id(conversation_id, get_user_message_id_from_context())


def answer_a_tool_works_for(conversation_id: str) -> str:
    """The answer the turn was decided for: a tool run for the workspace knows no message of the person."""
    decision = current_turn_decision()
    if decision is not None and decision.conversation_id == conversation_id and decision.answer_message_id:
        return decision.answer_message_id
    return turn_answer_message_id(conversation_id)


def answer_text(state: ConversationState) -> str:
    said = next((message for message in reversed(state.messages) if not isinstance(message, ToolMessage)), None)
    if said is None:
        return NO_RESPONSE_TEXT
    content = said.content
    return content if isinstance(content, str) else str(content)


def _shown_text(state: ConversationState, cards: list[dict[str, Any]]) -> str:
    text = answer_text(state)
    return text if text.strip() or cards else NO_RESPONSE_TEXT


def _pending_interaction(state: ConversationState) -> InteractionRequestValue | None:
    return InteractionRequestValue.model_validate(state.pending_interaction) if state.pending_interaction else None


def build_result(state: ConversationState, cards: list[dict[str, Any]], message_id: str) -> TurnResult:
    skills_activated = list(state.skills_activated or [])
    pending = _pending_interaction(state)
    return TurnResult(
        message_id=message_id,
        text=pending.text if pending is not None else _shown_text(state, cards),
        cards=[KeyedCard(key=card_key(card), card=card) for card in cards],
        sources=list(state.verified_sources or []),
        read_sources=list(state.read_sources or []),
        files_not_read=[FileNotRead.model_validate(file) for file in state.files_not_read or []],
        answer_meta=state.answer_meta or None,
        routing_decision=state.routing_decision,
        citations_removed=state.citations_removed or None,
        research_truncated=bool(state.research_truncated),
        skills_activated=skills_activated,
        skills_hidden=list(state.skills_hidden or []) if skills_activated else [],
        retrieval_ledger=list(state.retrieval_ledger or []),
        quote_stamps=[QuoteStamp.model_validate(stamp) for stamp in state.quote_stamps or []],
        lookup_found_nothing=bool(state.lookup_found_nothing),
        rests_on_records=bool(state.rests_on_records),
        confidence_pending=state.confidence_pending,
        reasoning_effort=state.reasoning_effort,
        pending_interaction=pending,
    )


def finished(result: TurnResult) -> RunFinishedBody:
    if result.pending_interaction is not None:
        return RunFinishedBody(outcome="awaiting_input", result=result)
    return RunFinishedBody(outcome="answered", result=result)


def _source_collections(sources: object) -> list[str]:
    collections: list[str] = []
    for source in sources or ():
        collection = source.get("collection") if isinstance(source, dict) else getattr(source, "collection", None)
        if isinstance(collection, str) and collection:
            collections.append(collection)
    return collections


def turn_restriction_evidence(
    state: ConversationState,
    *,
    registry_collections: tuple[str, ...] = (),
    listed_documents: tuple[Any, ...] = (),
    restricted_notes: tuple[str, ...] = (),
    earlier_notes: ShownNotes | None = None,
) -> RestrictionEvidence:
    earlier = earlier_notes or ShownNotes()
    return restriction_evidence(
        state.collection_scope,
        source_collections=[
            *_source_collections(state.verified_sources),
            *_source_collections(state.read_sources),
            *registry_collections,
        ],
        listed_documents=listed_documents or state.available_documents or (),
        restricted_notes=restricted_notes,
        earlier_notes=earlier.notes,
        always=earlier.overflowed,
    )


def post_answer_turn_facts(
    request_facts: TurnFacts,
    *,
    state: ConversationState,
    query_text: str,
    remembered_this_turn: tuple[str, ...] = (),
    noted_this_turn: tuple[TurnMemoryNote, ...] = (),
    registry_collections: tuple[str, ...] = (),
    listed_documents: tuple[Any, ...] = (),
    restricted_memory_writes: tuple[str, ...] = (),
    earlier_restricted_notes: ShownNotes | None = None,
) -> TurnFacts:
    return dataclasses.replace(
        request_facts,
        query=query_text,
        answer=answer_text(state),
        routing_decision=state.routing_decision,
        research_truncated=bool(state.research_truncated),
        refused_calls=refused_calls(state.messages),
        remembered_this_turn=remembered_this_turn,
        noted_this_turn=noted_this_turn,
        drew_on_other_projects=drew_on_other_projects(),
        restriction=turn_restriction_evidence(
            state,
            registry_collections=registry_collections,
            listed_documents=listed_documents,
            restricted_notes=(*restricted_digest_notes(request_facts.memory_digest), *restricted_memory_writes),
            earlier_notes=earlier_restricted_notes,
        ),
    )
