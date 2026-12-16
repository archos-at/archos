from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from typing import TYPE_CHECKING
from typing import Any

from agent.common.door_sources import hits_from_door_sources
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import adopt_grounding_block
from agent.common.licensed_text import current_capture
from agent.common.licensed_text import mark_licensed_turn
from agent.common.tool_declaration import Source
from agent.knowledge.law_lookup.render import lanes_for_hits
from agent.tools import door_records

if TYPE_CHECKING:
    from agent.tools.workspace.client import ToolResult

KNOWLEDGE_SEARCH_OPERATION = "knowledge-search"

KNOWLEDGE_SEARCH_TOOL = "knowledge_search"

EVIDENCE = Source(source="knowledge_layer")

EXCERPTS_ARG = "excerpts"

EVERY_EXCERPT = 50

GROUNDING_KEY = "grounding"


async def with_every_excerpt(arguments: dict[str, Any]) -> dict[str, Any]:
    given = arguments.get("input")
    if not isinstance(given, dict) or given.get(EXCERPTS_ARG) is not None:
        return arguments
    return {**arguments, "input": {**given, EXCERPTS_ARG: EVERY_EXCERPT}}


def _file_licensed(hits: tuple[GroundingHit, ...]) -> None:
    capture = current_capture()
    if capture is None or not capture.text_allowed:
        return
    for hit in hits:
        terms = hit.licence
        if terms is None or not terms.licensed or not terms.ai_processing or hit.body_truncated or not hit.body:
            continue
        if not capture.read_any:
            mark_licensed_turn()
        capture.file(hit.body, terms.quote_max_chars)


def _framing(structured: dict[str, Any]) -> dict[str, str]:
    framing = structured.get(GROUNDING_KEY)
    if not isinstance(framing, dict):
        return {}
    return {key: value for key, value in framing.items() if isinstance(value, str)}


Present = Callable[["ToolResult", dict[str, Any], dict[str, Any]], Awaitable[str]]


def presenting_grounded(tool_of: Callable[[dict[str, Any]], str]) -> Present:
    async def present(result: ToolResult, arguments: dict[str, Any], observed: dict[str, Any]) -> str:
        if result.is_error:
            return result.text
        structured = result.structured or {}
        hits = hits_from_door_sources(structured)
        framing = _framing(structured)
        _file_licensed(hits)
        if hits or framing.get("coverageGap"):
            adopt_grounding_block(
                GroundingBlock(
                    preamble=framing.get("preamble", ""),
                    degraded_banner=framing.get("degradedBanner", ""),
                    hits=hits,
                    lanes=lanes_for_hits(hits),
                    tool=tool_of(arguments),
                    trailer=framing.get("trailer", ""),
                    coverage_gap=framing.get("coverageGap"),
                ),
                result.text,
            )
        observed["hits"] = len(hits)
        return await door_records.present(result, arguments, observed)

    return present


present = presenting_grounded(lambda _arguments: KNOWLEDGE_SEARCH_TOOL)
