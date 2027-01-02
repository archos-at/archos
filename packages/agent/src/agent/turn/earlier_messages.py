from __future__ import annotations

import asyncio
import urllib.parse
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel
from pydantic import ValidationError

from agent import project_context
from agent.common import bff_http

REQUEST_TIMEOUT_SECONDS = 10

_NOT_STORED = frozenset({404, 405})


class EarlierMessage(BaseModel):
    role: Literal["user", "assistant"]
    text: str
    author: str | None = None


class _Answer(BaseModel):
    messages: list[EarlierMessage]
    more: bool


@dataclass(frozen=True)
class EarlierMessages:
    messages: tuple[EarlierMessage, ...] = ()
    more: bool = False


def _fetch(conversation_id: str, question_id: str | None, envelope: bff_http.SignedEnvelope) -> EarlierMessages:
    try:
        answer = _Answer.model_validate(
            bff_http.get_json(
                f"/api/internal/conversations/{urllib.parse.quote(conversation_id, safe='')}/messages",
                timeout=REQUEST_TIMEOUT_SECONDS,
                query={"before": question_id} if question_id else None,
                headers=envelope.headers(),
            )
        )
    except bff_http.BffRefusedError as exc:
        if exc.status in _NOT_STORED:
            return EarlierMessages()
        raise
    except ValidationError as exc:
        raise bff_http.BffMalformedResponseError("the stored messages of the conversation could not be read") from exc
    return EarlierMessages(tuple(answer.messages), answer.more)


async def load_earlier_messages(conversation_id: str) -> EarlierMessages:
    envelope = project_context.get_signed_envelope_from_context()
    if envelope is None or not conversation_id:
        return EarlierMessages()
    return await asyncio.to_thread(
        _fetch, conversation_id, project_context.get_user_message_id_from_context(), envelope
    )
