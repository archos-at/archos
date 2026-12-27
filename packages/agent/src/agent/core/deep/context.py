from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field
from typing import Any

from langgraph.runtime import get_runtime

from agent.core.models.conversation import ConversationState


@dataclass(frozen=True)
class ChatTurnContext:
    conversation_id: str
    thread_id: str
    turn: ConversationState
    extras: dict[str, Any] = field(default_factory=dict)


def current_turn_context() -> ChatTurnContext | None:
    try:
        context = getattr(get_runtime(), "context", None)
    except RuntimeError, KeyError:
        return None
    return context if isinstance(context, ChatTurnContext) else None
