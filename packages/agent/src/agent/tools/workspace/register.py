from __future__ import annotations

import asyncio
import json
import logging
import re
from pathlib import Path
from typing import Any

from agent import project_context
from agent.common.action_outcome import ActionOutcome
from agent.common.action_rows import ActionRow
from agent.common.bff_http import SignedEnvelope
from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.turn_status import record_lane_hit
from agent.observability.langfuse_trace_attributes import add_trace_tag
from agent.observability.retrieval_trace import emit_step_span
from agent.turn.response import turn_answer_message_id
from nat.plugin_api import Builder
from nat.plugin_api import FunctionGroup
from nat.plugin_api import FunctionGroupBaseConfig
from nat.plugin_api import register_function_group

from ..execute.tool_data import WORKSPACE_ABOUT
from ..execute.tool_data import ToolData
from ..execute.tool_data import keep_tool_data
from .cards import PLAN_CHECK_CREATE_OPERATION
from .cards import REVISION_COMPARE_OPERATION
from .cards import emit_operation_proposal_card
from .cards import emit_plan_check_card
from .cards import emit_revision_compare_card
from .cards import proposal_from
from .client import WorkspaceError
from .client import call_tool_result
from .signed_links import structure_without_signed_links
from .signed_links import without_signed_links

logger = logging.getLogger(__name__)

FEATURE_TAG = "feature:workspace-mcp"

WORKSPACE_SHELF = "workspace"

SERVER_TOOLS = {
    "search": "search-operations",
    "describe": "describe-operation",
    "call": "call-operation",
    "report_missing": "report-missing-operation",
}


RATE_LIMITED = "Error: rate limited; nothing was changed. Call again in the next round, not in this one."

_ROUTE_RATE_LIMITED = re.compile(r"\(HTTP 429\b")

_NO_ENVELOPE = (
    "Error: this run carries no signed request context, so you cannot read or do anything in the "
    "workspace on a person's behalf. Do not retry."
)

META_TOOLS_PATH = Path(__file__).with_name("meta_tools.json")


def _local_names(text: str) -> str:
    for step, server_name in SERVER_TOOLS.items():
        text = re.sub(rf"(?<![\w-]){re.escape(server_name)}(?![\w-])", f"workspace__{step}", text)
    return text


def _descriptions() -> dict[str, str]:
    tools = json.loads(META_TOOLS_PATH.read_text(encoding="utf-8"))["tools"]
    return {step: _local_names(tools[server_name]["description"]) for step, server_name in SERVER_TOOLS.items()}


DESCRIPTIONS = _descriptions()


declare(
    ToolDeclaration(
        name="workspace",
        nat_type="workspace_tools",
        chat=True,
        evidence=NotASource(
            "the agent's own MCP server: finds and runs workspace operations as the asker, a write comes "
            "back as a proposal; its results are records of the office's own state, not passages a reader "
            "cites. They ground sentences through their own channel (common/workspace_records, ADR-0125), "
            "never the registry"
        ),
        corpus=None,
        status=None,
        step=None,
        writes_project_state=False,
        needs=frozenset({Needs.PERSON}),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.NO_COLLECTION_CONTENT,
            "returns workspace records and proposals, not passages; the BFF catalog owns the restricted-folder gate",
        ),
        members=(
            Member(name="search", status=None, step=None, writes_project_state=False, scripts=Scripts.IN_THE_RUN),
            Member(name="describe", status=None, step=None, writes_project_state=False, scripts=Scripts.IN_THE_RUN),
            Member(
                name="call",
                status="status.action.workspaceCall",
                step="workspace",
                writes_project_state=False,
                scripts=Scripts.IN_THE_RUN,
            ),
            Member(
                name="report_missing", status=None, step=None, writes_project_state=False, scripts=Scripts.NOT_CALLABLE
            ),
        ),
    )
)


class WorkspaceConfig(FunctionGroupBaseConfig, name="workspace_tools"): ...


def _envelope() -> SignedEnvelope | None:
    header, signature = project_context.get_request_envelope_from_context()
    if not header or not signature:
        return None
    return SignedEnvelope(header=header, signature=signature)


def _answer_message_id() -> str | None:
    conversation_id = project_context.get_conversation_id_from_context()
    return turn_answer_message_id(conversation_id) if conversation_id else None


def _observe(step: str, request: dict[str, Any], outcome: dict[str, Any]) -> None:
    add_trace_tag(FEATURE_TAG)
    emit_step_span(f"workspace.{step}", request, outcome)


async def run_workspace(step: str, arguments: dict[str, Any], outcome: ActionOutcome | None = None) -> str:
    outcome = outcome if outcome is not None else ActionOutcome()
    envelope = _envelope()
    if envelope is None:
        outcome.failed = True
        _observe(step, {"tool": SERVER_TOOLS[step]}, {"refused": "no_envelope"})
        return _NO_ENVELOPE
    try:
        result = await asyncio.to_thread(
            call_tool_result, SERVER_TOOLS[step], arguments, envelope, answer_message_id=_answer_message_id()
        )
    except WorkspaceError as exc:
        outcome.failed = True
        _observe(step, {"tool": SERVER_TOOLS[step]}, {"error": str(exc), "status": exc.status})
        if exc.status == 429:
            return RATE_LIMITED
        return (
            f"Error reaching the workspace: {exc}. Nothing was changed. Tell the person it did not work, and do "
            "not retry in the same answer."
        )
    text = result.text
    outcome.failed = result.is_error
    observed: dict[str, Any] = {"chars": len(text)}
    if result.is_error and _ROUTE_RATE_LIMITED.search(text):
        _observe(step, {"tool": SERVER_TOOLS[step], "operation": arguments.get("name")}, {"status": 429})
        return RATE_LIMITED
    if step == "call":
        text, observed["signed_links_withheld"] = without_signed_links(text)
        text = _show_proposal(result.structured, arguments, text, observed)
        if arguments.get("name") == REVISION_COMPARE_OPERATION:
            number = emit_revision_compare_card(result.structured, arguments.get("input"))
            observed["compare_card"] = number
            if number is not None:
                text = f"{text}\n\nThe person sees both pages side by side, the changes boxed: [[card:{number}]]."
        text = _show_plan_check(result, arguments, text, observed)
        _record_read(result, arguments, observed)
        handed = await _hand_over_read(result, arguments, observed)
        text = f"{text}\n\n{handed}" if handed else text
    _observe(step, {"tool": SERVER_TOOLS[step], "operation": arguments.get("name")}, observed)
    return text


def _show_plan_check(result: Any, arguments: dict[str, Any], text: str, observed: dict[str, Any]) -> str:
    if arguments.get("name") != PLAN_CHECK_CREATE_OPERATION or result.is_error:
        return text
    number = emit_plan_check_card(result.structured)
    observed["plan_check_card"] = number
    if number is None:
        return text
    return (
        f"{text}\n\nThe person sees the check plan with Start, Change and Discard: [[card:{number}]]. "
        "It runs only once they press Start."
    )


async def _hand_over_read(result: Any, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    structured = result.structured
    operation = str(arguments.get("name") or "").strip()
    if "proposed" in outcome or result.is_error or not structured or not operation:
        return ""
    return await keep_tool_data(
        ToolData(
            tool="workspace",
            operation=operation,
            about=WORKSPACE_ABOUT.get(operation, operation),
            content=structure_without_signed_links(structured),
            provenance="As the workspace answered the operation for the signed-in person; nothing was computed.",
        )
    )


def _record_read(result: Any, arguments: dict[str, Any], outcome: dict[str, Any]) -> None:
    if "proposed" in outcome or result.is_error:
        return
    operation = str(arguments.get("name") or "").strip()
    if operation:
        record_lane_hit(operation, shelf=WORKSPACE_SHELF)


_PROPOSED_WITHOUT_CARD = " The card could not be shown in this run; the proposal waits in the person's inbox."


def _show_proposal(
    structured: dict[str, Any] | None, arguments: dict[str, Any], text: str, outcome: dict[str, Any]
) -> str:
    proposal = proposal_from(structured)
    if proposal is None:
        return text
    shown = emit_operation_proposal_card(proposal, arguments.get("input"))
    outcome.update({"proposed": proposal.operation, "card": shown})
    text = f"{text} Proposal {proposal.proposal_id}: {proposal.summary.rstrip('.')}."
    return text if shown else text + _PROPOSED_WITHOUT_CARD


async def read_operation(name: str, input: dict[str, Any]) -> dict[str, Any] | None:  # noqa: A002 - the server's own argument name
    envelope = _envelope()
    if envelope is None:
        _observe("call", {"tool": SERVER_TOOLS["call"], "operation": name}, {"refused": "no_envelope"})
        return None
    try:
        result = await asyncio.to_thread(
            call_tool_result,
            SERVER_TOOLS["call"],
            {"name": name, "input": input},
            envelope,
            answer_message_id=_answer_message_id(),
        )
    except WorkspaceError as exc:
        _observe("call", {"tool": SERVER_TOOLS["call"], "operation": name}, {"error": str(exc), "status": exc.status})
        return None
    _observe(
        "call",
        {"tool": SERVER_TOOLS["call"], "operation": name},
        {"chars": len(result.text), "structured": result.structured is not None},
    )
    return result.structured


async def run_search(query: str, domain: str = "", limit: int = 10) -> str:
    arguments: dict[str, Any] = {"query": query, "limit": limit}
    if (domain or "").strip():
        arguments["domain"] = domain.strip()
    return await run_workspace("search", arguments)


async def run_describe(name: str) -> str:
    return await run_workspace("describe", {"name": name})


async def run_call(name: str, input: dict[str, Any] | None = None) -> str:  # noqa: A002 - the server's own argument name
    outcome = ActionOutcome()
    row = ActionRow("workspace", target=name)
    try:
        result = await run_workspace("call", {"name": name, "input": input or {}}, outcome)
    except BaseException:
        row.finish("error")
        raise
    outcome.settle(row)
    return result


async def run_report_missing(description: str) -> str:
    return await run_workspace("report_missing", {"description": description})


@register_function_group(config_type=WorkspaceConfig)
async def workspace_tools(config: WorkspaceConfig, _builder: Builder):
    group = FunctionGroup(config=config)
    for name, fn in (
        ("search", run_search),
        ("describe", run_describe),
        ("call", run_call),
        ("report_missing", run_report_missing),
    ):
        group.add_function(name, fn, description=DESCRIPTIONS[name])
    yield group
