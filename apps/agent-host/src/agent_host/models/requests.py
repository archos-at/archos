from typing import Annotated
from typing import Any
from typing import Literal

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import StringConstraints
from pydantic import model_validator

from agent.profile_names import normalize_profile_token

ProjectStatus = Literal["active", "paused", "closed"]

_FactToken = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class ProjectFacts(BaseModel):
    model_config = ConfigDict(extra="forbid")

    federal_state: _FactToken | None = Field(None, description="The Land token; null for a site abroad or unknown")
    building_class: list[Annotated[int, Field(ge=1, le=5)]] = Field(
        default_factory=list,
        max_length=20,
        description="Every building's Gebäudeklasse",
    )
    construction_method: list[_FactToken] = Field(default_factory=list, max_length=20)
    uses: list[_FactToken] = Field(default_factory=list, max_length=40)
    work_type: list[_FactToken] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _english_tokens(self) -> ProjectFacts:
        if self.federal_state is not None:
            self.federal_state = normalize_profile_token("federal_state", self.federal_state)
        for name in ("construction_method", "uses", "work_type"):
            setattr(self, name, [normalize_profile_token(name, token) for token in getattr(self, name)])
        return self

    def to_store(self) -> dict[str, Any]:
        return self.model_dump(mode="json")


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
