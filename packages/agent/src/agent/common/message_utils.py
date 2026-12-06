from __future__ import annotations

import logging
from collections.abc import Sequence

from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage

logger = logging.getLogger(__name__)


def content_to_text(content: object) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and isinstance(block.get("text"), str):
                parts.append(block["text"])
            elif isinstance(getattr(block, "text", None), str):
                parts.append(block.text)
        return "\n".join(parts)
    return str(content) if content is not None else ""


def response_text(response: object) -> str:
    if isinstance(response, BaseMessage):
        return response.text
    if isinstance(response, dict):
        return content_to_text(response.get("content"))
    return content_to_text(getattr(response, "content", response))


STEER_KEY = "steer"


def is_steer(message: object) -> bool:
    kwargs = getattr(message, "additional_kwargs", None)
    return isinstance(kwargs, dict) and STEER_KEY in kwargs


def is_question(message: object) -> bool:
    return isinstance(message, HumanMessage) and not is_steer(message)


def turn_question_index(messages: Sequence[object]) -> int | None:
    for index in range(len(messages) - 1, -1, -1):
        if is_question(messages[index]):
            return index
    return None


def turn_question(messages: Sequence[object]) -> HumanMessage | None:
    index = turn_question_index(messages)
    return messages[index] if index is not None else None  # type: ignore[return-value]


def get_latest_user_query(messages: list[BaseMessage]) -> str:
    question = turn_question(messages)
    if question is not None:
        return content_to_text(question.content)

    if messages:
        last_message = messages[-1]
        if hasattr(last_message, "content"):
            return content_to_text(last_message.content)

    logger.warning("No user message found in conversation history, returning empty string")
    return ""
