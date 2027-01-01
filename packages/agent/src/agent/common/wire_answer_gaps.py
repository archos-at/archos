from __future__ import annotations

from typing import Literal

from pydantic import Field

from agent.common.wire_model import WireModel as _Model

NotReadReason = Literal["still_reading", "unread", "held", "too_large", "missing", "not_reached", "pages"]


class CitationsRemoved(_Model):
    count: int = Field(ge=1)
    reasons: list[str]


class FileNotRead(_Model):
    file_name: str = Field(min_length=1)
    reason: NotReadReason
    pages: int | None = Field(default=None, ge=1, description="With reason pages: how many pages were not read.")
