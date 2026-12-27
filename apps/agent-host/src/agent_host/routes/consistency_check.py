import asyncio
import logging

from fastapi import APIRouter
from fastapi import Header

from ..models.review_requests import ConsistencyCheckRequest
from ..models.review_requests import ConsistencyCheckResponse
from ..models.review_requests import ConsistencyFinding
from ._llm_call import CONSISTENCY_LLM
from ._llm_call import complete_json
from ._llm_call import llm_settings

logger = logging.getLogger(__name__)

_VALID_SEVERITIES = {"warning", "inconsistency"}

SYSTEM_PROMPT = (
    "You are a building-code intake reviewer for an Austrian (OIB) architectural "
    "platform. A user filled in a project-intake wizard. You are given two lists "
    "of field/value pairs: FREE-TEXT ANSWERS (free-form notes the user typed) and "
    "STRUCTURED ANSWERS (fixed choices/numbers, given only as read-only context). "
    "Your ONLY job is to judge the FREE-TEXT answers: report a finding when a "
    "free-text answer CONTRADICTS one of the structured answers, or contradicts "
    "another free-text answer, or is internally self-contradictory. "
    "Only ever flag a free-text field. NEVER flag a contradiction that is purely "
    "between two structured answers — those are checked elsewhere. "
    "Do NOT report missing, skipped, or unknown answers — incompleteness is fine. "
    "Do NOT invent facts, apply external requirements, or nitpick style/wording; "
    "only report clear contradictions. If there is no contradiction, return an "
    "empty findings list. "
    "Respond with ONLY a JSON object of the form "
    '{"findings": [{"fields": ["<exact field label>", ...], '
    '"severity": "warning" | "inconsistency", "explanation": "<one or two sentences>"}]}. '
    'Each finding\'s "fields" MUST include the free-text field label, plus any '
    "structured field label it contradicts (echoed EXACTLY as given). "
    'Use "inconsistency" for a hard contradiction and "warning" for something '
    "merely worth double-checking. No prose outside the JSON, no markdown fences."
)


def _render_fields(fields: list) -> str:
    return "\n".join(f"- {item.field}: {item.value}" for item in fields)


def _parse_findings(data: dict) -> list[ConsistencyFinding] | None:
    raw_findings = data.get("findings")
    if raw_findings is None:
        return []
    if not isinstance(raw_findings, list):
        return None

    findings: list[ConsistencyFinding] = []
    for entry in raw_findings:
        if not isinstance(entry, dict):
            continue
        explanation = entry.get("explanation")
        if not isinstance(explanation, str) or not explanation.strip():
            continue
        severity = entry.get("severity")
        if severity not in _VALID_SEVERITIES:
            severity = "warning"
        raw_fields = entry.get("fields")
        fields = [f for f in raw_fields if isinstance(f, str)] if isinstance(raw_fields, list) else []
        findings.append(ConsistencyFinding(fields=fields, severity=severity, explanation=explanation.strip()))
    return findings


def add_consistency_check_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/consistency-check",
        response_model=ConsistencyCheckResponse,
        tags=["projects"],
        summary="Detect internal contradictions between intake answers",
        description=(
            "Calls an LLM to detect internal contradictions between the intake "
            "answers the wizard collected. Best-effort: always HTTP 200; failures "
            "return an error code with findings=null so the wizard can save anyway."
        ),
    )
    async def consistency_check(
        request: ConsistencyCheckRequest,
        x_organization_id: str | None = Header(default=None),
    ) -> ConsistencyCheckResponse:
        if not request.free_text:
            return ConsistencyCheckResponse(findings=[])

        cred = await asyncio.to_thread(llm_settings, x_organization_id, env=CONSISTENCY_LLM)
        if not cred.api_key:
            return ConsistencyCheckResponse(findings=None, error="llm_not_configured")

        language = "German" if request.locale.lower().startswith("de") else "English"
        structured_block = (
            f"Structured answers (read-only context — do NOT flag these against each other):\n"
            f"{_render_fields(request.structured)}\n\n"
            if request.structured
            else ""
        )
        user_content = (
            f"Write every explanation in {language}.\n\n"
            f"{structured_block}"
            "Free-text answers (scrutinise these):\n"
            f"{_render_fields(request.free_text)}"
        )

        payload = {
            "model": cred.model,
            "temperature": 0.1,
            "max_tokens": 800,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
        }

        answer = await complete_json(cred, payload, trace="consistency-check")
        if answer.data is None:
            return ConsistencyCheckResponse(findings=None, error=answer.error)

        findings = _parse_findings(answer.data)
        if findings is None:
            logger.warning("Consistency-check LLM returned findings that are no list")
            return ConsistencyCheckResponse(findings=None, error="llm_response_malformed")

        return ConsistencyCheckResponse(findings=findings)
