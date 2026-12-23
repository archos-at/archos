from __future__ import annotations

from typing import Annotated
from typing import Literal

from pydantic import Field

from agent.common.wire_model import WireModel as _Model

HEX_COLOR = r"^#[0-9a-fA-F]{6}$"


class InteractionOption(_Model):
    id: str = Field(min_length=1)
    label: str = Field(min_length=1)


class QuestionOption(_Model):
    label: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=300)
    colors: list[Annotated[str, Field(pattern=HEX_COLOR)]] = Field(default_factory=list, max_length=6)
    recommended: bool = Field(default=False, description="The one the agent would choose.")
    face: str | None = Field(default=None, max_length=64, description="The typeface family a look is set in.")


class Question(_Model):
    question: str = Field(min_length=1)
    header: str | None = Field(default=None, max_length=80)
    options: list[QuestionOption] = Field(default_factory=list, max_length=6)
    multi_select: bool = False
    takes_file: bool = False


class InteractionRequestValue(_Model):
    interaction_id: str = Field(min_length=1)
    input: Literal["text", "choice"]
    text: str
    options: list[InteractionOption] = Field(default_factory=list)
    questions: list[Question] = Field(default_factory=list, description="Answered together, in one text reply.")
    placeholder: str | None = None
    proposal_id: str | None = Field(
        default=None,
        description="The run waits for the person's decision on this proposal; the reply only says that they decided.",
    )
    expires_at: int = Field(ge=0, description="Epoch ms; 0: open until the next message (awaiting_input).")
