from __future__ import annotations

from typing import Annotated
from typing import Literal

from pydantic import Field

from agent.common.wire_action import OPERATION_MAX_CHARS
from agent.common.wire_action import ActionCounts
from agent.common.wire_action import ActionFailure
from agent.common.wire_action import ActionVerb
from agent.common.wire_action import MeasuredShape
from agent.common.wire_action import OpenModelSeen
from agent.common.wire_model import WireModel as _Model

_UNKNOWN_AS_NULL = {"x-unknown-as-null": True}

Scalar = str | int | float | bool
SourceKindKey = Literal["building_law", "office", "project", "web"]
Channel = Literal["live", "technical"]
Scope = Literal["chat", "deep"]


class TraceLaneSource(_Model):
    name: str = Field(min_length=1, description="Raw file name: the document identity.")
    title: str | None = Field(default=None, description="Display title, omitted when it would repeat `name`.")
    detail: str | None = Field(default=None, description="Locus, e.g. 'Pkt. 3.5.2 p.12'.")
    shelf: str | None = None
    round: int | None = Field(default=None, ge=0, description="The retrieval round that fetched it.")
    provenance: dict[str, str] | None = Field(default=None, description="Agent authorship keys (ADR-0061).")


class TraceLane(_Model):
    key: str = Field(min_length=1)
    label: str
    kind: SourceKindKey
    hit_count: int = Field(ge=0)
    sources: list[TraceLaneSource]


class _StepBase(_Model):
    id: str = Field(min_length=1, max_length=200)
    scope: Scope = "chat"
    subagent_run_id: str | None = Field(
        default=None, max_length=64, description="The subagent whose work this is; absent on the chat's own."
    )


class StatusStep(_StepBase):
    kind: Literal["status"] = "status"
    slot: str = Field(min_length=1, description="e.g. 'synthesis', 'budget', 'decision:rerank'.")
    key: str | None = Field(default=None, description="i18n id (all_status_keys()); absent on technical records.")
    values: dict[str, str] = Field(default_factory=dict, description="Interpolation values ONLY.")
    channel: Channel = "live"
    detail: dict[str, Scalar | list[str]] = Field(
        default_factory=dict, description="Structured detail that is not part of the sentence (counts, reasons)."
    )


class RetrievalStep(_StepBase):
    kind: Literal["retrieval"] = "retrieval"
    round: int = Field(ge=0)
    key: str
    values: dict[str, str] = Field(default_factory=dict)
    tools: list[str] = Field(default_factory=list, description="Tool basenames this round called.")
    reason: str | None = Field(default=None, max_length=160, description="The model's conclusion, verbatim.")
    prefetch: bool = Field(
        default=False, description="Round 0 run before the model's first call; the Herleitung draws no row for it."
    )


class SourcesStep(_StepBase):
    kind: Literal["sources"] = "sources"
    round: int | None = Field(default=None, ge=0)
    tool: str = Field(min_length=1)
    lanes: list[TraceLane]
    call_id: str | None = Field(
        default=None, max_length=64, description="The action row of the call that returned these (ADR-0132)."
    )


class ToolStep(_StepBase):
    kind: Literal["tool"] = "tool"
    tool: str = Field(min_length=1)
    status: Literal["running", "ok", "error"] = "running"
    mount: (
        Literal[
            "drafts",
            "skills",
            "project",
            "office",
            "personal",
            "chat",
            "law",
            "decisions",
            "server",
            "estate",
            "results",
            "history",
        ]
        | None
    ) = Field(
        default=None,
        description=(
            "Which part of the agent's filesystem a file tool reached (ADR-0133): a mount, `estate` for a call "
            "over every mount the person may see, `results` for a tool result the agent set aside to read "
            "in parts, or `history` for the earlier conversation the agent summarized away. Absent on every "
            "other tool, and on a file tool of a turn stored before the field existed, which only ever "
            "reached the drafts."
        ),
        json_schema_extra=_UNKNOWN_AS_NULL,
    )


class SkillStep(_StepBase):
    kind: Literal["skill"] = "skill"
    phase: Literal["offered", "activated", "loaded"]
    skill: str | None = Field(default=None, description="Absent on the per-turn `offered` record.")
    title: str | None = None
    hidden: bool = False
    count: int | None = Field(default=None, ge=0, description="`offered`: how many skills the catalog held.")
    channel: Channel = "live"


class ClarificationStep(_StepBase):
    kind: Literal["clarification"] = "clarification"
    max_turns: int = Field(ge=1)


class LookStep(_StepBase):
    kind: Literal["look"] = "look"
    round: int | None = Field(default=None, ge=0, description="The retrieval round the look ran in.")
    document_name: str = Field(min_length=1, max_length=300, description="The file name.")
    document_id: str | None = Field(default=None, description="The workspace document's id; absent for Basiswissen.")
    revision_id: str | None = Field(default=None, description="The Fassung; absent means the current one.")
    shelf: Literal["stored", "base"] = "stored"
    page: int = Field(ge=1)
    region: list[float] | None = Field(
        default=None, min_length=4, max_length=4, description="[x, y, w, h], shares of the page; absent: whole page."
    )
    image_index: int | None = Field(default=None, ge=0, description="The embedded image looked at, if any.")
    where: str | None = Field(default=None, max_length=60, description="The region in words, e.g. 'oben rechts'.")
    question: str | None = Field(default=None, max_length=200)
    reading: str | None = Field(default=None, max_length=300, description="The first reading, when one was made.")


class ActionStep(_StepBase):
    kind: Literal["action"] = "action"
    call_id: str = Field(min_length=1, max_length=64, description="Shared with the sources step this call returned.")
    round: int | None = Field(default=None, ge=0, description="The retrieval round the call ran in.")
    verb: ActionVerb
    status: Literal["running", "ok", "empty", "error"] = "running"
    query: str | None = Field(default=None, max_length=160, description="What was searched for, the model's words.")
    mode: Literal["meaning", "exact", "regex"] | None = Field(default=None, description="A search's match mode.")
    target: str | None = Field(
        default=None, max_length=300, description="Folder path, document name, project or operation, in words."
    )
    operation: str | None = Field(
        default=None,
        max_length=OPERATION_MAX_CHARS,
        description="The workspace operation the call named, one name for all its variants; absent on other tools.",
    )
    title: str | None = Field(default=None, max_length=300, description="Its title and edition; said, not `target`.")
    document_id: str | None = Field(default=None, description="The workspace document a read or look opened.")
    connector_id: str | None = Field(
        default=None,
        max_length=36,
        description="The connector a workspace call used or searched, for its icon; absent where it was several.",
    )
    connector_tool: str | None = Field(
        default=None,
        max_length=200,
        description="The connector's tool a workspace call ran, in the service's own words.",
    )
    pages: str | None = Field(default=None, max_length=40, description="Pages or Punkt served: '2-3', 'Pkt. 3.5'.")
    shelf: str | None = Field(default=None, max_length=40, description="Which shelf: project, office, base, web.")
    mount: Literal["project", "office", "personal", "chat", "law", "decisions", "server", "estate"] | None = Field(
        default=None,
        description=(
            "The place a path-based call reached (ADR-0133), `estate` for every place the person may see. "
            "With it, `target` is the folder inside that place, absent at its root."
        ),
    )
    incomplete: bool | None = Field(
        default=None,
        description=(
            "A literal search that could not search everything (a place did not answer, the scan ran out of "
            "time or stopped at its cap): its count is a floor, and no hit is no no."
        ),
    )
    missing: bool | None = Field(
        default=None,
        description=(
            "The folder or document the call named is not there (a restricted one answers the same, ADR-0088). "
            "Absent on an empty folder or a search without a hit, which are there and hold nothing."
        ),
    )
    proposed: bool | None = Field(
        default=None, description="The call changed nothing yet: it left a proposal the person decides on."
    )
    failure: ActionFailure | None = Field(
        default=None,
        description=(
            "Why a call failed, never its text: `unavailable` is a thing that is not there or that the person may "
            "not see (one word for both, ADR-0088), `unclear` a change that may have been made, `misfit` a call "
            "refused before it ran because its input did not fit, `not_open` and `not_answering` the program on the "
            "person's machine that holds the model, `other_model` a model of another project, or of none, open there "
            "instead."
        ),
        json_schema_extra=_UNKNOWN_AS_NULL,
    )
    open_model: OpenModelSeen | None = Field(
        default=None, description="With `other_model`: the model that was open instead, and what it is linked to."
    )
    counts: ActionCounts | None = None
    measure: MeasuredShape | None = Field(default=None, description="What a measuring call measured, to draw.")
    elapsed_ms: int | None = Field(default=None, ge=0)


class TodoItem(_Model):
    text: str = Field(min_length=1, max_length=200)
    status: Literal["pending", "in_progress", "completed"]


class TodosStep(_StepBase):
    kind: Literal["todos"] = "todos"
    todos: list[TodoItem] = Field(max_length=30, description="The agent's whole list; each step replaces the last.")


class SubagentStep(_StepBase):
    kind: Literal["subagent"] = "subagent"
    title: str = Field(min_length=1, max_length=80, description="The part it looks into, the model's words.")
    brief: str | None = Field(default=None, max_length=2000, description="The task it was given.")
    status: Literal["running", "ok", "error", "stopped"] = "running"
    finding: str | None = Field(default=None, max_length=160, description="Its result in one sentence, once it ended.")
    report: str | None = Field(
        default=None,
        max_length=6000,
        description="What it reported beyond that sentence, as Markdown without passage ids.",
    )


Step = Annotated[
    StatusStep
    | RetrievalStep
    | SourcesStep
    | ToolStep
    | SkillStep
    | ClarificationStep
    | LookStep
    | ActionStep
    | TodosStep
    | SubagentStep,
    Field(discriminator="kind"),
]
