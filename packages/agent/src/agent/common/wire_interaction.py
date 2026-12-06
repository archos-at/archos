from __future__ import annotations

from typing import Literal

from pydantic import Field

from agent.common.wire_model import WireModel as _Model


class InteractionOption(_Model):
    id: str = Field(min_length=1)
    label: str = Field(min_length=1)


class InteractionRequestValue(_Model):
    interaction_id: str = Field(min_length=1)
    input: Literal["text", "choice"]
    text: str
    options: list[InteractionOption] = Field(default_factory=list)
    placeholder: str | None = None
    expires_at: int = Field(ge=0, description="Epoch ms; 0: open until the next message (awaiting_input).")
