from __future__ import annotations

import logging
from collections.abc import Callable

from deepagents.backends import CompositeBackend
from deepagents.backends import StoreBackend
from deepagents.backends.protocol import BackendProtocol
from deepagents.backends.protocol import EditResult
from deepagents.backends.protocol import GlobResult
from deepagents.backends.protocol import GrepResult
from deepagents.backends.protocol import LsResult
from deepagents.backends.protocol import ReadResult
from deepagents.backends.protocol import WriteResult
from deepagents.backends.utils import create_file_data
from deepagents.backends.utils import slice_read_response
from langgraph.store.base import BaseStore

from agent.skills import SKILLS_ROOT
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.filesystem import NO_DRAFTS
from agent.tools.documents.filesystem import _DraftRoute
from agent.tools.documents.filesystem import _NoEstate

from .runtime import DeepTurn
from .runtime import current_deep_turn

logger = logging.getLogger(__name__)

MEMORY_ROOT = "/memory/"
LARGE_RESULTS_ROOT = "/large_tool_results/"
HISTORY_ROOT = "/conversation_history/"
SCRATCH_ROOTS = (LARGE_RESULTS_ROOT, HISTORY_ROOT)

NO_SKILLS = "This turn offers no skills: /skills/ is empty."
NO_CONVERSATION = "This turn has no conversation, so it keeps no offloaded results or history."
READ_ONLY = "is read-only"


def scratch_namespace(conversation_id: str, root: str | None = None) -> tuple[str, ...]:
    base = ("conversation", conversation_id, "scratch")
    return (*base, root.strip("/")) if root else base


class _Refused(BackendProtocol):
    def __init__(self, reason: str) -> None:
        self.reason = reason

    def ls(self, path: str) -> LsResult:
        return LsResult(error=self.reason)

    def read(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        return ReadResult(error=self.reason)

    def write(self, file_path: str, content: str) -> WriteResult:
        return WriteResult(error=self.reason)

    def edit(self, file_path: str, old_string: str, new_string: str, replace_all: bool = False) -> EditResult:  # noqa: FBT001, FBT002
        return EditResult(error=self.reason)

    def glob(self, pattern: str, path: str | None = None) -> GlobResult:
        return GlobResult(matches=[])

    def grep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        return GrepResult(matches=[])


class _TurnRoute(BackendProtocol):
    def __init__(self, resolve: Callable[[DeepTurn | None], BackendProtocol]) -> None:
        self._resolve = resolve

    def target(self) -> BackendProtocol:
        return self._resolve(current_deep_turn())

    def ls(self, path: str) -> LsResult:
        return self.target().ls(path)

    async def als(self, path: str) -> LsResult:
        return await self.target().als(path)

    def read(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        return self.target().read(file_path, offset, limit)

    async def aread(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        return await self.target().aread(file_path, offset, limit)

    def write(self, file_path: str, content: str) -> WriteResult:
        return self.target().write(file_path, content)

    async def awrite(self, file_path: str, content: str) -> WriteResult:
        return await self.target().awrite(file_path, content)

    def edit(self, file_path: str, old_string: str, new_string: str, replace_all: bool = False) -> EditResult:  # noqa: FBT001, FBT002
        return self.target().edit(file_path, old_string, new_string, replace_all)

    async def aedit(
        self,
        file_path: str,
        old_string: str,
        new_string: str,
        replace_all: bool = False,  # noqa: FBT001, FBT002 - positional, to match the backend protocol
    ) -> EditResult:
        return await self.target().aedit(file_path, old_string, new_string, replace_all)

    def glob(self, pattern: str, path: str | None = None) -> GlobResult:
        return self.target().glob(pattern, path)

    async def aglob(self, pattern: str, path: str | None = None) -> GlobResult:
        return await self.target().aglob(pattern, path)

    def grep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        return self.target().grep(pattern, path, glob, max_count=max_count)

    async def agrep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        return await self.target().agrep(pattern, path, glob, max_count=max_count)


class MemoryFiles(_Refused):
    def __init__(self, files: dict[str, str]) -> None:
        super().__init__(f"{MEMORY_ROOT} {READ_ONLY}")
        self._files = {f"/{name.lstrip('/')}": text for name, text in files.items()}

    def ls(self, path: str) -> LsResult:
        return LsResult(
            entries=[{"path": name, "is_dir": False, "size": len(text)} for name, text in self._files.items()]
        )

    def read(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        text = self._files.get(file_path)
        if text is None:
            return ReadResult(error=f"File '{MEMORY_ROOT.rstrip('/')}{file_path}' not found")
        return slice_read_response(create_file_data(text), offset, limit)


def _drafts(turn: DeepTurn | None) -> BackendProtocol:
    if turn is None or turn.drafts is None:
        return _Refused(NO_DRAFTS)
    return _DraftRoute(turn.drafts)


def _skills(turn: DeepTurn | None) -> BackendProtocol:
    if turn is None or turn.skills is None:
        return _Refused(NO_SKILLS)
    return turn.skills.backend


def _memory(turn: DeepTurn | None) -> BackendProtocol:
    return MemoryFiles(dict(turn.memory_files) if turn is not None else {})


def _scratch(store: BaseStore, root: str) -> Callable[[DeepTurn | None], BackendProtocol]:
    def resolve(turn: DeepTurn | None) -> BackendProtocol:
        if turn is None or not turn.conversation_id:
            return _Refused(NO_CONVERSATION)
        namespace = scratch_namespace(turn.conversation_id, root)
        return StoreBackend(store=store, namespace=lambda _runtime: namespace)

    return resolve


class ChatBackend(CompositeBackend):
    def __init__(self, *, store: BaseStore, estate: BackendProtocol | None = None) -> None:
        routes: dict[str, BackendProtocol] = {
            DRAFT_ROOT: _TurnRoute(_drafts),
            SKILLS_ROOT: _TurnRoute(_skills),
            MEMORY_ROOT: _TurnRoute(_memory),
            **{root: _TurnRoute(_scratch(store, root)) for root in SCRATCH_ROOTS},
        }
        super().__init__(default=estate or _NoEstate(), routes=routes, artifacts_root="/")
        self.store = store


def is_scratch_path(path: str) -> bool:
    return any(path.startswith(root) for root in SCRATCH_ROOTS)


async def read_scratch(store: BaseStore, conversation_id: str, path: str) -> bytes | None:
    root = next((root for root in SCRATCH_ROOTS if path.startswith(root)), None)
    if root is None:
        return None
    key = "/" + path[len(root) :].lstrip("/")
    backend = StoreBackend(store=store, namespace=lambda _runtime: scratch_namespace(conversation_id, root))
    [response] = await backend.adownload_files([key])
    return response.content if response.error is None else None


async def delete_conversation_scratch(store: BaseStore, conversation_id: str) -> int:
    dropped = 0
    while True:
        page = await store.asearch(scratch_namespace(conversation_id), limit=100)
        if not page:
            return dropped
        for item in page:
            await store.adelete(item.namespace, item.key)
            dropped += 1
