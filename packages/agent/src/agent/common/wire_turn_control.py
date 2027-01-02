from __future__ import annotations

from typing import Literal

from pydantic import Field

from agent.common.focus_region import FocusRegion
from agent.common.wire_model import WIRE_VERSION
from agent.common.wire_model import WireModel as _Model

STEER_SUBAGENT_FIELD = "steer.subagent_run_id"
STOP_SUBAGENT_FIELD = "cancel_turn.subagent_run_id"


class ClientMessageBase(_Model):
    v: Literal[2] = WIRE_VERSION
    conversation_id: str = Field(min_length=1)


class ShownAnswer(_Model):
    seq: int = Field(ge=0, description="The last seq of the turn the client had folded when Stop was pressed.")
    chars: int = Field(ge=0, description="How many characters of that text were on screen, in code points.")


class CancelTurn(ClientMessageBase):
    type: Literal["cancel_turn"] = "cancel_turn"
    turn_id: str = Field(min_length=1)
    shown: ShownAnswer | None = Field(
        default=None,
        description=(
            "What the asker saw: the stopped answer is cut to it. Sent only to a server whose hello "
            "accepts 'cancel_turn.shown'."
        ),
    )
    subagent_run_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        description=(
            "Stop only this subagent; the turn goes on without its report. Sent only to a server whose hello "
            "accepts 'cancel_turn.subagent_run_id'."
        ),
    )


MAX_STEER_CHARS = 2000


class Steer(ClientMessageBase):
    type: Literal["steer"] = "steer"
    turn_id: str = Field(min_length=1, description="The running turn (Codex's expectedTurnId).")
    steer_id: str = Field(min_length=1, max_length=128, description="Idempotency key and ack correlation.")
    text: str = Field(min_length=1, max_length=MAX_STEER_CHARS)
    focus_region: FocusRegion | None = Field(
        default=None, description="A place drawn on the document while the agent works: what the note is about."
    )
    subagent_run_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        description=(
            "The subagent the note is for. Sent only to a server whose hello accepts 'steer.subagent_run_id'."
        ),
    )


class WithdrawSteer(ClientMessageBase):
    type: Literal["withdraw_steer"] = "withdraw_steer"
    turn_id: str = Field(min_length=1)
    steer_id: str = Field(
        min_length=1,
        max_length=128,
        description="The note to take back. One that has not arrived yet is refused when it does.",
    )
