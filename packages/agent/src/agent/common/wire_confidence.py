from __future__ import annotations

from typing import Literal

from pydantic import Field

from agent.common.wire_model import WireModel as _Model

_UNKNOWN_AS_NULL = {"x-unknown-as-null": True}


class QuoteStamp(_Model):
    text: str = Field(description="The wording between the quote marks, as the final text writes it.")
    status: Literal["verbatim", "not_found", "unchecked"]
    number: int | None = Field(default=None, ge=1)
    title: str | None = None
    file_name: str | None = None
    page: int | None = None
    clause: str | None = None
    url: str | None = None


class ConfidenceFinding(_Model):
    statement: str = Field(max_length=300)
    problem: Literal["unbacked", "contradicted"]
    reason: str = Field(max_length=1000)
    source: str = Field(max_length=200)


class ConfidenceUnavailable(_Model):
    cause: Literal["no_judge", "timeout", "error", "unparseable", "no_reply"]
    error_type: str | None = Field(default=None, max_length=100)
    finish_reason: str | None = Field(default=None, max_length=40)
    truncated: bool = False
    elapsed_ms: int | None = Field(default=None, ge=0)
    evidence_chars: int | None = Field(default=None, ge=0)
    answer_chars: int | None = Field(default=None, ge=0)


class ConfidenceCheck(_Model):
    status: Literal["judged", "unavailable"]
    level: Literal["low", "medium", "high"] | None = None
    findings: list[ConfidenceFinding] = Field(default_factory=list)
    unavailable_reason: ConfidenceUnavailable | None = Field(default=None, json_schema_extra=_UNKNOWN_AS_NULL)
    sources_checked: int | None = Field(default=None, ge=0)
