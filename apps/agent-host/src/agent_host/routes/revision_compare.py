from __future__ import annotations

import asyncio
import base64
import logging
from dataclasses import dataclass
from dataclasses import replace
from typing import Any
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter
from fastapi import Header
from fastapi import HTTPException
from fastapi import Request
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator

from agent.common import provider_limiter
from agent.common.cache import get_json
from agent.common.cache import set_json
from agent.common.cost_tracking import USAGE_ROLE_REVISION_COMPARE
from agent.common.cost_tracking import BudgetSnapshot
from agent.common.cost_tracking import record_completion_usage
from agent.common.cost_tracking import track_llm_costs
from agent.common.credential_resolution import ResolvedCredential
from agent.common.licensed_text import licensed_document_scope
from agent.common.openrouter import limited_async_http_client
from agent.knowledge import get_available_documents_async
from agent.knowledge import revision_compare as compare
from agent.knowledge import revision_diff
from agent.knowledge import revision_geometry
from agent.knowledge import revision_triage
from agent.knowledge.schema import AvailableDocument
from agent.observability.direct_trace import observed_generation
from agent.observability.direct_trace import observed_surface

from ._llm_json import extract_json_object
from ._llm_json import message_content

logger = logging.getLogger(__name__)

TRACE_NAME = "revision-visual-compare"

_REQUEST_TIMEOUT_SECONDS = 90.0
_GEOMETRY_TIMEOUT_SECONDS = 45.0

_LIMITER_CLASS = {"person": provider_limiter.INTERACTIVE, "notice": provider_limiter.BULK}

MAX_PAGE = 2000


class RevisionPair(BaseModel):
    model_config = ConfigDict(extra="forbid")

    older: str | None = Field(None, min_length=1, max_length=512, description="File name of the older Fassung.")
    newer: str | None = Field(None, min_length=1, max_length=512, description="File name of the newer Fassung.")
    older_id: UUID | None = Field(None, description="Document id of the older Fassung; wins over `older`.")
    newer_id: UUID | None = Field(None, description="Document id of the newer Fassung; wins over `newer`.")

    @model_validator(mode="after")
    def _names_each_side(self) -> RevisionPair:
        if not (self.older or self.older_id) or not (self.newer or self.newer_id):
            raise ValueError("name the older and the newer Fassung, by document id or by file name")
        return self


class RevisionCompareRequest(RevisionPair):
    page: int = Field(1, ge=1, le=MAX_PAGE, description="Page to compare, 1-based; the same page of both files.")
    purpose: Literal["person", "notice"] = Field(
        "person",
        description="Who waits: a person in the compare view, or a notice Piloti runs on its own (ADR-0130).",
    )


class RevisionPagesRequest(RevisionPair): ...


@dataclass(frozen=True)
class Revisions:
    older: AvailableDocument
    newer: AvailableDocument


class RevisionPagesResponse(BaseModel):
    pages: list[int] = Field(..., description="1-based pages of the newer Fassung that changed or came new.")
    newer_page_count: int
    comparable: bool = Field(
        ...,
        description="False when neither Fassung has read text or a drawing reading: no page can be called unchanged.",
    )


class CompareFigureModel(BaseModel):
    kind: Literal["changed", "added", "removed"]
    before: str | None
    after: str | None


class CompareChangeModel(BaseModel):
    figures: list[CompareFigureModel]
    more_figures: int = 0
    lines: Literal["changed", "added", "removed"] | None = None
    markup: str | None = Field(None, description="The kind of a markup drawn over the PDF (ink, stamp, ...)")
    title_block: bool = Field(
        False, description="The place is the title block: its index, date and change line, folded into one place."
    )


class CompareTriageModel(BaseModel):
    kind: revision_triage.Kind
    sure: float = Field(..., ge=0, le=1, description="How sure the decision model is of the kind.")
    matters: float = Field(
        ..., ge=0, le=1, description="How likely an architect checking the revision needs to look here."
    )


class CompareRegionModel(BaseModel):
    page: int
    x: float
    y: float
    w: float
    h: float
    label: str
    change: CompareChangeModel | None = Field(None, description="With geometry: what changed there, as data.")
    triage: CompareTriageModel | None = Field(
        None, description="What the decision model saw in the two crops; absent when it did not answer."
    )


class CompareOpeningModel(BaseModel):
    page: int
    x: float
    y: float
    w: float
    h: float
    tag: str = Field(..., description="The opening's tag as its plan prints it beside the crossed box, e.g. WD 05.")
    size: str | None = Field(None, description="The size printed with the tag (width/height in cm), when there is one.")
    side: Literal["older", "newer"] = Field(..., description="Which of the two plans draws and tags the opening.")
    counterpart: Literal["opening", "wall"] = Field(
        ..., description="What the other plan draws at its place: an opening too, or the wall drawn through."
    )


class CompareBoxModel(BaseModel):
    x: float
    y: float
    w: float
    h: float


class CompareShiftModel(BaseModel):
    x: float = Field(..., description="To the right when positive.")
    y: float = Field(..., description="Down the sheet when positive.")


class CompareMoveModel(BaseModel):
    page: int
    before: CompareBoxModel = Field(..., description="Where the moved piece stood, on the newer page.")
    after: CompareBoxModel = Field(..., description="Where it is drawn now, on the newer page.")
    shift_mm: CompareShiftModel = Field(..., description="The measured shift in millimetres on the sheet.")
    shift_m: CompareShiftModel | None = Field(
        None, description="The same shift in metres of the building, where the sheet's scale holds at the place."
    )
    scale: int | None = Field(None, description="The scale the metres were read at, e.g. 100 for 1:100.")


class CompareFactsModel(BaseModel):
    places: int
    unmarked: int
    shifted: bool
    anchors: int
    markups: int


class CompareAlignmentModel(BaseModel):
    matrix: list[float] = Field(
        ...,
        description="[a, b, c, d, e, f]: a point (x, y) in shares of the older page lies at "
        "(a·x + c·y + e, b·x + d·y + f) on the newer page.",
    )
    anchors: int = Field(..., description="Printed texts both pages carry once and that agree on the placement.")


class RevisionCompareResponse(BaseModel):
    regions: list[CompareRegionModel]
    summary: list[str] = Field(
        ..., description="Short German sentences; „keine sichtbare Änderung“ when there is none."
    )
    method: Literal["geometry", "vision"] = Field(
        "vision",
        description="geometry: read from both files' linework and text, exact; "
        "vision: a model compared the two pictures.",
    )
    facts: CompareFactsModel | None = Field(None, description="With geometry: the counts the summary words.")
    alignment: CompareAlignmentModel | None = Field(
        None, description="With geometry: how the older page lies on the newer one."
    )
    openings: list[CompareOpeningModel] = Field(
        default_factory=list,
        description="With geometry: each tagged opening (a crossed box with its tag, as on a consultant's opening "
        "plan) of either plan, its box on the newer page, and whether the other plan has an opening there; "
        "those without come first.",
    )
    moves: list[CompareMoveModel] = Field(
        default_factory=list,
        description="With geometry: linework taken away at one place and drawn again, the same, elsewhere (a door "
        "moved along its wall), with its measured shift.",
    )
    model: str
    cached: bool = Field(..., description="True when the result came from the cache and no model was called.")
    trace_id: str | None = Field(
        None, description="The generation's Langfuse trace id; null on a cache hit or with tracing off."
    )


def _vision_settings(organization_id: str | None) -> ResolvedCredential:
    from knowledge_layer.vision_credentials import resolve_vlm_credential

    cred = resolve_vlm_credential(organization_id)
    if not organization_id:
        return cred
    try:
        from agent.common.model_overrides import AgentGroup
        from agent.common.model_overrides import resolve_org_model_overrides

        override = resolve_org_model_overrides(organization_id).get(AgentGroup.VISION.value)
    except Exception:  # noqa: BLE001 - model selection must never take the comparison down
        logger.warning("Vision model override could not be read for a Fassung comparison", exc_info=True)
        override = None
    return replace(cred, model=override) if override else cred


async def _load_page(
    collection: str, file_name: str, page: int, organization_id: str | None, document_id: str | None = None
):
    from knowledge_layer.page_image import load_page_jpeg

    return await load_page_jpeg(collection, file_name, page, organization_id=organization_id, document_id=document_id)


async def _pages(collection: str, pair: Revisions, page: int, organization_id: str | None) -> tuple[bytes, bytes]:
    from knowledge_layer.page_image import PageImageUnavailable

    async def one(side: str, document: AvailableDocument) -> bytes:
        try:
            return (await _load_page(collection, document.file_name, page, organization_id, document.document_id)).jpeg
        except PageImageUnavailable as exc:
            raise HTTPException(
                status_code=404, detail=f"Page {page} of the {side} Fassung is not available ({exc.reason})"
            ) from None

    older_jpeg, newer_jpeg = await asyncio.gather(one("older", pair.older), one("newer", pair.newer))
    return older_jpeg, newer_jpeg


def _licence_of(collection: str, older: Any, newer: Any):
    from agent.tools.look.place import document_licence

    terms = [
        licence
        for licence in (
            document_licence(collection, row.file_name, document_id=getattr(row, "document_id", None))
            for row in (older, newer)
        )
        if licence
    ]
    licensed = [licence for licence in terms if licence.licensed]
    if any(not licence.ai_processing for licence in licensed):
        raise HTTPException(
            status_code=403,
            detail="A licensed copy whose office has not confirmed AI processing is not compared by a model",
        )
    return licensed[0] if licensed else None


def _data_url(jpeg: bytes) -> str:
    return f"data:image/jpeg;base64,{base64.b64encode(jpeg).decode('ascii')}"


async def _ask_model(
    cred: ResolvedCredential, older_jpeg: bytes, newer_jpeg: bytes, page: int, purpose: str = "person"
) -> tuple[dict[str, Any], str | None]:
    messages = compare.build_messages(_data_url(older_jpeg), _data_url(newer_jpeg))
    payload = cred.request_body(
        {"model": cred.model, "temperature": 0, "max_tokens": compare.MAX_COMPLETION_TOKENS, "messages": messages}
    )
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {cred.api_key}"}
    try:
        async with (
            observed_generation(
                TRACE_NAME,
                model=cred.model,
                messages=compare.traceable(messages),
                metadata={"page": page, "prompt_version": compare.PROMPT_VERSION, "purpose": purpose},
            ) as generation,
            limited_async_http_client(cls=_LIMITER_CLASS[purpose], timeout=_REQUEST_TIMEOUT_SECONDS) as client,
        ):
            response = await client.post(f"{cred.base_url}/chat/completions", json=payload, headers=headers)
            response.raise_for_status()
            data = response.json()
            generation.finish(data)
            trace_id = generation.trace_id
            if isinstance(data, dict):
                record_completion_usage(
                    data,
                    role=USAGE_ROLE_REVISION_COMPARE,
                    requested_model=cred.model,
                    is_byok=cred.source == "byok",
                )
        content, _finish_reason = message_content(data)
        return extract_json_object(content), trace_id
    except httpx.HTTPError as exc:
        logger.warning("Fassung comparison request failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="The vision model could not be reached") from None
    except ValueError:
        logger.warning("Fassung comparison reply was not the requested JSON")
        raise HTTPException(status_code=502, detail="The vision model did not answer in the requested form") from None


def _cached(key: str) -> compare.CompareResult | None:
    try:
        return compare.CompareResult.from_dict(get_json(key))
    except Exception:  # noqa: BLE001 - a cache fault is a miss
        return None


def _remember(key: str, result: compare.CompareResult) -> None:
    try:
        set_json(key, result.as_dict(), compare.CACHE_TTL_SECONDS)
    except Exception:  # noqa: BLE001 - a cache fault never fails the comparison
        logger.debug("Fassung comparison could not be cached", exc_info=True)


def _response(
    result: compare.CompareResult, model: str, cached: bool, trace_id: str | None = None
) -> RevisionCompareResponse:
    return RevisionCompareResponse(
        regions=[CompareRegionModel(**region.as_dict()) for region in result.regions],
        summary=list(result.summary),
        model=model,
        cached=cached,
        trace_id=trace_id,
    )


def _stored_chunks(collection: str, document: AvailableDocument) -> list[revision_diff.RevisionChunk] | None:
    from agent.knowledge.collection_pages import read_chunks

    stored = read_chunks(collection, document.file_name, document_id=document.document_id)
    if stored is None:
        return None
    return [chunk for text, meta in stored if (chunk := revision_diff.chunk_from_store(text, meta)) is not None]


async def _ingested_or_409(collection_name: str, request: RevisionPair) -> Revisions:
    from .document_revisions import pick_document

    documents = await get_available_documents_async(collection_name)
    older = pick_document(documents, request.older, request.older_id)
    newer = pick_document(documents, request.newer, request.newer_id)
    if older is not None and older is newer:
        raise HTTPException(status_code=400, detail="A file is not compared with itself")
    missing = [
        str(document_id or name)
        for found, name, document_id in (
            (older, request.older, request.older_id),
            (newer, request.newer, request.newer_id),
        )
        if found is None
    ]
    if missing or older is None or newer is None:
        raise HTTPException(status_code=409, detail=f"Not ingested in collection '{collection_name}': {missing!r}")
    return Revisions(older, newer)


async def _changed_pages(collection: str, pair: Revisions, office: str | None) -> RevisionPagesResponse:
    from knowledge_layer.search import reading_as

    try:
        with reading_as(office):
            older_chunks, newer_chunks = await asyncio.gather(
                asyncio.to_thread(_stored_chunks, collection, pair.older),
                asyncio.to_thread(_stored_chunks, collection, pair.newer),
            )
    except Exception:  # noqa: BLE001 - an outage is said as one, never as "nothing changed"
        logger.warning("Changed pages of two Fassungen could not be read", exc_info=True)
        raise HTTPException(status_code=503, detail="The index could not be read") from None
    diff = revision_diff.diff_revisions(older_chunks or [], newer_chunks or [])
    return RevisionPagesResponse(
        pages=list(revision_diff.changed_pages(diff)),
        newer_page_count=diff.newer_page_count,
        comparable=diff.has_text or diff.has_drawing,
    )


async def _load_pdf(collection: str, file_name: str, organization_id: str | None, document_id: str | None) -> bytes:
    from knowledge_layer.page_image import load_stored_bytes

    return await load_stored_bytes(collection, file_name, organization_id=organization_id, document_id=document_id)


async def _geometric(
    collection: str, pair: Revisions, page: int, organization_id: str | None
) -> RevisionCompareResponse | None:
    from knowledge_layer.page_image import PageImageUnavailable

    if not all(row.file_name.lower().endswith(".pdf") for row in (pair.older, pair.newer)):
        return None
    try:
        older_pdf, newer_pdf = await asyncio.gather(
            *(
                _load_pdf(collection, row.file_name, organization_id, row.document_id)
                for row in (pair.older, pair.newer)
            )
        )
    except PageImageUnavailable:
        return None
    try:
        found = await asyncio.wait_for(
            asyncio.to_thread(revision_geometry.compare_pages, older_pdf, newer_pdf, page), _GEOMETRY_TIMEOUT_SECONDS
        )
    except Exception:  # noqa: BLE001 - the picture comparison is the fallback for any reader fault
        logger.info("Fassung comparison by geometry fell back to the picture", exc_info=True)
        return None
    if found is None:
        return None
    regions = await _triaged(collection, pair, older_pdf, newer_pdf, page, found)
    return RevisionCompareResponse(
        regions=[CompareRegionModel(**region) for region in regions],
        summary=list(found.summary),
        method="geometry",
        alignment=CompareAlignmentModel(matrix=found.matrix, anchors=found.anchors),
        facts=CompareFactsModel(**found.facts),
        openings=[CompareOpeningModel(**row) for row in found.openings],
        moves=[CompareMoveModel(**revision_geometry.move_row(page, move)) for move in found.moves],
        model="geometry",
        cached=False,
    )


async def _triaged(
    collection: str,
    pair: Revisions,
    older_pdf: bytes,
    newer_pdf: bytes,
    page: int,
    found: revision_geometry.GeometricChanges,
) -> list[dict[str, Any]]:
    regions = list(found.regions)
    unasked = revision_triage.ranked(regions, [revision_triage.known(region) for region in regions])
    try:
        licence = await asyncio.to_thread(_licence_of, collection, pair.older, pair.newer)
    except HTTPException:
        return unasked
    try:
        with licensed_document_scope(licence):
            verdicts = await revision_triage.triage(older_pdf, newer_pdf, page, regions, found.matrix)
    except Exception:  # noqa: BLE001 - a change the model did not look at is still marked
        logger.info("Revision triage did not run", exc_info=True)
        return unasked
    return revision_triage.ranked(regions, verdicts)


def add_revision_compare_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/collections/{collection_name}/fassung-compare",
        response_model=RevisionCompareResponse,
        include_in_schema=False,
    )
    @router.post(
        "/v1/collections/{collection_name}/revision-compare",
        response_model=RevisionCompareResponse,
        tags=["documents"],
        summary="Mark what changed between two Fassungen of a page, and say it in words",
    )
    async def post_revision_compare(
        collection_name: str,
        request: RevisionCompareRequest,
        x_grid_organization_id: str | None = Header(default=None),
        x_grid_user_id: str | None = Header(default=None),
    ) -> RevisionCompareResponse:
        office = x_grid_organization_id
        pair = await _ingested_or_409(collection_name, request)
        with observed_surface("revision-compare", organization_id=office, metadata={"page": request.page}):
            exact = await _geometric(collection_name, pair, request.page, office)
        if exact is not None:
            return exact
        licence = await asyncio.to_thread(_licence_of, collection_name, pair.older, pair.newer)
        cred = await asyncio.to_thread(_vision_settings, office)
        if not cred.api_key:
            raise HTTPException(status_code=503, detail="No vision model is configured")

        older_jpeg, newer_jpeg = await _pages(collection_name, pair, request.page, x_grid_organization_id)
        key = compare.cache_key(cred.model, collection_name, request.page, older_jpeg, newer_jpeg)
        hit = await asyncio.to_thread(_cached, key)
        if hit is not None:
            return _response(hit, cred.model, cached=True)

        identity = {"organization_id": x_grid_organization_id, "user_id": x_grid_user_id}
        with track_llm_costs(identity=identity, budget=BudgetSnapshot()), licensed_document_scope(licence):
            reply, trace_id = await _ask_model(cred, older_jpeg, newer_jpeg, request.page, request.purpose)
        result = compare.parse_compare(reply, request.page)
        await asyncio.to_thread(_remember, key, result)
        return _response(result, cred.model, cached=False, trace_id=trace_id)

    @router.post(
        "/v1/collections/{collection_name}/revision-pages",
        response_model=RevisionPagesResponse,
        tags=["documents"],
        summary="Which pages of the newer Fassung changed, read from the index without a model call",
    )
    async def post_revision_pages(
        collection_name: str, request: RevisionPagesRequest, http_request: Request
    ) -> RevisionPagesResponse:
        from .internal_auth import internal_office

        pair = await _ingested_or_409(collection_name, request)
        return await _changed_pages(collection_name, pair, internal_office(http_request))
