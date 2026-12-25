from __future__ import annotations

import logging
import os
from collections.abc import Callable
from collections.abc import Sequence
from dataclasses import asdict
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

import httpx

from agent.common.bff_http import SignedEnvelope
from agent.common.content_screen import DETECTORS_ONLY
from agent.common.content_screen import ScreeningRules
from agent.common.content_screen import is_screening_config
from agent_host.internal_retry import is_retryable_status
from agent_host.internal_retry import send_with_retry

logger = logging.getLogger(__name__)

_PERSIST_TIMEOUT_SECONDS = 10.0


def internal_base_url() -> str | None:
    return os.environ.get("FRONTEND_INTERNAL_URL") or os.environ.get("FRONTEND_URL")


INTERNAL_TOKEN_HEADER = "X-Internal-Token"


def internal_headers() -> dict[str, str] | None:
    token = os.environ.get("INTERNAL_API_TOKEN")
    if not token:
        return None
    return {"Content-Type": "application/json", INTERNAL_TOKEN_HEADER: token}


class SaveOutcome(StrEnum):
    SAVED = "saved"
    NOT_CREATED = "not_created"
    UNAVAILABLE = "unavailable"
    DELETED = "deleted"
    NO_ACCESS = "no_access"
    REFUSED = "refused"


@dataclass(frozen=True)
class MessageWrite:
    conversation_id: str
    organization_id: str
    payload: dict[str, Any]
    envelope: SignedEnvelope | None = None

    @property
    def message_id(self) -> str:
        return self.payload["id"]

    def as_json(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_json(cls, stored: dict[str, Any]) -> MessageWrite:
        envelope = stored["envelope"]
        return cls(**{**stored, "envelope": SignedEnvelope(**envelope) if envelope else None})


def _error_code(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    code = body.get("code") if isinstance(body, dict) else None
    return code if isinstance(code, str) else None


def _save_outcome(response: httpx.Response | None) -> SaveOutcome:
    if response is None or is_retryable_status(response.status_code, retry_not_found=False):
        return SaveOutcome.UNAVAILABLE
    match response.status_code:
        case 200 | 201:
            return SaveOutcome.SAVED
        case 404 if _error_code(response) == "CONVERSATION_NOT_CREATED":
            return SaveOutcome.NOT_CREATED
        case 403 | 404:
            return SaveOutcome.NO_ACCESS
        case 410:
            return SaveOutcome.DELETED
        case _:
            return SaveOutcome.REFUSED


async def send_message_write(write: MessageWrite, *, delays: tuple[float, ...] | None = None) -> SaveOutcome:
    conversation_id = write.conversation_id
    base_url = internal_base_url()
    if not base_url:
        logger.warning(
            "Cannot persist message for %s: FRONTEND_INTERNAL_URL/FRONTEND_URL not configured",
            conversation_id,
        )
        return SaveOutcome.REFUSED
    headers = internal_headers()
    if headers is None:
        logger.warning(
            "Cannot persist message for %s: INTERNAL_API_TOKEN not configured",
            conversation_id,
        )
        return SaveOutcome.REFUSED
    if write.envelope is not None:
        headers |= write.envelope.headers()
    url = f"{base_url.rstrip('/')}/api/internal/conversations/{conversation_id}/messages"

    async def _send() -> httpx.Response:
        async with httpx.AsyncClient(timeout=_PERSIST_TIMEOUT_SECONDS) as client:
            return await client.post(url, json=write.payload, headers=headers)

    response = await send_with_retry(
        _send, label=f"Server-side persist for conversation {conversation_id}", delays=delays
    )
    outcome = _save_outcome(response)
    role = write.payload["role"]
    if outcome is SaveOutcome.SAVED:
        logger.info("Persisted %s message server-side for conversation %s", role, conversation_id)
    else:
        status = "no response" if response is None else f"HTTP {response.status_code}"
        logger.warning(
            "Server-side persist of the %s message for conversation %s failed: %s", role, conversation_id, status
        )
    return outcome


async def post_internal_conversation_message(
    *,
    conversation_id: str,
    organization_id: str | None,
    message_id: str,
    role: str,
    text: str,
    message_type: str,
    metadata: dict[str, Any] | None = None,
    created_at: str | None = None,
    envelope: SignedEnvelope | None = None,
    on_unsaved: Callable[[MessageWrite, SaveOutcome], None] | None = None,
) -> bool:
    if not organization_id:
        logger.warning(
            "Cannot persist message for %s: organization id unavailable",
            conversation_id,
        )
        return False

    payload: dict[str, Any] = {
        "organizationId": organization_id,
        "id": message_id,
        "role": role,
        "content": text,
        "messageType": message_type,
        "metadata": metadata or {},
    }
    if created_at:
        payload["createdAt"] = created_at
    write = MessageWrite(conversation_id, organization_id, payload, envelope)
    outcome = await send_message_write(write)
    if outcome is not SaveOutcome.SAVED and on_unsaved is not None:
        on_unsaved(write, outcome)
    return outcome is SaveOutcome.SAVED


async def post_internal_run_report(
    *,
    job_id: str,
    text: str,
    metadata: dict[str, Any] | None = None,
    expect_run: bool = False,
) -> str | None:
    base_url = internal_base_url()
    headers = internal_headers()
    if not base_url or headers is None:
        logger.warning("Cannot write the run report for job %s: internal API not configured", job_id)
        return None

    url = f"{base_url.rstrip('/')}/api/internal/runs/by-job/{job_id}/report"
    payload: dict[str, Any] = {"content": text, "metadata": metadata or {}}

    async def _send() -> httpx.Response:
        async with httpx.AsyncClient(timeout=_PERSIST_TIMEOUT_SECONDS) as client:
            return await client.post(url, json=payload, headers=headers)

    response = await send_with_retry(_send, label=f"Run report for job {job_id}", retry_not_found=expect_run)
    if response is None:
        logger.warning("Failed to write the run report for job %s", job_id)
        return None

    if response.status_code == 404:
        logger.debug("Job %s has no run message; the thread turn is written the old way", job_id)
        return None
    if response.status_code not in (200, 201):
        logger.warning("Run report for job %s returned HTTP %s", job_id, response.status_code)
        return None
    logger.info("Wrote the report into the run message for job %s", job_id)
    try:
        message_id = response.json().get("messageId")
    except Exception:  # noqa: BLE001 — the write happened; a missing id costs only the ledger's link
        message_id = None
    return message_id if isinstance(message_id, str) else ""


def turn_steps_path(conversation_id: str, turn_id: str) -> str:
    return f"/api/internal/conversations/{conversation_id}/messages/{turn_id}/steps"


async def post_internal_turn_steps(
    conversation_id: str,
    organization_id: str | None,
    turn_id: str,
    frames: Sequence[dict[str, Any]],
    *,
    retry_not_found: bool = False,
    interrupted: bool = False,
) -> bool:
    base_url = internal_base_url()
    headers = internal_headers()
    if not base_url or headers is None or not organization_id:
        logger.warning("Cannot store the Herleitung of turn %s: no internal API or organization", turn_id)
        return False
    url = f"{base_url.rstrip('/')}{turn_steps_path(conversation_id, turn_id)}"
    payload: dict[str, Any] = {"organizationId": organization_id, "frames": list(frames)}
    if interrupted:
        payload["interrupted"] = True

    async def _send() -> httpx.Response:
        async with httpx.AsyncClient(timeout=_PERSIST_TIMEOUT_SECONDS) as client:
            return await client.put(url, json=payload, headers=headers)

    response = await send_with_retry(_send, label=f"Herleitung of turn {turn_id}", retry_not_found=retry_not_found)
    if response is None or response.status_code not in (200, 201):
        status = "no response" if response is None else f"HTTP {response.status_code}"
        logger.warning("Storing the Herleitung of turn %s failed: %s", turn_id, status)
        return False
    logger.info("Stored the Herleitung of turn %s of conversation %s", turn_id, conversation_id)
    return True


_OUTCOME_TIMEOUT_SECONDS = 5.0

TURN_OUTCOME_PATH = "/api/internal/turns/outcome"


async def post_internal_turn_outcome(
    *, conversation_id: str, turn_id: str, outcome: str, reason: str | None = None
) -> bool:
    base_url = internal_base_url()
    headers = internal_headers()
    if not base_url or headers is None:
        logger.warning("Cannot report the outcome of turn %s: internal API not configured", turn_id)
        return False
    payload: dict[str, Any] = {"conversationId": conversation_id, "turnId": turn_id, "outcome": outcome}
    if reason:
        payload["reason"] = reason
    url = f"{base_url.rstrip('/')}{TURN_OUTCOME_PATH}"

    async def _send() -> httpx.Response:
        async with httpx.AsyncClient(timeout=_OUTCOME_TIMEOUT_SECONDS) as client:
            return await client.post(url, json=payload, headers=headers)

    response = await send_with_retry(_send, label=f"Outcome of turn {turn_id}")
    if response is None:
        logger.warning("Failed to report the outcome of turn %s of conversation %s", turn_id, conversation_id)
        return False
    if response.status_code not in (200, 201):
        logger.warning("The outcome of turn %s returned HTTP %s", turn_id, response.status_code)
        return False
    logger.info("Reported turn %s of conversation %s as %s", turn_id, conversation_id, outcome)
    return True


_CHAT_SCREENING_TIMEOUT_SECONDS = 3.0


@dataclass(frozen=True)
class ChatScreening:
    rules: ScreeningRules | None
    from_office: bool


CHAT_SCREENING_FALLBACK = ChatScreening(rules=DETECTORS_ONLY, from_office=False)


def chat_screening_from(body: object) -> ChatScreening:
    if not isinstance(body, dict) or not isinstance(body.get("enabled"), bool):
        return CHAT_SCREENING_FALLBACK
    if body["enabled"] is False:
        return ChatScreening(rules=None, from_office=True)
    if not is_screening_config(body):
        return CHAT_SCREENING_FALLBACK
    return ChatScreening(
        rules=ScreeningRules.build(body.get("content_terms") or [], body.get("detectors") or []),
        from_office=True,
    )


async def chat_screening_for(organization_id: str | None) -> ChatScreening:
    base_url = internal_base_url()
    headers = internal_headers()
    if not base_url or headers is None or not organization_id:
        logger.info("Chat screening uses every detector: no organization or internal API to ask")
        return CHAT_SCREENING_FALLBACK
    url = f"{base_url.rstrip('/')}/api/internal/chat-screening"
    try:
        async with httpx.AsyncClient(timeout=_CHAT_SCREENING_TIMEOUT_SECONDS) as client:
            response = await client.get(url, params={"organizationId": organization_id}, headers=headers)
        body = response.json() if response.status_code == 200 else None
    except Exception:  # noqa: BLE001 — any failure screens with every detector; the reason is logged
        logger.warning("Reading the chat screening of organization %s failed", organization_id, exc_info=True)
        return CHAT_SCREENING_FALLBACK
    screening = chat_screening_from(body)
    if not screening.from_office:
        logger.warning("Chat screening uses every detector: the BFF answered HTTP %s", response.status_code)
    return screening
