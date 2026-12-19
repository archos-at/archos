from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any
from typing import Final

BACKEND_READ_TOOLS: Final[tuple[str, ...]] = (
    "knowledge_search",
    "read_passage",
    "files_browse",
    "look",
    "ifc_measure",
    "drawing_measure",
    "dxf_measure",
    "law_lookup",
)

READ_ONLY_ANNOTATIONS: Final[dict[str, bool]] = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "idempotentHint": True,
    "openWorldHint": False,
}


_reading_only: ContextVar[bool] = ContextVar("backend_reading_only", default=False)


def is_backend_read_tool(name: str) -> bool:
    return name in BACKEND_READ_TOOLS


@contextmanager
def reading_only() -> Iterator[None]:
    token = _reading_only.set(True)
    try:
        yield
    finally:
        _reading_only.reset(token)


def writes_refused() -> bool:
    return _reading_only.get()


def describe_backend_tool(name: str, description: str, input_schema: type[Any]) -> dict[str, Any]:
    return {
        "name": name,
        "description": description,
        "inputSchema": input_schema.model_json_schema(),
        "annotations": dict(READ_ONLY_ANNOTATIONS),
    }
