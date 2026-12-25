import asyncio
import json

from fastapi import APIRouter
from fastapi import Header

from ..models.writing_requests import CleanupCandidate
from ..models.writing_requests import CleanupDocumentFacts
from ..models.writing_requests import CleanupProposalRequest
from ..models.writing_requests import CleanupProposalResponse
from ._llm_call import complete_json
from ._llm_call import llm_settings

CATEGORIES = ("working_copy", "superseded", "duplicate", "temporary", "unpublished_draft", "other")

SYSTEM_PROMPT = (
    "You help an architecture office close a finished building project. You see only the "
    "metadata of the project's documents: file name, folder path, type, tags, a one-line "
    "summary, the editorial state, who authored it. Propose which documents are no longer "
    "useful once the project is archived: working copies, superseded drafts or versions "
    "(an older version when a newer one of the same document exists), duplicates, "
    "temporary or lock files, and drafts that were never published. Keep anything that "
    "records the project: approved plans, permits (Bescheide), contracts, correspondence, "
    "protocols, invoices, the final versions. When unsure, do not propose it.\n"
    'Answer with JSON only: {"candidates": [{"id": "<document id>", "category": '
    '"working_copy|superseded|duplicate|temporary|unpublished_draft|other", "reason": '
    '"<one short sentence>"}]}. Use only ids from the input.'
)


def _document_line(document: CleanupDocumentFacts) -> dict[str, object]:
    fields: dict[str, object] = {
        "id": document.id,
        "file": document.filename,
        "folder": document.folder_path,
        "type": document.content_type,
        "tags": document.tags or None,
        "summary": document.summary,
        "state": document.version_state,
        "author": document.authored_by,
        "uploaded": document.uploaded_at,
    }
    return {key: value for key, value in fields.items() if value not in (None, "", [])}


def parse_candidates(data: dict, known_ids: set[str]) -> list[CleanupCandidate] | None:
    if not isinstance(data.get("candidates"), list):
        return None
    found: list[CleanupCandidate] = []
    seen: set[str] = set()
    for item in data["candidates"]:
        if not isinstance(item, dict):
            continue
        document_id = str(item.get("id", ""))
        reason = str(item.get("reason", "")).strip()
        if document_id not in known_ids or document_id in seen or not reason:
            continue
        category = str(item.get("category", "other"))
        seen.add(document_id)
        found.append(
            CleanupCandidate(
                id=document_id,
                category=category if category in CATEGORIES else "other",
                reason=reason[:300],
            )
        )
    return found


def add_cleanup_proposal_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/cleanup-proposal",
        response_model=CleanupProposalResponse,
        tags=["projects"],
        summary="Propose which documents a closing project no longer needs",
        description="Reads document metadata only and proposes candidates; a person decides.",
    )
    async def cleanup_proposal(
        request: CleanupProposalRequest,
        x_organization_id: str | None = Header(default=None),
    ) -> CleanupProposalResponse:
        if not request.documents:
            return CleanupProposalResponse()

        cred = await asyncio.to_thread(llm_settings, x_organization_id)
        if not cred.api_key:
            return CleanupProposalResponse(error="llm_not_configured")

        language = "German" if request.locale.lower().startswith("de") else "English"
        user_content = f"Write each reason in {language}.\n\n" + "\n".join(
            json.dumps(_document_line(document), ensure_ascii=False) for document in request.documents
        )
        payload = {
            "model": cred.model,
            "temperature": 0,
            "max_tokens": 4000,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
        }

        answer = await complete_json(cred, payload, trace="cleanup-proposal", timeout=60.0)
        if answer.data is None:
            return CleanupProposalResponse(error=answer.error)

        candidates = parse_candidates(answer.data, {document.id for document in request.documents})
        if candidates is None:
            return CleanupProposalResponse(error="llm_response_malformed")
        return CleanupProposalResponse(candidates=candidates, model=cred.model)
