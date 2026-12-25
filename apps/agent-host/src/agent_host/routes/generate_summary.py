import asyncio
import logging

from fastapi import APIRouter
from fastapi import Header

from ..models.writing_requests import GenerateSummaryRequest
from ..models.writing_requests import GenerateSummaryResponse
from ._llm_call import complete
from ._llm_call import llm_settings

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = (
    "You are a project summarizer for an architectural design platform. "
    "Given the following structured project profile data, generate ONE concise "
    "sentence that describes the project. Focus on the main purpose, key "
    "characteristics, and primary goals. Write in a professional, natural tone. "
    "Do not use bullet points, lists, or markdown. Output only the summary sentence."
)


def add_generate_summary_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/generate-summary",
        response_model=GenerateSummaryResponse,
        tags=["projects"],
        summary="Generate an AI project summary from profile data",
        description=(
            "Calls an LLM to produce a concise one-sentence project summary "
            "from the structured profile prompt view text."
        ),
    )
    async def generate_summary(
        request: GenerateSummaryRequest,
        x_organization_id: str | None = Header(default=None),
    ) -> GenerateSummaryResponse:
        profile_text = request.profile_text.strip()
        if not profile_text:
            return GenerateSummaryResponse(summary="")

        cred = await asyncio.to_thread(llm_settings, x_organization_id)
        if not cred.api_key:
            return GenerateSummaryResponse(summary="", error="llm_not_configured")

        language = "German" if request.locale.lower().startswith("de") else "English"
        user_content = f"Write the summary in {language}.\n\n{profile_text}"

        payload = {
            "model": cred.model,
            "temperature": 0.3,
            "max_tokens": 150,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
        }

        answer = await complete(cred, payload, trace="project-summary")
        if answer.error:
            return GenerateSummaryResponse(summary="", error=answer.error)
        if answer.content is None:
            logger.warning("Summary LLM answered without text (finish_reason=%s)", answer.finish_reason)
            return GenerateSummaryResponse(summary="", error="llm_response_malformed")

        return GenerateSummaryResponse(summary=answer.content.strip())
