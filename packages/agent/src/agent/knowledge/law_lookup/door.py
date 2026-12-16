from __future__ import annotations

from typing import TYPE_CHECKING
from typing import Any

from agent.common.action_rows import ActionRow
from agent.common.door_sources import hits_from_door_sources
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import adopt_grounding_block
from agent.common.tool_calls import CONCLUSION_ARG
from agent.common.tool_calls import CONCLUSION_DESCRIPTION
from agent.common.tool_calls import LEGAL_DATABASE
from agent.common.tool_declaration import Source
from agent.knowledge.law_lookup.render import lanes_for_hits

if TYPE_CHECKING:
    from agent.tools.workspace.client import ToolResult

LAW_LOOKUP_OPERATION = "law-lookup"

LAW_LOOKUP_TOOL = "law_lookup"

EVIDENCE = Source(source=LEGAL_DATABASE)

HITS_KEY = "hits"


def with_conclusion(schema: dict[str, Any]) -> dict[str, Any]:
    conclusion = {"type": "string", "default": "", "description": CONCLUSION_DESCRIPTION}
    return {**schema, "properties": {**(schema.get("properties") or {}), CONCLUSION_ARG: conclusion}}


async def without_conclusion(arguments: dict[str, Any]) -> dict[str, Any]:
    given = arguments.get("input")
    if not isinstance(given, dict):
        return arguments
    return {**arguments, "input": {key: value for key, value in given.items() if key != CONCLUSION_ARG}}


def law_row(call_input: dict[str, Any]) -> ActionRow:
    return ActionRow(
        "law",
        query=str(call_input.get("question") or "").strip(),
        target=str(call_input.get("instrument") or "").strip(),
    )


async def present(result: ToolResult, _arguments: dict[str, Any], observed: dict[str, Any]) -> str:
    if result.is_error:
        return result.text
    hits = hits_from_door_sources(result.structured)
    observed[HITS_KEY] = len(hits)
    if hits:
        adopt_grounding_block(
            GroundingBlock(
                preamble="",
                degraded_banner="",
                hits=hits,
                lanes=lanes_for_hits(hits),
                tool=LAW_LOOKUP_TOOL,
            ),
            result.text,
        )
    return result.text
