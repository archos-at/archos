from __future__ import annotations

from collections.abc import Iterator
from typing import Any
from typing import get_args
from typing import get_type_hints

from langchain_core.messages import BaseMessage
from pydantic import BaseModel

from agent.common import _build_checkpointer_serde
from agent.core.models import ConversationState


def _models(hint: Any) -> Iterator[type[BaseModel]]:
    if isinstance(hint, type) and issubclass(hint, BaseModel) and not issubclass(hint, BaseMessage):
        yield hint
    for part in get_args(hint):
        yield from _models(part)


def test_every_model_the_state_holds_restores_as_itself():
    serde = _build_checkpointer_serde()
    held = {model for hint in get_type_hints(ConversationState).values() for model in _models(hint)}
    assert held
    allowed = {(model.__module__, model.__name__) for model in held}
    missing = [name for name in sorted(allowed) if name not in serde._allowed_msgpack_modules]
    assert missing == [], "list it in _build_checkpointer_serde, or a checkpoint restores it as a dict"
