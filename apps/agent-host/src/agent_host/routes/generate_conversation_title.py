import asyncio
import logging

from fastapi import APIRouter
from fastapi import Header

from ..models.writing_requests import GenerateConversationTitleRequest
from ..models.writing_requests import GenerateConversationTitleResponse
from ._llm_call import complete_json
from ._llm_call import llm_settings

logger = logging.getLogger(__name__)

_MAX_CHARS_PER_MESSAGE = 1200
_MAX_TITLE_CHARS = 80
_FITS_A_ROW_CHARS = 32

_MAX_COMPLETION_TOKENS = 300

SYSTEM_PROMPT = (
    "You name chat conversations in an architecture office's workspace. Given the opening "
    "messages of a conversation, produce the title the person will find it by in a narrow list of chats. "
    f"Rules for the title: 2 to 4 words and at most {_FITS_A_ROW_CHARS} characters, because the list cuts the rest "
    "off. Start with the word that sets this chat apart from the others: the building part, the document, the rule "
    "or the task, never 'Question about', 'Help with' or the name of the project. Leave out what every chat here is "
    "about, such as building law. No trailing punctuation, no surrounding quotes, no markdown, Title Case is not "
    "required. Then choose 0 to 3 topic tags STRICTLY from the provided list that "
    "match the subject; if none clearly fit, return an empty tag list. "
    'Respond with ONLY a JSON object: {"title": string, "tags": string[]}.'
)


def _build_transcript(messages: list, locale_name: str) -> str:
    lines: list[str] = []
    for message in messages:
        content = (message.content or "").strip()
        if not content:
            continue
        if len(content) > _MAX_CHARS_PER_MESSAGE:
            content = content[:_MAX_CHARS_PER_MESSAGE] + "…"
        role = "User" if message.role == "user" else "Assistant"
        lines.append(f"{role}: {content}")
    return "\n\n".join(lines)


def _title_request(fallback_language: str, allowed_tags: str, transcript: str) -> str:
    return (
        f"Write the title in the language the user writes in; if that is unclear, in {fallback_language}.\n"
        f"Allowed tags: {allowed_tags}\n\nConversation:\n{transcript}"
    )


def _title_and_tags(data: dict) -> tuple[str, list[str]]:
    title = data.get("title", "")
    if not isinstance(title, str):
        raise ValueError("title is not a string")

    raw_tags = data.get("tags", [])
    tags = [t for t in raw_tags if isinstance(t, str)] if isinstance(raw_tags, list) else []
    return title, tags


def _clean_title(title: str) -> str:
    cleaned = title.strip().strip("\"'").strip()
    cleaned = cleaned.rstrip(".")
    if len(cleaned) > _MAX_TITLE_CHARS:
        cleaned = cleaned[: _MAX_TITLE_CHARS - 1].rstrip() + "…"
    return cleaned


def add_generate_conversation_title_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/generate-conversation-title",
        response_model=GenerateConversationTitleResponse,
        tags=["conversations"],
        summary="Name a conversation and assign OIB topic tags",
        description=(
            "Calls an LLM to produce a concise conversation title and 0–3 topic "
            "tags (from a closed vocabulary) for the opening exchange of a chat."
        ),
    )
    async def generate_conversation_title(
        request: GenerateConversationTitleRequest,
        x_organization_id: str | None = Header(default=None),
    ) -> GenerateConversationTitleResponse:
        language = "German" if request.locale.lower().startswith("de") else "English"
        transcript = _build_transcript(request.messages, language)
        if not transcript:
            return GenerateConversationTitleResponse(title="", tags=[])

        allowed = [t.strip() for t in request.allowed_tags if isinstance(t, str) and t.strip()]

        cred = await asyncio.to_thread(llm_settings, x_organization_id)
        if not cred.api_key:
            return GenerateConversationTitleResponse(title="", tags=[], error="llm_not_configured")

        allowed_line = ", ".join(allowed) if allowed else "(none — return an empty tags list)"
        user_content = _title_request(language, allowed_line, transcript)

        payload = {
            "model": cred.model,
            "temperature": 0.3,
            "max_tokens": _MAX_COMPLETION_TOKENS,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_content},
            ],
        }

        answer = await complete_json(cred, payload, trace="conversation-title")
        if answer.data is None:
            return GenerateConversationTitleResponse(title="", tags=[], error=answer.error)

        try:
            raw_title, raw_tags = _title_and_tags(answer.data)
        except ValueError:
            logger.warning("Conversation-title LLM returned a title that is no text")
            return GenerateConversationTitleResponse(title="", tags=[], error="llm_response_malformed")

        title = _clean_title(raw_title)
        if not title:
            logger.warning("Conversation-title LLM returned JSON without a usable title")
        allowed_set = set(allowed)
        seen: list[str] = []
        for tag in raw_tags:
            key = tag.strip().lower()
            if key in allowed_set and key not in seen:
                seen.append(key)
            if len(seen) >= 3:
                break

        return GenerateConversationTitleResponse(title=title, tags=seen)
