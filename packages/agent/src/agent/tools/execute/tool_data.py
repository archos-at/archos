from __future__ import annotations

import json
import logging
import re
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any

from agent import project_context
from agent.common.tool_facts import noted_facts

from ..documents import draft_store
from ..documents.scratch import LARGE_RESULTS_ROOT
from ..documents.scratch import delete_conversation_scratch
from ..documents.scratch import write_scratch
from .runner_client import WORKSPACE
from .workspace_files import size_text

logger = logging.getLogger(__name__)

INPUT_DIR = f"{WORKSPACE}in/"

MAX_DATA_BYTES = 8 * 1024 * 1024

ERASED_KEY = "erased"

CUT_VALUE = "execute-value"

FETCHED_DIR = "fetched/"

WORKSPACE_ABOUT: dict[str, str] = {
    "project-profile-get": "Projektprofil",
    "project-get": "Projektdaten",
    "project-overview-get": "Projektübersicht",
}


def data_namespace(conversation_id: str) -> tuple[str, str, str]:
    return ("conversation", conversation_id, "tool-data")


@dataclass(frozen=True)
class ToolData:
    tool: str
    operation: str
    about: str
    content: dict[str, Any] | None
    rows: int | None = None
    row_noun: str = "rows"
    model: str | None = None
    provenance: str = ""
    file: dict[str, str] | None = None


def _document(data: ToolData, path: str) -> bytes:
    document = {
        "path": path,
        "tool": data.tool,
        "operation": data.operation,
        "about": data.about,
        "model": data.model,
        "provenance": data.provenance,
        "rows": data.rows,
        "result": data.content,
    }
    return json.dumps(document, ensure_ascii=False, default=str).encode("utf-8")


def _count(data: ToolData, size: int) -> str:
    rows = f"{data.rows} {data.row_noun}, " if data.rows is not None else ""
    return f"{rows}{size_text(size)}"


_handed_to_the_door: ContextVar[list[ToolData] | None] = ContextVar("handed_to_the_door", default=None)


@contextmanager
def handing_tool_data_to_the_door() -> Iterator[list[ToolData]]:
    handed: list[ToolData] = []
    token = _handed_to_the_door.set(handed)
    try:
        yield handed
    finally:
        _handed_to_the_door.reset(token)


async def keep_tool_data(data: ToolData) -> str:
    handed = _handed_to_the_door.get()
    if handed is not None:
        handed.append(data)
        return ""
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        return f"The file {data.file['name']} was not kept: this run has no working directory." if data.file else ""
    filed = await _keep_file(conversation_id, data.file["name"], data.file["text"].encode("utf-8")) if data.file else ""
    if data.content is None:
        return filed
    try:
        kept = await _keep_in_scratch(conversation_id, data)
    except Exception:
        logger.warning("A %s result could not be kept for execute", data.tool, exc_info=True)
        return filed
    return "\n".join(line for line in (filed, kept) if line)


async def keep_fetched_file(name: str, body: bytes) -> str:
    safe = re.sub(r"[/\\\x00-\x1f]+|\.{2,}", "_", name).strip(". ") or "file"
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        return f"The file {safe} was not kept: this run has no working directory. The person did not get it."
    return await _keep_file(conversation_id, f"{FETCHED_DIR}{safe}", body)


async def _keep_file(conversation_id: str, name: str, body: bytes) -> str:
    path = f"{draft_store.DRAFT_ROOT}{name}"
    try:
        if await is_erased(conversation_id):
            return ""
        backend = await draft_store.get_draft_backend(conversation_id)
        refused = await backend.awrite_run_file(path, body)
        if await is_erased(conversation_id):
            await backend.aerase()
            return ""
    except Exception:
        logger.warning("The file %s could not be kept", name, exc_info=True)
        refused = "the working directory could not be reached."
    if refused:
        return f"The file {name} was not kept, so the person did not get it: {refused}"
    return (
        f"The file is at {path} ({size_text(len(body))}), unseen by the person: present_draft shows it, and "
        "`conversation-message-change` `act: draft-file` puts it into the project when asked."
    )


def scratch_result_path(data: ToolData) -> str:
    operation = re.sub(r"[^a-z0-9]+", "-", data.operation.lower()).strip("-") or "result"
    return f"{LARGE_RESULTS_ROOT}{data.tool}-{operation}-{uuid.uuid4().hex[:8]}.json"


async def _written(conversation_id: str, path: str, text: str) -> bool:
    store = await draft_store.get_draft_store()
    if await is_erased(conversation_id):
        return False
    refused = await write_scratch(store, conversation_id, path, text)
    if refused:
        logger.warning("A result could not be kept at %s: %s", path, refused)
        return False
    if await is_erased(conversation_id):
        await delete_conversation_scratch(store, conversation_id)
        return False
    return True


async def keep_cut_text(conversation_id: str, text: str) -> str | None:
    path = f"{LARGE_RESULTS_ROOT}{CUT_VALUE}-{uuid.uuid4().hex[:8]}.txt"
    if len(text.encode("utf-8")) > MAX_DATA_BYTES:
        return None
    try:
        return path if await _written(conversation_id, path, text) else None
    except Exception:
        logger.warning("The cut part of a run's value could not be kept", exc_info=True)
        return None


async def _keep_in_scratch(conversation_id: str, data: ToolData) -> str:
    path = scratch_result_path(data)
    body = _document(data, path)
    if len(body) > MAX_DATA_BYTES:
        return (
            f"This result is too large to hand to execute ({size_text(len(body))}, at most "
            f"{MAX_DATA_BYTES // (1024 * 1024)} MB): narrow the query to hand it over."
        )
    if not await _written(conversation_id, path, body.decode()):
        return ""
    noted_facts().data_path = path
    return (
        f"Full result ({_count(data, len(body))}) at {path}: read_file reads it, and "
        f'execute(data=["{path}"]) reads every row of it exactly, as JSON under {INPUT_DIR}; do not copy these '
        "figures into code."
    )


async def _drop_all(store: Any, namespace: tuple[str, ...], keep: frozenset[str] = frozenset()) -> int:
    seen: set[str] = set(keep)
    dropped = 0
    while True:
        page = await store.asearch(namespace, limit=100)
        keys = [item.key for item in page if item.key not in seen]
        if not keys:
            return dropped
        seen.update(keys)
        for key in keys:
            await store.adelete(namespace, key)
            dropped += key != ERASED_KEY


async def is_erased(conversation_id: str) -> bool:
    store = await draft_store.get_draft_store()
    return await store.aget(data_namespace(conversation_id), ERASED_KEY) is not None


async def delete_conversation_tool_data(conversation_id: str) -> int:
    store = await draft_store.get_draft_store()
    namespace = data_namespace(conversation_id)
    await store.aput(namespace, ERASED_KEY, {"erased": True})
    dropped = await _drop_all(store, namespace, frozenset({ERASED_KEY}))
    return dropped + await delete_conversation_scratch(store, conversation_id)
