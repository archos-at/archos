from fastapi import APIRouter
from fastapi import Request
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field

from agent.common import decision_suggestion
from agent.observability.direct_trace import observed_surface
from agent.project_context import ORGANIZATION_ID_HEADER

from .internal_auth import _require_internal_token

MAX_SENTENCE = 500
MAX_FOLDERS = 40
MAX_EXAMPLES = 3
MAX_HELD = 64


class FolderModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=200)
    examples: list[str] = Field(..., max_length=MAX_EXAMPLES, description="Decisions that lie in it, shortened.")


class HeldModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    statement: str = Field(..., min_length=1, max_length=MAX_SENTENCE)


class DecisionSuggestionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statement: str = Field(..., min_length=1, max_length=MAX_SENTENCE, description="The new decision being typed.")
    folders: list[FolderModel] = Field(..., max_length=MAX_FOLDERS)
    held: list[HeldModel] = Field(..., max_length=MAX_HELD, description="Decisions of the project that hold.")


class DecisionSuggestionResponse(BaseModel):
    folder: str | None = Field(..., description="One of the folders given, only where the decision model is sure.")
    conflicts: list[str] = Field(..., description="Ids of what can no longer hold beside it, the likeliest first.")


def add_decision_suggestion_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/decision-suggestion",
        response_model=DecisionSuggestionResponse,
        tags=["platform"],
        summary="Suggest a folder for a decision being recorded, and name what may no longer hold beside it",
    )
    async def post_decision_suggestion(
        request: DecisionSuggestionRequest, http_request: Request
    ) -> DecisionSuggestionResponse:
        _require_internal_token(http_request)
        office = (http_request.headers.get(ORGANIZATION_ID_HEADER) or "").strip() or None
        with observed_surface("decision-suggestion", organization_id=office, metadata={"held": len(request.held)}):
            found = await decision_suggestion.suggest(
                request.statement,
                [decision_suggestion.Folder(one.name, tuple(one.examples)) for one in request.folders],
                [decision_suggestion.Held(one.id, one.statement) for one in request.held],
                organization_id=office,
            )
        return DecisionSuggestionResponse(folder=found.folder, conflicts=list(found.conflicts))
