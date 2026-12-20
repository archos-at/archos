from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from agent.common.message_utils import content_to_text
from agent.common.tool_calls import fetch_signature


def repeat_fetches(calls: Sequence[Any], executed: Sequence[str]) -> list[Any]:
    seen = set(executed or ())
    repeats: list[Any] = []
    for call in calls:
        signature = fetch_signature(call)
        if signature is None:
            continue
        if signature in seen:
            repeats.append(call)
            continue
        seen.add(signature)
    return repeats


def assistant_checkpoint(response: Any) -> str | None:
    text = " ".join(content_to_text(getattr(response, "content", "") or "").split())
    if not text or text.startswith("```"):
        return None
    return text
