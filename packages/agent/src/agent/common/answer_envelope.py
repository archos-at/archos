from __future__ import annotations

from typing import Literal
from typing import get_args

from pydantic import BaseModel
from pydantic import Field
from pydantic import field_validator

ENVELOPE_VERSION = 1

VERDICT_VALUE_MAX_CHARS = 60

TOPIC_MAX_CHARS = 90

MASTHEAD_FIELDS = ("kind", "topic", "verdict")

AnswerKind = Literal["direct", "walkthrough", "ruling", "handoff", "work"]

WORK_ITEMS_MAX = 6
WORK_TEXT_MAX_CHARS = 200
WORK_REF_MAX_CHARS = 80
ANSWER_KINDS: tuple[str, ...] = get_args(AnswerKind)


class _EnvelopeModel(BaseModel):
    model_config = {"extra": "ignore"}


class AnswerMetaReference(_EnvelopeModel):
    document: str = Field(min_length=1, description="e.g. 'OIB-Richtlinie 2'")
    section: str | None = Field(default=None, description="e.g. 'Tabelle 1b'")
    edition: str | None = Field(default=None, description="e.g. 'Ausgabe Mai 2023'")


class AnswerMetaVerdict(_EnvelopeModel):
    value: str = Field(min_length=1, description="the copyable VALUE — a number, a class, 'Nicht geregelt'")
    subject: str = Field(min_length=1, description="what the verdict answers, e.g. 'Erforderliche Geländerhöhe'")
    reference: AnswerMetaReference | None = Field(
        default=None, description="only when one Fundstelle carries the verdict"
    )


class AnswerMetaWorkItem(_EnvelopeModel):
    text: str = Field(min_length=1, description="one line, what was proposed")
    ref: str | None = Field(default=None, description="the proposal id")


class AnswerMetaWork(_EnvelopeModel):
    proposed: list[AnswerMetaWorkItem] | None = Field(
        default=None,
        description="each write this turn proposed and the person still has to accept, with its proposal id as ref",
    )


class AnswerMeta(_EnvelopeModel):
    kind: AnswerKind | None = Field(
        default=None,
        description=(
            'exclusive answer shape: "direct" | "walkthrough" | "ruling" | "handoff" | "work"; verdict is only for '
            "kind=ruling, work only for kind=work"
        ),
    )
    verdict: AnswerMetaVerdict | None = None
    topic: str | None = Field(
        default=None,
        description=(
            "nominal title for non-ruling answers, e.g. 'Brandschutz' — never a verdict verb; "
            "plain text in the answer's language, claiming nothing the prose didn't ground"
        ),
    )
    work: AnswerMetaWork | None = None

    @field_validator("kind", mode="before")
    @classmethod
    def _coerce_kind(cls, value: object) -> str | None:
        if not isinstance(value, str):
            return None
        kind = value.strip()
        if not kind:
            return None
        return kind if kind in ANSWER_KINDS else "walkthrough"

    @property
    def empty(self) -> bool:
        return self.kind is None and self.verdict is None and self.topic is None and self.work is None
