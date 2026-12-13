from typing import Annotated
from typing import Any
from typing import Literal

from pydantic import AliasChoices
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import StringConstraints
from pydantic import model_validator

from agent.profile_names import normalize_profile_token


class CreateCollectionRequest(BaseModel):
    name: str = Field(..., description="Unique collection name")
    description: str | None = Field(None, description="Human-readable description")
    metadata: dict[str, Any] = Field(default_factory=dict, description="Backend-specific metadata")


ProjectStatus = Literal["active", "paused", "closed"]

_FactToken = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class ProjectFacts(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    federal_state: _FactToken | None = Field(
        None,
        validation_alias=AliasChoices("federal_state", "bundesland"),
        description="The Land token; null for a site abroad or unknown",
    )
    building_class: list[Annotated[int, Field(ge=1, le=5)]] = Field(
        default_factory=list,
        max_length=20,
        validation_alias=AliasChoices("building_class", "gebaeudeklasse"),
        description="Every building's Gebäudeklasse",
    )
    construction_method: list[_FactToken] = Field(
        default_factory=list, max_length=20, validation_alias=AliasChoices("construction_method", "bauweise")
    )
    uses: list[_FactToken] = Field(
        default_factory=list, max_length=40, validation_alias=AliasChoices("uses", "nutzungen")
    )
    work_type: list[_FactToken] = Field(
        default_factory=list, max_length=20, validation_alias=AliasChoices("work_type", "vorhabensart")
    )

    @model_validator(mode="after")
    def _english_tokens(self) -> ProjectFacts:
        if self.federal_state is not None:
            self.federal_state = normalize_profile_token("federal_state", self.federal_state)
        for name in ("construction_method", "uses", "work_type"):
            setattr(self, name, [normalize_profile_token(name, token) for token in getattr(self, name)])
        return self

    def to_store(self) -> dict[str, Any]:
        return self.model_dump(mode="json")


class ProjectFactsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    facts: ProjectFacts = Field(default_factory=ProjectFacts)
    status: ProjectStatus = Field(..., description="The project's lifecycle state (ADR-0098)")


class ProjectFactsResult(BaseModel):
    collection: str
    applied: bool = Field(
        ...,
        description=(
            "False when no point of the collection exists yet: nothing to write, and the first document's "
            "ingest job carries the facts itself."
        ),
    )


class OibSyncResponse(BaseModel):
    status: str
    message: str
    files_added: int
    files_total: int


class OibUploadedMember(BaseModel):
    file_name: str = Field(..., description="Member PDF basename.")
    status: str = Field(..., description="'pending' (queued for ingestion) or 'rejected'.")
    doc_class: str | None = Field(None, description="Pre-filled doc_class guess for accepted members.")
    reason: str | None = Field(None, description="Why the member was rejected (rejected members only).")


class OibDocumentUploadResponse(BaseModel):
    status: str = Field(..., description="'pending', 'success', 'failed', or 'timeout'.")
    file_name: str | None = Field(None, description="Uploaded PDF basename (single-file uploads).")
    message: str
    doc_class: str | None = Field(None, description="Stored/guessed doc_class (single-file uploads).")
    kind: str = Field("file", description="'file' for a single PDF, 'zip' for a bulk ZIP upload.")
    accepted: int | None = Field(None, description="Members queued for ingestion (ZIP uploads).")
    rejected: int | None = Field(None, description="Members skipped/rejected during extraction (ZIP uploads).")
    members: list[OibUploadedMember] | None = Field(None, description="Per-member outcome (ZIP uploads).")


class OibDocumentDeleteResponse(BaseModel):
    success: bool
    file_name: str
