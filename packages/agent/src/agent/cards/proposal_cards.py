from typing import Any
from typing import Literal

from pydantic import ConfigDict
from pydantic import Field
from pydantic import field_validator
from pydantic import model_validator

from agent.cards.card_model import CardModel
from agent.profile_fact_names import fact_key_refusal
from agent.profile_fact_names import fact_value_refusal
from agent.profile_fact_names import render_profile_fact_names

PROPOSAL_ID_PATTERN = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


SERVER_FILLED_CARD_FIELDS = frozenset({"proposal_id"})


SERVER_SET_CARD_FIELDS = SERVER_FILLED_CARD_FIELDS | {"site_binding"}


ProfileValue = str | int | float | bool | list[str] | None


class ProjectProfilePatchOperation(CardModel):
    model_config = ConfigDict(
        json_schema_extra={"description": "A JSON Patch operation targeting a project profile section."}
    )

    op: Literal["add", "replace", "remove"]
    path: str = Field(
        description=(
            'For a confirmed hard fact use "/facts/<key>" with op "add" (works for both new and changed '
            'values). For an uncertain inference use "/assumptions/<key>". The key is a fact the workspace '
            "reads, written as it reads it; any other key is refused. " + render_profile_fact_names()
        )
    )
    value: ProfileValue = Field(
        default=None,
        description=(
            'The PLAIN value only (e.g. "GK4", 3, true) — never wrap it in an object; the app adds '
            "provenance metadata when the user accepts."
        ),
    )

    @field_validator("value", mode="before")
    @classmethod
    def _plain_value_of_a_fact(cls, v: Any) -> Any:
        return v["value"] if isinstance(v, dict) and "value" in v else v

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        allowed_prefixes = ("/facts", "/goals", "/unknowns", "/assumptions")
        if not v.startswith(allowed_prefixes):
            raise ValueError(f"Patch path must start with one of {allowed_prefixes}")
        segments = v.split("/")
        if ".." in segments:
            raise ValueError("Patch path must not contain '..' segments")
        return v

    @model_validator(mode="after")
    def _a_fact_the_workspace_reads(self) -> ProjectProfilePatchOperation:
        section, _, rest = self.path.removeprefix("/").partition("/")
        key = rest.split("/")[0].replace("~1", "/").replace("~0", "~")
        if self.op == "remove" or section not in ("facts", "assumptions") or key in ("", "-"):
            return self
        plain = "/" not in rest or rest.endswith("/value")
        refusal = fact_key_refusal(key) or (fact_value_refusal(key, self.value) if plain else None)
        if refusal:
            raise ValueError(refusal)
        return self


class ProjectProfilePatchPreviewItem(CardModel):
    model_config = ConfigDict(json_schema_extra={"description": "A before/after preview for a single patched field."})

    label: str
    before: str
    after: str


class ProjectProfilePatchCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "Propose an update to the project brief (hard project facts) — applied only if the user accepts."
            )
        }
    )

    type: Literal["project_profile_patch"] = "project_profile_patch"
    title: str = Field(description='Short action title, e.g. "Projektkontext aktualisieren: Fluchtniveau"')
    rationale: str = Field(
        description="One or two sentences: what was learned in this conversation and why it changes the brief"
    )
    patch: list[ProjectProfilePatchOperation]
    preview: list[ProjectProfilePatchPreviewItem] = Field(
        default_factory=list,
        description=(
            "Optional and not rendered or recorded. The card builds its before/after rows from the "
            "PATCH and the live profile (`buildPatchPreviewRows`), never from a model-supplied "
            "preview — what the user consents to has to be what is written. Kept as an "
            "optional field rather than removed so an older stored card still validates."
        ),
    )
    proposal_id: str | None = Field(
        default=None,
        pattern=PROPOSAL_ID_PATTERN,
        description=(
            "The server proposal this card shows (proposal-create), set where the answer's "
            "cards become final and never by the model. Absent: the browser applies the patch, as before "
            "proposals were server objects"
        ),
    )


class MemoryProposalCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "A proposal to save a finding to long-term memory, confirmed by the user.\n"
                "\n"
                "System-emitted by `organization-memory-create` when an org-scoped write needs human\n"
                "authorization. With `proposal_id` the note is a stored proposal (kind\n"
                "`memory`) the server files in the accepting person's session, org-wide or,\n"
                "if they choose, in the project; without one the browser writes it through the\n"
                "reader's own session."
            )
        }
    )

    type: Literal["memory_proposal"]
    title: str = Field(min_length=1, description="Short title for the memory proposal")
    content: str = Field(min_length=1, description="The finding to remember (shown to the user verbatim)")
    kind: Literal["decision", "constraint", "open_question", "derived_fact", "preference"]
    confidence: Literal["low", "medium", "high"] = Field(default="medium")
    supersedes: str | None = Field(
        default=None,
        max_length=500,
        description="The earlier note this one corrects, quoted verbatim; accepting the proposal retires it",
    )
    topic: str | None = Field(
        default_factory=lambda: None,
        max_length=40,
        description="The subject the note is filed under on its shelf; the browser sends it with the note",
    )
    proposal_id: str | None = Field(
        default=None,
        pattern=PROPOSAL_ID_PATTERN,
        description=(
            "The server proposal this card shows (proposal-create). Absent: the browser "
            "writes the note through the reader's own session, as before proposals were server objects"
        ),
    )


class OperationProposalCard(CardModel):
    model_config = ConfigDict(
        json_schema_extra={
            "description": (
                "A workspace operation the agent PROPOSES through the MCP surface and a person runs.\n"
                "\n"
                "System-emitted for a write operation the agent called on the product's own MCP\n"
                "server (ADR-0122): the call changed nothing, it stored an ``operation``\n"
                "proposal (ADR-0105) and this card shows it. Accepting runs the operation\n"
                "as the ACCEPTING person through the operation's own route, so that route's\n"
                "authorization decides; dismissing runs nothing. ``proposal_id`` is\n"
                "required: a call that stored no proposal has no card, and says so in its\n"
                "own result text."
            )
        }
    )

    type: Literal["operation_proposal"] = "operation_proposal"
    title: str = Field(min_length=1, description="The one-line English description of what accepting would do")
    operation: str = Field(min_length=1, description="The catalog operation's name, e.g. 'folder-rename'")
    input: dict[str, Any] = Field(
        default_factory=dict,
        description="What the operation is called with: params, query and body, shown to the person",
    )
    proposal_id: str = Field(
        pattern=PROPOSAL_ID_PATTERN,
        description="The server proposal this card shows (kind 'operation'); the person accepts or dismisses it there",
    )
