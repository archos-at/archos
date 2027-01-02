from __future__ import annotations

from typing import Literal

from pydantic import Field

from agent.common.wire_model import CustomBody as _CustomBody
from agent.common.wire_model import WireModel as _Model


class SteerReceivedValue(_Model):
    steer_id: str = Field(min_length=1, max_length=128)
    text: str = Field(min_length=1)
    subagent_run_id: str | None = Field(default=None, description="The subagent the note was written to.")


class SteerAppliedValue(_Model):
    steer_id: str = Field(min_length=1, max_length=128)
    round: int = Field(ge=1)


class SteerWithdrawnValue(_Model):
    steer_id: str = Field(min_length=1, max_length=128)


class SteerReceivedBody(_CustomBody):
    name: Literal["steer_received"] = "steer_received"
    value: SteerReceivedValue


class SteerAppliedBody(_CustomBody):
    name: Literal["steer_applied"] = "steer_applied"
    value: SteerAppliedValue


class SteerWithdrawnBody(_CustomBody):
    name: Literal["steer_withdrawn"] = "steer_withdrawn"
    value: SteerWithdrawnValue
