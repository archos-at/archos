import logging
import re
from typing import Any

logger = logging.getLogger(__name__)

_STUB_MARKER = re.compile(r"\(unavailable\b", re.IGNORECASE)


def _extract_unavailable_reason(description: str) -> str:
    match = re.search(r"\(unavailable\s*[-:]\s*(.+?)\)", description, re.IGNORECASE)
    if match:
        return match.group(1).strip()
    match = re.search(r"(missing\s+\S+)", description, re.IGNORECASE)
    if match:
        return match.group(1).strip()
    return "missing or invalid API key"


def validate_tool_availability(
    tools: list[Any],
    research_type: str = "research",
    enable_logging: bool = True,
) -> tuple[bool, int, list[str]]:
    available_tools_count = 0
    unavailable_tools = []

    if enable_logging:
        logger.info("Checking %d tools for %s", len(tools), research_type)

    for tool in tools:
        tool_name = getattr(tool, "name", "").lower()
        tool_desc_original = getattr(tool, "description", "") or ""

        is_unavailable = bool(_STUB_MARKER.search(tool_desc_original))

        if is_unavailable:
            reason = _extract_unavailable_reason(tool_desc_original)
            if enable_logging:
                logger.info("Tool %s is unavailable: %s", tool_name, reason)
            unavailable_tools.append(f"{tool_name} ({reason})")
        else:
            available_tools_count += 1
            if enable_logging:
                logger.info("Found available tool: %s", tool_name)

    if enable_logging:
        logger.info(
            "Tool availability check: %d available tools out of %d",
            available_tools_count,
            len(tools),
        )

    return available_tools_count > 0, available_tools_count, unavailable_tools
