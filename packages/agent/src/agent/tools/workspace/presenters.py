from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from agent.common.turn_status import record_lane_hit

from ..execute.tool_data import WORKSPACE_ABOUT
from ..execute.tool_data import ToolData
from ..execute.tool_data import keep_tool_data
from .cards import REVISION_COMPARE_OPERATION
from .cards import emit_operation_proposal_card
from .cards import emit_revision_compare_card
from .cards import proposal_from
from .client import ToolResult

WORKSPACE_SHELF = "workspace"

_PROPOSED_WITHOUT_CARD = " The card could not be shown in this run; the proposal waits in the person's inbox."

Prepare = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]
Present = Callable[[ToolResult, dict[str, Any], dict[str, Any]], Awaitable[str]]
ShowCard = Callable[[ToolResult, dict[str, Any], str, dict[str, Any]], str]


@dataclass(frozen=True)
class Presenter:
    prepare: Prepare
    present: Present


async def _as_asked(arguments: dict[str, Any]) -> dict[str, Any]:
    return arguments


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


def _record_read(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> None:
    if "proposed" in outcome or result.is_error:
        return
    operation = str(arguments.get("name") or "").strip()
    if operation:
        record_lane_hit(operation, shelf=WORKSPACE_SHELF)


async def _hand_over_read(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    structured = result.structured
    operation = str(arguments.get("name") or "").strip()
    if "proposed" in outcome or result.is_error or not structured or not operation:
        return ""
    return await keep_tool_data(
        ToolData(
            tool="workspace",
            operation=operation,
            about=WORKSPACE_ABOUT.get(operation, operation),
            content=structured,
            provenance="As the workspace answered the operation for the signed-in person; nothing was computed.",
        )
    )


def _no_card(_result: ToolResult, _arguments: dict[str, Any], text: str, _outcome: dict[str, Any]) -> str:
    return text


def _comparison_card(result: ToolResult, arguments: dict[str, Any], text: str, outcome: dict[str, Any]) -> str:
    number = emit_revision_compare_card(result.structured, arguments.get("input"))
    outcome["compare_card"] = number
    if number is None:
        return text
    return f"{text}\n\nThe person sees both pages side by side, the changes boxed: [[card:{number}]]."


def _presenting(show_card: ShowCard) -> Present:
    async def present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
        text = _show_proposal(result.structured, arguments, result.text, outcome)
        text = show_card(result, arguments, text, outcome)
        _record_read(result, arguments, outcome)
        handed = await _hand_over_read(result, arguments, outcome)
        return f"{text}\n\n{handed}" if handed else text

    return present


DEFAULT = Presenter(prepare=_as_asked, present=_presenting(_no_card))

PRESENTERS: dict[str, Presenter] = {
    REVISION_COMPARE_OPERATION: Presenter(prepare=_as_asked, present=_presenting(_comparison_card)),
}


def presenter_for(operation: str) -> Presenter:
    return PRESENTERS.get(operation, DEFAULT)
