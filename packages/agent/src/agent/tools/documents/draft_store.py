from __future__ import annotations

import asyncio
import base64
import logging
import os
import unicodedata
from dataclasses import dataclass
from dataclasses import field
from datetime import UTC
from datetime import datetime

from deepagents.backends.protocol import EditResult
from deepagents.backends.protocol import WriteResult
from deepagents.backends.store import StoreBackend
from langgraph.store.base import BaseStore
from langgraph.store.base import Item

from agent.common import is_postgres_dsn

from ..execute.runner_client import WORKSPACE as RUN_WORKSPACE
from .cards import emit_draft_card
from .draft_legacy import DRAFT_ROOT
from .draft_legacy import LEGACY_DRAFT_ROOT
from .draft_legacy import rename_legacy_draft_keys
from .draft_values import BASE64
from .draft_values import DERIVED_FROM_KEY
from .draft_values import derived_from_value
from .draft_values import draft_bytes
from .draft_values import stored_bytes
from .draft_values import stored_size

logger = logging.getLogger(__name__)

MAX_DRAFT_BYTES = 256 * 1024

MAX_RUN_FILE_BYTES = 25 * 1024 * 1024


VERSION_KEY = "grid_draft_version"

FILED_DOCUMENT_KEY = "grid_filed_document_id"
FILED_VERSION_KEY = "grid_filed_version_id"
FILED_HASH_KEY = "grid_filed_content_hash"
FILED_STATE_KEY = "grid_filed_state"

FILING_KEYS = (FILED_DOCUMENT_KEY, FILED_VERSION_KEY, FILED_HASH_KEY, FILED_STATE_KEY)

FILED_AT_DRAFT_VERSION_KEY = "grid_filed_at_draft_version"

FILED_KIND_KEY = "filed_kind"

FILED_AS_REVISION = "revision"

MADE_BY_KEY = "made_by"

PRESENTED_KEY = "presented"

PRESENTED_TITLE_KEY = "presented_title"

MADE_BY_RUN = "execute"

MADE_BY_VIEW = "view"

_DRAFT_ROOT_BARE = DRAFT_ROOT.rstrip("/")

_PAGE_SIZE = 100

_DSN_ENV = "CHECKPOINT_DB"

_stores: dict[str, BaseStore] = {}
_store_lock = asyncio.Lock()


def draft_namespace(conversation_id: str) -> tuple[str, str, str]:
    return ("conversation", conversation_id, "drafts")


def modernize_draft_path(path: str) -> str:
    candidate = path.strip()
    legacy_bare = LEGACY_DRAFT_ROOT.rstrip("/")
    if candidate == legacy_bare or candidate.startswith(LEGACY_DRAFT_ROOT):
        return DRAFT_ROOT.rstrip("/") + candidate[len(legacy_bare) :]
    if candidate == legacy_bare.lstrip("/") or candidate.startswith(LEGACY_DRAFT_ROOT.lstrip("/")):
        return DRAFT_ROOT.rstrip("/") + "/" + candidate[len(legacy_bare) :].lstrip("/")
    return path


def draft_path(path: str) -> str:
    candidate = modernize_draft_path(path.strip())
    if candidate.startswith(RUN_WORKSPACE):
        return DRAFT_ROOT + candidate[len(RUN_WORKSPACE) :]
    return candidate


def normalize_draft_text(text: str) -> str:
    if not text:
        return text
    return unicodedata.normalize("NFC", text)


@dataclass(frozen=True)
class DraftUsage:
    total_bytes: int
    content: str | None
    version: int
    filing: dict[str, str] = field(default_factory=dict)
    filed_at_version: int = 0
    encoding: str = "utf-8"
    file_bytes: int = 0
    made_by: str = ""
    derived_from: dict[str, str] = field(default_factory=dict)
    filed_kind: str = ""

    @property
    def is_binary(self) -> bool:
        return self.encoding == BASE64

    @property
    def filed_unchanged(self) -> bool:
        return bool(self.filing.get(FILED_DOCUMENT_KEY)) and 0 < self.filed_at_version == self.version


def filing_from_value(value: dict) -> dict[str, str]:
    return {key: value[key] for key in FILING_KEYS if isinstance(value.get(key), str) and value[key]}


def own_keys(value: dict) -> dict:
    keys = (
        *FILING_KEYS,
        FILED_AT_DRAFT_VERSION_KEY,
        FILED_KIND_KEY,
        MADE_BY_KEY,
        DERIVED_FROM_KEY,
        PRESENTED_KEY,
        PRESENTED_TITLE_KEY,
    )
    return {key: value[key] for key in keys if key in value}


def is_presented(value: dict) -> bool:
    return bool(value.get(PRESENTED_KEY)) or bool(filing_from_value(value))


def show_draft(file_path: str, value: dict, *, removed: bool = False) -> bool:
    if not is_presented(value):
        return False
    binary = value.get("encoding") == BASE64 or value.get(MADE_BY_KEY) == MADE_BY_RUN
    raw = value.get("content")
    text = "\n".join(raw) if isinstance(raw, list) else str(raw or "")
    return emit_draft_card(
        path=file_path,
        content="" if binary else text,
        version=int(value.get(VERSION_KEY) or 1),
        filing=filing_from_value(value),
        title=str(value.get(PRESENTED_TITLE_KEY) or "") or None,
        size=stored_size(value) if binary else None,
        filed_at_version=int(value.get(FILED_AT_DRAFT_VERSION_KEY) or 0),
        derived_from=derived_from_value(value),
        removed=removed,
        view=value.get(MADE_BY_KEY) == MADE_BY_VIEW,
    )


def filing_record(body: dict) -> dict[str, str]:
    version = body.get("version")
    version = version if isinstance(version, dict) else {}
    return {
        FILED_DOCUMENT_KEY: str(body.get("documentId") or version.get("documentId") or ""),
        FILED_VERSION_KEY: str(body.get("versionId") or version.get("id") or ""),
        FILED_HASH_KEY: str(body.get("contentHash") or version.get("contentHash") or ""),
        FILED_STATE_KEY: str(body.get("state") or version.get("state") or ""),
    }


def usage_from_items(items: list[Item], file_path: str) -> DraftUsage:
    total = 0
    file_bytes = 0
    content: str | None = None
    version = 0
    encoding = "utf-8"
    filing: dict[str, str] = {}
    filed_at_version = 0
    made_by = ""
    derived_from: dict[str, str] = {}
    filed_kind = ""
    for item in items:
        raw = item.value.get("content")
        text = "\n".join(raw) if isinstance(raw, list) else str(raw or "")
        size = stored_size(item.value)
        file_bytes += size
        if item.value.get("encoding") != BASE64 and item.value.get(MADE_BY_KEY) != MADE_BY_RUN:
            total += size
        if str(item.key) == file_path:
            content = text
            encoding = str(item.value.get("encoding") or "utf-8")
            version = int(item.value.get(VERSION_KEY) or 0)
            filing = filing_from_value(item.value)
            filed_at_version = int(item.value.get(FILED_AT_DRAFT_VERSION_KEY) or 0)
            made_by = str(item.value.get(MADE_BY_KEY) or "")
            derived_from = derived_from_value(item.value)
            filed_kind = str(item.value.get(FILED_KIND_KEY) or "")
    return DraftUsage(
        total_bytes=total,
        content=content,
        version=version,
        filing=filing,
        filed_at_version=filed_at_version,
        encoding=encoding,
        file_bytes=file_bytes,
        made_by=made_by,
        derived_from=derived_from,
        filed_kind=filed_kind,
    )


RUN_TEXT_SUFFIXES = (".md", ".txt", ".csv", ".json", ".svg", ".html", ".xml", ".js", ".mjs", ".ts")

MAX_RUN_TEXT_BYTES = 64 * 1024


def run_file_value(file_path: str, data: bytes) -> dict:
    if file_path.lower().endswith(RUN_TEXT_SUFFIXES) and len(data) <= MAX_RUN_TEXT_BYTES:
        try:
            return {"content": normalize_draft_text(data.decode("utf-8")), "encoding": "utf-8"}
        except UnicodeDecodeError:
            pass
    return {"content": base64.b64encode(data).decode("ascii"), "encoding": BASE64}


def path_refusal(file_path: str) -> str | None:
    normalized = file_path.rstrip("/") or "/"
    if ".." not in file_path and (normalized == _DRAFT_ROOT_BARE or normalized.startswith(f"{_DRAFT_ROOT_BARE}/")):
        return None
    return (
        f"Cannot write to {file_path} because this conversation's working directory only holds "
        f"files under {DRAFT_ROOT}. List `{DRAFT_ROOT}` with `ls`, then read the draft with "
        f"`read_file` on its `{DRAFT_ROOT}<name>.md` path."
    )


def _root_write_refusal(file_path: str) -> str | None:
    if (file_path.rstrip("/") or "/") != _DRAFT_ROOT_BARE:
        return None
    return (
        f"Cannot write to {file_path} because it is this conversation's working directory, "
        f"not a file. Write to {DRAFT_ROOT}<name>.md instead."
    )


def ceiling_refusal(projected_bytes: int, file_path: str) -> str | None:
    if projected_bytes <= MAX_DRAFT_BYTES:
        return None
    return (
        f"Cannot write to {file_path} because this conversation's working directory would exceed its "
        f"limit of {MAX_DRAFT_BYTES // 1024} KB ({projected_bytes // 1024} KB after this change). "
        "Shorten the document, or edit the existing file instead of writing another copy."
    )


def _overwrite_refusal(usage: DraftUsage, file_path: str) -> str | None:
    if usage.content is None:
        return None
    return (
        f"Cannot write to {file_path} because it already exists. "
        "Read it and revise it with `edit_file`, or write to a new path."
    )


def write_refusal(usage: DraftUsage, file_path: str, content: str) -> str | None:
    refusal = path_refusal(file_path)
    if refusal is not None:
        return refusal
    refusal = _root_write_refusal(file_path)
    if refusal is not None:
        return refusal
    refusal = _overwrite_refusal(usage, file_path)
    if refusal is not None:
        return refusal
    projected = usage.total_bytes - draft_bytes(usage.content or "") + draft_bytes(content)
    return ceiling_refusal(projected, file_path)


def edit_refusal(
    usage: DraftUsage, file_path: str, old_string: str, new_string: str, *, replace_all: bool
) -> str | None:
    refusal = path_refusal(file_path)
    if refusal is not None:
        return refusal
    refusal = _root_write_refusal(file_path)
    if refusal is not None:
        return refusal
    if usage.content is None:
        return None
    if usage.is_binary:
        return (
            f"Cannot edit {file_path} because it is a binary file a script wrote. "
            "Change it by running a script with `execute` that reads it and writes it again."
        )
    occurrences = usage.content.count(old_string) if replace_all else 1
    growth = occurrences * (draft_bytes(new_string) - draft_bytes(old_string))
    return ceiling_refusal(usage.total_bytes + growth, file_path)


class DraftBackend(StoreBackend):
    def __init__(self, *, store: BaseStore, conversation_id: str) -> None:
        super().__init__(store=store, namespace=lambda _runtime: draft_namespace(conversation_id))
        self.conversation_id = conversation_id

    def _usage(self, file_path: str) -> DraftUsage:
        store = self._get_store()
        namespace = self._get_namespace()
        items = self._search_store_paginated(store, namespace, page_size=_PAGE_SIZE)
        return usage_from_items(items, file_path)

    async def ausage(self, file_path: str) -> DraftUsage:
        store = self._get_store()
        namespace = self._get_namespace()
        items: list[Item] = []
        offset = 0
        while True:
            page = await store.asearch(namespace, limit=_PAGE_SIZE, offset=offset)
            items.extend(page)
            if len(page) < _PAGE_SIZE:
                break
            offset += _PAGE_SIZE
        return usage_from_items(items, file_path)

    def _own(self, file_path: str) -> dict:
        item = self._get_store().get(self._get_namespace(), file_path)
        return own_keys(item.value) if item is not None else {}

    async def _aown(self, file_path: str) -> dict:
        item = await self._get_store().aget(self._get_namespace(), file_path)
        return own_keys(item.value) if item is not None else {}

    def _record(self, file_path: str, version: int, own: dict) -> None:
        store = self._get_store()
        namespace = self._get_namespace()
        item = store.get(namespace, file_path)
        if item is None:
            return
        value = {**item.value, **own, VERSION_KEY: version}
        store.put(namespace, file_path, value)
        show_draft(file_path, value)

    async def _arecord(self, file_path: str, version: int, own: dict) -> None:
        store = self._get_store()
        namespace = self._get_namespace()
        item = await store.aget(namespace, file_path)
        if item is None:
            return
        value = {**item.value, **own, VERSION_KEY: version}
        await store.aput(namespace, file_path, value)
        show_draft(file_path, value)

    async def arecord_filing(
        self,
        file_path: str,
        filing: dict[str, str],
        *,
        draft_version: int | None = None,
        kind: str | None = None,
    ) -> None:
        store = self._get_store()
        namespace = self._get_namespace()
        item = await store.aget(namespace, file_path)
        if item is None:
            return
        value = {**item.value, **filing}
        if draft_version is not None:
            value[FILED_AT_DRAFT_VERSION_KEY] = draft_version
        if kind is not None:
            value.pop(FILED_KIND_KEY, None)
            value.update({FILED_KIND_KEY: kind} if kind else {})
        await store.aput(namespace, file_path, value)

    def write(self, file_path: str, content: str) -> WriteResult:
        text = normalize_draft_text(content)
        usage = self._usage(file_path)
        refusal = write_refusal(usage, file_path, text)
        if refusal is not None:
            return WriteResult(error=refusal)
        own = self._own(file_path)
        result = super().write(file_path, text)
        if result.error is None:
            self._record(file_path, usage.version + 1, own)
        return result

    async def awrite(self, file_path: str, content: str) -> WriteResult:
        text = normalize_draft_text(content)
        usage = await self.ausage(file_path)
        refusal = write_refusal(usage, file_path, text)
        if refusal is not None:
            return WriteResult(error=refusal)
        own = await self._aown(file_path)
        result = await super().awrite(file_path, text)
        if result.error is None:
            await self._arecord(file_path, usage.version + 1, own)
        return result

    def edit(
        self,
        file_path: str,
        old_string: str,
        new_string: str,
        replace_all: bool = False,  # noqa: FBT001, FBT002 - positional, to match the backend protocol
    ) -> EditResult:
        old_text = normalize_draft_text(old_string)
        new_text = normalize_draft_text(new_string)
        usage = self._usage(file_path)
        refusal = edit_refusal(usage, file_path, old_text, new_text, replace_all=replace_all)
        if refusal is not None:
            return EditResult(error=refusal)
        own = self._own(file_path)
        result = super().edit(file_path, old_text, new_text, replace_all)
        if result.error is None:
            self._record(file_path, usage.version + 1, own)
        return result

    async def aedit(
        self,
        file_path: str,
        old_string: str,
        new_string: str,
        replace_all: bool = False,  # noqa: FBT001, FBT002 - positional, to match the backend protocol
    ) -> EditResult:
        old_text = normalize_draft_text(old_string)
        new_text = normalize_draft_text(new_string)
        usage = await self.ausage(file_path)
        refusal = edit_refusal(usage, file_path, old_text, new_text, replace_all=replace_all)
        if refusal is not None:
            return EditResult(error=refusal)
        own = await self._aown(file_path)
        result = await super().aedit(file_path, old_text, new_text, replace_all)
        if result.error is None:
            await self._arecord(file_path, usage.version + 1, own)
        return result

    async def afiles(self) -> list[tuple[str, bytes]]:
        store = self._get_store()
        namespace = self._get_namespace()
        files: list[tuple[str, bytes]] = []
        offset = 0
        while True:
            page = await store.asearch(namespace, limit=_PAGE_SIZE, offset=offset)
            files.extend((str(item.key), stored_bytes(item.value)) for item in page)
            if len(page) < _PAGE_SIZE:
                break
            offset += _PAGE_SIZE
        return files

    async def aread_file(self, file_path: str) -> bytes | None:
        item = await self._get_store().aget(self._get_namespace(), file_path)
        return stored_bytes(item.value) if item is not None else None

    async def aread_bytes(self, file_path: str) -> tuple[bytes, DraftUsage] | None:
        usage = await self.ausage(file_path)
        if usage.content is None:
            return None
        data = base64.b64decode(usage.content) if usage.is_binary else usage.content.encode("utf-8")
        return data, usage

    async def awrite_run_file(
        self,
        file_path: str,
        data: bytes,
        *,
        derived_from: dict[str, str] | None = None,
        over_version: int | None = None,
    ) -> str | None:
        refusal = path_refusal(file_path) or _root_write_refusal(file_path)
        if refusal is not None:
            return refusal
        usage = await self.ausage(file_path)
        if over_version is not None and usage.version != over_version:
            return (
                f"{file_path} was changed while the script ran, so the script's copy was not kept over it. "
                "Read the file as it is now and run the script again."
            )
        store = self._get_store()
        namespace = self._get_namespace()
        existing = await store.aget(namespace, file_path)
        kept = dict(existing.value) if existing is not None else {}
        projected = usage.file_bytes - (stored_size(kept) if existing is not None else 0) + len(data)
        if projected > MAX_RUN_FILE_BYTES:
            return (
                f"Cannot keep {file_path} because this conversation's files would exceed "
                f"{MAX_RUN_FILE_BYTES // (1024 * 1024)} MB. Write fewer or smaller files."
            )
        now = datetime.now(UTC).isoformat()
        origin = derived_from or derived_from_value(kept)
        value = {
            **kept,
            **run_file_value(file_path, data),
            **({DERIVED_FROM_KEY: origin} if origin else {}),
            "created_at": kept.get("created_at", now),
            "modified_at": now,
            VERSION_KEY: usage.version + 1,
            MADE_BY_KEY: MADE_BY_RUN,
        }
        await store.aput(namespace, file_path, value)
        show_draft(file_path, value)
        return None

    async def ashow(self, file_path: str, content: str, title: str) -> str | None:
        text = normalize_draft_text(content)
        refusal = path_refusal(file_path) or _root_write_refusal(file_path)
        if refusal is not None:
            return refusal
        usage = await self.ausage(file_path)
        if usage.content is not None and usage.made_by != MADE_BY_VIEW:
            return (
                f"Cannot show a view at {file_path} because a file already exists there. "
                "Pick another path for the view."
            )
        stored = draft_bytes(usage.content) if usage.content is not None else 0
        refusal = ceiling_refusal(usage.total_bytes - stored + draft_bytes(text), file_path)
        if refusal is not None:
            return refusal
        own = {**(await self._aown(file_path)), MADE_BY_KEY: MADE_BY_VIEW}
        result = await super().awrite(file_path, text)
        if result.error is not None:
            return result.error
        await self._arecord(file_path, usage.version + 1, {**own, PRESENTED_KEY: True, PRESENTED_TITLE_KEY: title})
        return None

    async def apresent(self, file_path: str, title: str = "") -> dict | None:
        store = self._get_store()
        namespace = self._get_namespace()
        item = await store.aget(namespace, file_path)
        if item is None:
            return None
        value = {**item.value, PRESENTED_KEY: True}
        value.pop(PRESENTED_TITLE_KEY, None)
        value.update({PRESENTED_TITLE_KEY: title} if title else {})
        await store.aput(namespace, file_path, value)
        show_draft(file_path, value)
        return value

    async def aremove(self, file_path: str, *, version: int | None = None) -> bool:
        store = self._get_store()
        namespace = self._get_namespace()
        existing = await store.aget(namespace, file_path)
        if existing is None:
            return False
        if version is not None and int(existing.value.get(VERSION_KEY) or 0) != version:
            return False
        await store.adelete(namespace, file_path)
        show_draft(file_path, existing.value, removed=True)
        return True

    async def aversions(self, paths: list[str]) -> dict[str, int]:
        store = self._get_store()
        namespace = self._get_namespace()
        items = [(path, await store.aget(namespace, path)) for path in paths]
        return {path: int(item.value.get(VERSION_KEY) or 0) for path, item in items if item is not None}

    async def afilings(self, paths: list[str]) -> dict[str, dict[str, str]]:
        store = self._get_store()
        namespace = self._get_namespace()
        filings: dict[str, dict[str, str]] = {}
        for path in paths:
            item = await store.aget(namespace, path)
            filing = filing_from_value(item.value) if item is not None else {}
            if filing:
                filings[path] = filing
        return filings

    async def aerase(self) -> int:
        return await _erase(self._get_store(), self._get_namespace())


async def _build_store(dsn: str) -> BaseStore:
    if not is_postgres_dsn(dsn):
        logger.warning(
            "No Postgres checkpoint DSN (%s=%r): the chat working directory is in memory, "
            "so drafts do not survive a restart of this process.",
            _DSN_ENV,
            dsn,
        )
        from langgraph.store.memory import InMemoryStore

        return InMemoryStore()

    from langgraph.store.postgres import AsyncPostgresStore

    from agent.common import get_checkpoint_pool
    from agent.knowledge.leader_lock import keyed_lock_async

    store = AsyncPostgresStore(get_checkpoint_pool(dsn))
    async with keyed_lock_async("langgraph-setup:store"):
        await store.setup()
    await rename_legacy_draft_keys(store)
    logger.info("Chat working directory on Postgres store (shared checkpoint pool).")
    return store


async def get_draft_store(dsn: str | None = None) -> BaseStore:
    key = dsn if dsn is not None else os.environ.get(_DSN_ENV, "")
    store = _stores.get(key)
    if store is not None:
        return store
    async with _store_lock:
        store = _stores.get(key)
        if store is not None:
            return store
        store = await _build_store(key)
        _stores[key] = store
        return store


async def get_draft_backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
    return DraftBackend(store=await get_draft_store(dsn), conversation_id=conversation_id)


async def delete_conversation_drafts(conversation_id: str, dsn: str | None = None) -> int:
    dropped = await _erase(await get_draft_store(dsn), draft_namespace(conversation_id))
    logger.info("Working directory of conversation %s dropped: %d file(s)", conversation_id, dropped)
    return dropped


async def _erase(store: BaseStore, namespace: tuple[str, ...]) -> int:
    seen: set[str] = set()
    while True:
        page = await store.asearch(namespace, limit=_PAGE_SIZE)
        keys = [item.key for item in page if item.key not in seen]
        if not keys:
            return len(seen)
        seen.update(keys)
        for key in keys:
            await store.adelete(namespace, key)


def reset_draft_stores() -> None:
    _stores.clear()
