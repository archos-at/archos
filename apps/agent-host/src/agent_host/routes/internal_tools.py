from __future__ import annotations

import logging
import os
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict
from typing import Any
from typing import Literal

from fastapi import APIRouter
from fastapi import HTTPException
from fastapi import Request
from pydantic import BaseModel
from pydantic import Field
from pydantic import ValidationError
from pydantic_core import to_jsonable_python

from agent.common.backend_tools import is_backend_read_tool
from agent.common.backend_tools import reading_only
from agent.common.door_sources import SOURCES_KEY
from agent.common.door_sources import door_sources
from agent.common.edition_bindings import MAX_EDITIONS
from agent.common.edition_bindings import parse_editions
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import capturing_grounding_blocks
from agent.common.grounding_block import get_grounding_block
from agent.common.knowledge_context import door_editions
from agent.common.passage_excerpts import printing_excerpts
from agent.common.turn_decision import DECISION_HEADER
from agent.common.turn_decision import SIGNATURE_HEADER
from agent.common.turn_decision import TurnDecision
from agent.common.turn_decision import bind_turn_decision
from agent.common.turn_decision import reset_turn_decision
from agent.common.turn_decision import verify_decision
from agent.common.turn_file_kinds import stating
from agent.knowledge.restricted_use import bind_restricted_use
from agent.knowledge.restricted_use import reset_restricted_use
from agent.knowledge.restricted_use import restricted_use_from_decision
from agent.observability import direct_trace
from agent.observability import step_trace
from agent.project_context import ORGANIZATION_ID_HEADER
from agent.project_context import PROJECT_ID_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
from agent.project_context import USER_ID_HEADER
from agent.project_context import RequestContext
from agent.tools.door_records import recording_door_records

from ..jobs.access import JOB_ENVELOPE_MAX_AGE_MS
from .builder_state import get_active_builder
from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)

DOOR_LOOKS_PER_CALL = 1

LOOK_BUDGET_KEY = "look_budget"
REFUSED = "Error: "

GROUNDING_KEY = "grounding"

INTERNAL_TOOL_PATH = "/v1/internal/tools/{name}"

TOOL_TRACE_NAME = "backend-tool-call"


class LooksSpentIn(BaseModel):
    looks: int = Field(default=0, ge=0, le=100)
    pages: int = Field(default=0, ge=0, le=100)
    sheets: int = Field(default=0, ge=0, le=100)
    regions: int = Field(default=0, ge=0, le=100)
    period: Literal["turn", "five_minutes"] = "turn"


class ToolCall(BaseModel):
    arguments: dict[str, Any] = Field(default_factory=dict)
    stated_kinds: list[str] = Field(default_factory=list, max_length=8)
    door_operation: str | None = Field(default=None, max_length=80)
    knowledge_editions: list[dict[str, Any]] = Field(default_factory=list, max_length=MAX_EDITIONS)
    knowledge_context: dict[str, Any] | None = None
    look_budget: LooksSpentIn | None = None
    licensed_text: bool = False
    excerpts: int | None = None


def _verified_context(request: Request) -> RequestContext:
    secret = os.environ.get("INTERNAL_API_TOKEN")
    context = RequestContext.from_envelope(
        request.headers.get(REQUEST_CONTEXT_ENVELOPE_HEADER),
        request.headers.get(REQUEST_CONTEXT_ENVELOPE_SIG_HEADER),
        secret,
    )
    fresh = (
        context is not None
        and context.issued_at is not None
        and abs(int(time.time() * 1000) - context.issued_at) <= JOB_ENVELOPE_MAX_AGE_MS
    )
    if not secret or context is None or not fresh or not context.user_id or not context.organization_id:
        raise HTTPException(
            status_code=403,
            detail={"error": "context_envelope_required", "detail": "a signed, current request-context envelope"},
        )
    return context


@contextmanager
def _turn_headers(request: Request, context: RequestContext) -> Iterator[None]:
    from starlette.datastructures import Headers

    from nat.plugin_api import ContextState
    from nat.runtime.user_metadata import RequestAttributes

    headers = {
        REQUEST_CONTEXT_ENVELOPE_HEADER: request.headers[REQUEST_CONTEXT_ENVELOPE_HEADER],
        REQUEST_CONTEXT_ENVELOPE_SIG_HEADER: request.headers.get(REQUEST_CONTEXT_ENVELOPE_SIG_HEADER, ""),
        ORGANIZATION_ID_HEADER: context.organization_id or "",
        USER_ID_HEADER: context.user_id or "",
    }
    if context.project_id:
        headers[PROJECT_ID_HEADER] = context.project_id
    attributes = RequestAttributes()
    attributes._request.headers = Headers(headers={name: value for name, value in headers.items() if value})
    state = ContextState.get()
    metadata = state.metadata.set(attributes)
    conversation = state.conversation_id.set(context.conversation_id)
    try:
        yield
    finally:
        state.conversation_id.reset(conversation)
        state.metadata.reset(metadata)


def _forwarded_decision(request: Request, context: RequestContext) -> TurnDecision | None:
    header, signature = request.headers.get(DECISION_HEADER), request.headers.get(SIGNATURE_HEADER)
    if not header and not signature:
        return None
    decision = verify_decision(header, signature, os.environ.get("INTERNAL_API_TOKEN"))
    if (
        decision is None
        or decision.user_id != context.user_id
        or decision.organization_id != context.organization_id
        or (context.conversation_id is not None and decision.conversation_id != context.conversation_id)
    ):
        raise HTTPException(
            status_code=403,
            detail={"error": "turn_decision_invalid", "detail": "a signed, current decision for this envelope's turn"},
        )
    return decision


@contextmanager
def _turn_decision(decision: TurnDecision | None, context: RequestContext) -> Iterator[None]:
    if decision is None:
        yield
        return
    bound = bind_turn_decision(decision)
    use = bind_restricted_use(
        restricted_use_from_decision(decision, context, answer_message_id=decision.answer_message_id)
    )
    try:
        yield
    finally:
        reset_restricted_use(use)
        reset_turn_decision(bound)


@contextmanager
def _metered_call(spent: LooksSpentIn | None) -> Iterator[None]:
    from agent.common.cost_tracking import track_llm_costs
    from agent.common.image_view_budget import LooksSpent
    from agent.common.image_view_budget import begin_image_view_budget
    from agent.common.image_view_budget import end_image_view_budget

    if spent is None:
        token = begin_image_view_budget(limit=DOOR_LOOKS_PER_CALL, of_a_turn=False)
    else:
        token = begin_image_view_budget(spent=LooksSpent(**spent.model_dump(exclude={"period"})), period=spent.period)
    try:
        with track_llm_costs():
            yield
    finally:
        end_image_view_budget(token)


def _looks_spent(spent: LooksSpentIn | None) -> dict[str, Any]:
    from agent.common.image_view_budget import looks_left
    from agent.common.image_view_budget import looks_spent

    now = looks_spent() if spent is not None else None
    return {LOOK_BUDGET_KEY: {**asdict(now), **(looks_left() or {})}} if now is not None else {}


def look_budget_metadata(answer: dict[str, Any]) -> dict[str, str | int]:
    budget = answer.get(LOOK_BUDGET_KEY)
    if not isinstance(budget, dict):
        return {}
    keys = {
        "period": "look_period",
        "looks": "looks_used",
        "looks_left": "looks_left",
        "pages": "whole_pages_used",
        "pages_left": "whole_pages_left",
        "sheets": "contact_sheets_used",
        "sheets_left": "contact_sheets_left",
        "regions": "regions_viewed",
    }
    return {name: budget[key] for key, name in keys.items() if isinstance(budget.get(key), str | int)}


@contextmanager
def _stated(kinds: list[str]) -> Iterator[None]:
    if not kinds:
        yield
        return
    with stating(frozenset(kinds)):
        yield


@contextmanager
def _knowing(knowledge_context: dict[str, Any] | None) -> Iterator[None]:
    if knowledge_context is None:
        yield
        return
    from agent.common.knowledge_context import get_turn_knowledge_context
    from agent.common.knowledge_context import parse_knowledge_context
    from agent.common.knowledge_context import set_turn_knowledge_context

    before = get_turn_knowledge_context()
    set_turn_knowledge_context(parse_knowledge_context(knowledge_context))
    try:
        yield
    finally:
        set_turn_knowledge_context(before)


@contextmanager
def _licensed(call: ToolCall, decision: TurnDecision | None) -> Iterator[None]:
    from agent.common.licensed_text import begin_licensed_capture
    from agent.common.licensed_text import end_licensed_capture

    if not (call.licensed_text and decision is not None and decision.licensed_text):
        yield
        return
    token = begin_licensed_capture(text_allowed=True)
    try:
        yield
    finally:
        end_licensed_capture(token)


def _grounding(result: Any) -> dict[str, Any]:
    block = get_grounding_block(result) if isinstance(result, str) else None
    if block is None:
        return {}
    framing = {
        "preamble": block.preamble,
        "degradedBanner": block.degraded_banner,
        "trailer": block.trailer,
        "coverageGap": block.coverage_gap,
    }
    return {GROUNDING_KEY: {key: value for key, value in framing.items() if value}}


def _sources(result: Any, noted: list[GroundingHit]) -> list[dict[str, Any]]:
    from agent.common.licensed_text import current_capture

    block = get_grounding_block(result) if isinstance(result, str) else None
    hits = block.hits if block is not None else [] if isinstance(result, str) else noted
    capture = current_capture()
    licensed = capture is not None and capture.text_allowed
    return door_sources(hits, licensed_text=licensed)


def _wire(result: Any) -> Any:
    if isinstance(result, str):
        return result
    return to_jsonable_python(result, fallback=str)


def add_internal_tool_routes(router: APIRouter) -> None:

    @router.post(
        INTERNAL_TOOL_PATH,
        tags=["internal"],
        summary="Run one of the agent's read tools for the person the envelope names (internal)",
    )
    async def run_tool(name: str, call: ToolCall, request: Request) -> dict[str, Any]:
        _require_internal_token(request)
        if not is_backend_read_tool(name):
            raise HTTPException(status_code=404, detail={"error": "unknown_tool", "tool": name})
        with (
            direct_trace.continued_from(request.headers.get("traceparent")),
            step_trace.observed_step(
                f"tool.{name}",
                trace_name=TOOL_TRACE_NAME,
                metadata={
                    "tool": name,
                    "operation": call.door_operation or "unknown",
                    "value": call.door_operation or "unknown",
                },
            ) as step,
        ):
            try:
                answer = await _run_tool(name, call, request)
            except HTTPException as exc:
                _refused(step, exc)
                raise
            step.noted(look_budget_metadata(answer))
            if name == "law_lookup":
                step.recorded(input=call.arguments, output=_law_lookup_outcome(answer))
            if name == "read_passage" and _record_read_passage(step, call, answer):
                return answer
            if name == "look" and _record_look(step, call, answer):
                return answer
            step.outcome("answered")
            return answer


def _law_lookup_outcome(answer: dict[str, Any]) -> dict[str, Any]:
    sources = [source for source in answer.get(SOURCES_KEY) or [] if isinstance(source, dict)]
    laws = list(dict.fromkeys(str(source["title"]) for source in sources if source.get("title")))
    outcome: dict[str, Any] = {"hits": len(sources), "laws": laws[:10]}
    text = answer.get("result")
    if not sources and isinstance(text, str):
        outcome["miss"] = text.strip().splitlines()[0][:300] if text.strip() else ""
    return outcome


def _record_read_passage(step: step_trace.StepRecorder, call: ToolCall, answer: dict[str, Any]) -> bool:
    outcome = _read_passage_outcome(answer)
    step.recorded(input=call.arguments, output=outcome)
    if "miss" not in outcome:
        return False
    step.outcome("no_passage", level="WARNING", message=outcome["miss"])
    return True


def _record_look(step: step_trace.StepRecorder, call: ToolCall, answer: dict[str, Any]) -> bool:
    said = answer.get("result")
    if not isinstance(said, str):
        return False
    step.recorded(input=call.arguments, output={"miss": said[:300]})
    step.outcome("not_shown", level="WARNING", message=said[:300])
    return True


def _read_passage_outcome(answer: dict[str, Any]) -> dict[str, Any]:
    sources = [source for source in answer.get(SOURCES_KEY) or [] if isinstance(source, dict)]
    outcome: dict[str, Any] = {"hits": len(sources)}
    text = answer.get("result")
    if not sources and isinstance(text, str):
        outcome["miss"] = text.strip().splitlines()[0][:300] if text.strip() else ""
    return outcome


def _refused(step: step_trace.StepRecorder, exc: HTTPException) -> None:
    code = exc.detail.get("error") if isinstance(exc.detail, dict) else None
    message = f"HTTP {exc.status_code}" + (f" {code}" if isinstance(code, str) else "")
    if exc.status_code >= 500:
        step.outcome("failed", level="ERROR", message=message)
    else:
        step.outcome("refused", level="WARNING", message=message)


async def _run_tool(name: str, call: ToolCall, request: Request) -> dict[str, Any]:
    context = _verified_context(request)
    decision = _forwarded_decision(request, context)

    builder = get_active_builder()
    if builder is None:
        raise HTTPException(status_code=503, detail={"error": "workflow_not_ready"})
    try:
        function = await builder.get_function(name)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail={"error": "tool_not_configured", "tool": name}) from exc
    try:
        arguments = function.input_schema.model_validate(call.arguments)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail={"error": "invalid_arguments", "tool": name, "issues": exc.errors(include_input=False)},
        ) from exc

    with (
        _turn_headers(request, context),
        _turn_decision(decision, context),
        _stated(call.stated_kinds),
        _knowing(call.knowledge_context),
        _licensed(call, decision),
        _metered_call(call.look_budget),
        reading_only(),
        printing_excerpts(call.excerpts),
        door_editions(parse_editions(call.knowledge_editions)),
        capturing_grounding_blocks(),
        recording_door_records() as recorded,
    ):
        try:
            result = await function.ainvoke(arguments)
        except Exception as exc:
            logger.exception("Read tool %s failed for user %s", name, context.user_id)
            raise HTTPException(status_code=502, detail={"error": "tool_failed", "tool": name}) from exc
        sources = _sources(result, recorded.facts.hits)
        if not sources and isinstance(result, str) and result.startswith(REFUSED):
            raise HTTPException(status_code=422, detail=result.removeprefix(REFUSED))
        records = recorded.records()
        spent = _looks_spent(call.look_budget)
        grounding = _grounding(result)
    return {"tool": name, "result": _wire(result), SOURCES_KEY: sources, **records, **spent, **grounding}
