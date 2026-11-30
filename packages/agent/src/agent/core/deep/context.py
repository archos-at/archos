from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field
from typing import Any

from agent.core.models.conversation import ConversationState


@dataclass(frozen=True)
class ChatTurnContext:
    conversation_id: str
    thread_id: str
    turn: ConversationState
    extras: dict[str, Any] = field(default_factory=dict)
