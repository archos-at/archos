from __future__ import annotations

from pydantic import Field

from agent.common.wire_model import WireModel

MAX_PASSAGE_CHARS = 2000
FOCUS_PASSAGE_FIELD = "user_message.focus_passage"
FOCUS_PASSAGE_ABOUT = (
    "A passage of the conversation's text document that the person selected: the turn answers about it. A "
    "question with a focus_region or a focus_element is about that, and its focus_passage is ignored. Sent only "
    f"to a server whose hello accepts '{FOCUS_PASSAGE_FIELD}'."
)


class FocusPassage(WireModel):
    text: str = Field(
        min_length=1, max_length=MAX_PASSAGE_CHARS, description="The passage as the person selected it on screen."
    )
