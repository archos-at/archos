from __future__ import annotations

from typing import Any

from agent.common.message_utils import content_to_text


def assistant_checkpoint(response: Any) -> str | None:
    text = " ".join(content_to_text(getattr(response, "content", "") or "").split())
    if not text or text.startswith("```"):
        return None
    return text
