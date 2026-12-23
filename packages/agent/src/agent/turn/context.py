from __future__ import annotations

import asyncio
import functools
import logging
import uuid
from dataclasses import dataclass
from dataclasses import field
from dataclasses import replace
from typing import Any

from agent.auth import get_current_principal
from agent.common.bff_http import SignedEnvelope
from agent.common.knowledge_context import UNAVAILABLE
from agent.common.knowledge_context import KnowledgeContext
from agent.common.platform_lessons import LessonsResolution
from agent.common.platform_lessons import resolve_platform_lessons
from agent.common.turn_decision import current_turn_decision
from agent.common.turn_decision import decision_missing
from agent.knowledge.project_memory import LiveMemory
from agent.knowledge.project_memory import fetch_live_memory
from agent.knowledge.restricted_use import current_cross_project_turn
from agent.knowledge.restricted_use import current_restricted_use
from agent.knowledge.restricted_use import drew_on_other_projects
from agent.observability.base_knowledge_scores import missing_edition_count
from agent.observability.base_knowledge_scores import overdue_count
from agent.observability.langfuse_scores import RuntimeScore
from agent.observability.langfuse_scores import emit_scores
from agent.observability.langfuse_trace_attributes import record_lessons
from agent.observability.langfuse_trace_attributes import record_trace_metadata
from agent.project_context import RequestContext
from agent.project_context import get_user_message_id_from_context
from agent.stages import TurnFacts
from agent.stages.flags import TurnFlags
from agent.stages.flags import resolve_turn_flags
from agent.turn.context_client import ContextBlocks
from agent.turn.context_client import fetch_turn_context
from agent.turn.context_client import office_convention_lines
from agent.turn.context_client import personal_memory_lines
from agent.turn.context_parts import ContextParts
from agent.turn.context_parts import split_composite

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class TurnContext:
    project_context: str | None
    platform_lessons: str | None
    org_instructions: str | None
    stage_facts: TurnFacts
    project_memory: str | None = None
    office_memory: str | None = None
    recalled_memory: str | None = None
    proposal_decisions: str | None = None
    review_decisions: str | None = None
    folder_descriptions: str | None = None
    office_folder_descriptions: str | None = None
    office_standards: str | None = None
    unavailable: tuple[str, ...] = ()
    reference_projects: str | None = None
    workspace: str | None = None
    base_knowledge_labels: tuple[dict[str, object], ...] = ()
    knowledge_context: KnowledgeContext = UNAVAILABLE
    project_models: frozenset[str] | None = None
    tasks_allowed: bool = True
    licensed_text_allowed: bool = False
    restricted_scope: tuple[str, ...] = ()
    recorded_restricted: bool = False
    phase_facts: dict[str, float | str] = field(default_factory=dict)
    personal_memory: str | None = None
    temporary: bool = False

    @property
    def confined(self) -> bool:
        return bool(self.restricted_scope) or self.recorded_restricted


def thread_id_for_turn(conversation_id: str | None) -> str:
    if conversation_id:
        logger.info("Thread ID for checkpointing: %s", conversation_id)
        return conversation_id
    generated = str(uuid.uuid4())
    logger.info("No conversation-id header; generated thread ID: %s", generated)
    return generated


def turn_identity(request: RequestContext, conversation_id: str | None) -> dict[str, str | None]:
    return {
        "organization_id": request.organization_id,
        "user_id": request.user_id,
        "project_id": request.project_id,
        "conversation_id": conversation_id,
    }


def _claim(value: str | None) -> str | None:
    line = " ".join((value or "").split())
    return line or None


def user_info_for(request: RequestContext | None) -> dict[str, Any] | None:
    principal = get_current_principal()
    requester = (request.requester if request is not None else None) or {}
    token = (
        (_claim(principal.name), _claim(principal.email), _claim(principal.organization_name))
        if principal is not None
        else (None, None, None)
    )
    name, email, office = (
        token[0] or requester.get("name"),
        token[1] or requester.get("email"),
        token[2] or requester.get("organizationName"),
    )
    if principal is None and not (name or email or office):
        return None
    return {"name": name, "email": email, "office": office}


def signed_restricted_collections(request: RequestContext) -> list[str]:
    decision = current_turn_decision()
    if decision is None:
        return []
    use = current_restricted_use()
    signed = sorted(decision.restricted_collections)
    return signed if use is None else [name for name in signed if use.allows(name)]


def settle_restriction(context: TurnContext, request: RequestContext) -> TurnContext:
    use = current_restricted_use()
    drawable = tuple(signed_restricted_collections(request))
    recorded = bool(use is not None and use.confined) or drew_on_other_projects()
    if not drawable and not recorded:
        return context
    return replace(
        context,
        restricted_scope=drawable,
        recorded_restricted=recorded,
        tasks_allowed=False,
    )


async def _live_memory_digest(
    request: RequestContext,
    query_text: str,
    *,
    fallback: LiveMemory | None = None,
) -> LiveMemory | None:
    if not (request.project_id or request.organization_id):
        return fallback
    try:
        return await asyncio.to_thread(
            fetch_live_memory,
            project_id=request.project_id,
            organization_id=request.organization_id,
            query=query_text,
            user_id=request.user_id,
            restricted_collections=signed_restricted_collections(request),
        )
    except RuntimeError, OSError, ValueError:
        logger.warning("Live memory digest fetch failed; using connection-time digest", exc_info=True)
        return fallback


async def _bff_context_blocks(request: RequestContext, query_text: str, asked_on_computer: str | None) -> ContextBlocks:
    fetch = functools.partial(fetch_turn_context, request, query=query_text, asked_on_computer=asked_on_computer)
    if not signed_restricted_collections(request):
        return await asyncio.to_thread(fetch)
    blocks, live_digest = await asyncio.gather(
        asyncio.to_thread(fetch),
        _live_memory_digest(request, query_text, fallback=None),
    )
    if live_digest is None:
        return blocks
    ranked = split_composite(live_digest.digest)
    notes = ranked.notes or ranked.profile
    recalled = live_digest.recalled if live_digest.recalled_sent else notes
    return replace(blocks, project_memory=notes, recalled_memory=recalled)


async def _context_blocks(request: RequestContext, query_text: str, asked_on_computer: str | None) -> ContextBlocks:
    if request.context_transport == "bff":
        return await _bff_context_blocks(request, query_text, asked_on_computer)
    live = await _live_memory_digest(request, query_text, fallback=LiveMemory(request.project_memory))
    memory = split_composite(live.digest if live is not None else None)
    notes = memory.notes or memory.profile
    return ContextBlocks(
        request.project_context,
        notes,
        request.org_instructions,
        recalled_memory=notes,
        proposal_decisions=memory.proposal_decisions,
        review_decisions=memory.review_decisions,
        folder_descriptions=memory.folder_descriptions,
        office_folder_descriptions=memory.office_folder_descriptions,
    )


def _flags_without_organization() -> TurnFlags:
    decision = current_turn_decision()
    if decision is not None:
        return TurnFlags(enabled_stages=frozenset(), tasks_allowed=decision.tasks)
    if decision_missing():
        return TurnFlags(enabled_stages=frozenset(), tasks_allowed=False)
    return TurnFlags(enabled_stages=frozenset())


async def _turn_flags(request: RequestContext, resolve_stages: bool) -> TurnFlags:
    if not request.organization_id:
        return _flags_without_organization()
    flags = await resolve_turn_flags(
        organization_id=request.organization_id,
        memory_reflection_enabled=request.memory_reflection_enabled,
        project_id=request.project_id,
    )
    decision = current_turn_decision()
    if decision is not None:
        flags = replace(
            flags,
            tasks_allowed=flags.tasks_allowed and decision.tasks,
        )
    if resolve_stages:
        return flags
    return TurnFlags(
        enabled_stages=frozenset(),
        tasks_allowed=flags.tasks_allowed,
        licensed_text_allowed=flags.licensed_text_allowed,
    )


async def _platform_lessons(conversation_id: str | None) -> LessonsResolution:
    try:
        return await asyncio.to_thread(resolve_platform_lessons, conversation_id)
    except Exception:  # noqa: BLE001 - an advisory digest must never cost the turn
        logger.warning("Platform-lessons digest fetch failed; continuing without", exc_info=True)
        return LessonsResolution(digest=None, arm="off", failed=True)


def _signed_envelope(request: RequestContext) -> SignedEnvelope | None:
    if not request.envelope_header or not request.envelope_signature:
        return None
    return SignedEnvelope(header=request.envelope_header, signature=request.envelope_signature)


_UNAVAILABLE_VALUES: dict[str, tuple[str, ...]] = {
    "personalMemory": ("personal_memory",),
    "proposalDecisions": ("proposal_decisions",),
    "reviewDecisions": ("review_decisions",),
    "folderDescriptions": ("folder_descriptions", "office_folder_descriptions"),
    "baseKnowledge": ("office_standards",),
}


def unavailable_values(blocks: ContextBlocks, lessons: LessonsResolution) -> tuple[str, ...]:
    values = {value for name in blocks.unavailable for value in _UNAVAILABLE_VALUES.get(name, ())}
    if lessons.failed:
        values.add("platform_lessons")
    if blocks.knowledge_context.gate == UNAVAILABLE.gate:
        values.update({"building_law", "jurisdiction_note"})
    return tuple(sorted(values))


def _record_base_knowledge(blocks: ContextBlocks) -> None:
    if blocks.base_knowledge is None:
        return
    lines = blocks.base_knowledge.splitlines()
    record_trace_metadata(
        base_knowledge_entries=sum(1 for line in lines if line.startswith("- ")),
        base_knowledge_editions_missing=missing_edition_count(blocks.base_knowledge),
    )
    overdue = overdue_count(blocks.base_knowledge_labels)
    emit_scores([RuntimeScore("base-knowledge-overdue", overdue)], writer="turn-context")


def _record_context_facts(blocks: ContextBlocks) -> None:
    if blocks.workspace is not None:
        record_trace_metadata(office_conventions_lines=office_convention_lines(blocks.workspace))
    _record_base_knowledge(blocks)
    record_trace_metadata(
        personal_memory_lines=personal_memory_lines(blocks.personal_memory),
        temporary_conversation=blocks.temporary,
    )


def _context_parts(blocks: ContextBlocks) -> ContextParts:
    return ContextParts(
        notes=blocks.project_memory,
        proposal_decisions=blocks.proposal_decisions,
        review_decisions=blocks.review_decisions,
        folder_descriptions=blocks.folder_descriptions,
        office_folder_descriptions=blocks.office_folder_descriptions,
    )


async def _load_turn_context(
    request: RequestContext,
    *,
    conversation_id: str | None,
    query_text: str,
    resolve_stages: bool,
    asked_on_computer: str | None = None,
) -> TurnContext:
    lessons, blocks, turn_flags = await asyncio.gather(
        _platform_lessons(conversation_id),
        _context_blocks(request, query_text, asked_on_computer),
        _turn_flags(request, resolve_stages),
    )
    record_lessons(lessons.arm, lessons.lesson_ids)
    _record_context_facts(blocks)
    if blocks.drew_on_other_projects and (cross := current_cross_project_turn()) is not None:
        cross.drew_on_others = True
    return TurnContext(
        project_context=blocks.project_context,
        project_memory=blocks.standing_memory,
        office_memory=blocks.office_memory,
        recalled_memory=blocks.recalled_memory,
        proposal_decisions=blocks.proposal_decisions,
        review_decisions=blocks.review_decisions,
        folder_descriptions=blocks.folder_descriptions,
        office_folder_descriptions=blocks.office_folder_descriptions,
        office_standards=blocks.base_knowledge,
        unavailable=unavailable_values(blocks, lessons),
        platform_lessons=lessons.digest,
        org_instructions=blocks.org_instructions,
        reference_projects=blocks.reference_projects,
        workspace=blocks.workspace,
        base_knowledge_labels=blocks.base_knowledge_labels,
        knowledge_context=blocks.knowledge_context,
        project_models=blocks.project_models,
        phase_facts=blocks.timing,
        personal_memory=blocks.personal_memory,
        temporary=blocks.temporary,
        tasks_allowed=turn_flags.tasks_allowed,
        licensed_text_allowed=turn_flags.licensed_text_allowed,
        stage_facts=TurnFacts(
            conversation_id=conversation_id,
            ws_parent_id=get_user_message_id_from_context(),
            organization_id=request.organization_id,
            project_id=request.project_id,
            user_id=request.user_id,
            memory_digest=_context_parts(blocks).memory(),
            federal_state=request.federal_state,
            enabled_stages=turn_flags.enabled_stages,
            personal_memory=blocks.personal_memory,
            temporary=blocks.temporary,
            envelope=_signed_envelope(request),
        ),
    )


async def load_turn_context(
    request: RequestContext,
    *,
    conversation_id: str | None,
    query_text: str,
    resolve_stages: bool,
    asked_on_computer: str | None = None,
) -> TurnContext:
    try:
        return await _load_turn_context(
            request,
            conversation_id=conversation_id,
            query_text=query_text,
            resolve_stages=resolve_stages,
            asked_on_computer=asked_on_computer,
        )
    except Exception:  # noqa: BLE001 - only legacy requests can answer without context
        if request.context_transport == "bff":
            raise
        logger.warning("Project-context load failed; continuing without live context", exc_info=True)
        return TurnContext(
            project_context=None,
            platform_lessons=None,
            org_instructions=None,
            stage_facts=TurnFacts(),
        )
