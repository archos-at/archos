from __future__ import annotations

from deepagents.backends.protocol import BackendProtocol
from deepagents.backends.protocol import EditResult
from deepagents.backends.protocol import GlobResult
from deepagents.backends.protocol import GrepResult
from deepagents.backends.protocol import LsResult
from deepagents.backends.protocol import ReadResult
from deepagents.backends.protocol import WriteResult
from deepagents.middleware.filesystem import FilesystemMiddleware
from langchain_core.messages import ToolMessage

from .draft_store import DRAFT_ROOT
from .draft_store import DraftBackend

NO_DRAFTS = "This turn has no working directory: /drafts/ exists only in a conversation."


class _DraftRoute(BackendProtocol):
    def __init__(self, drafts: DraftBackend) -> None:
        self.drafts = drafts
        self._root = DRAFT_ROOT.rstrip("/")

    def _full(self, path: str | None) -> str:
        rest = (path or "/").lstrip("/")
        return f"{self._root}/{rest}" if rest else DRAFT_ROOT

    def _local(self, path: str) -> str:
        return path[len(self._root) :] if path.startswith(self._root + "/") else path

    def _ls(self, result: LsResult) -> LsResult:
        if result.error or not result.entries:
            return result
        return LsResult(entries=[{**entry, "path": self._local(entry["path"])} for entry in result.entries])

    def _glob(self, result: GlobResult) -> GlobResult:
        if result.error or not result.matches:
            return result
        return GlobResult(
            matches=[{**entry, "path": self._local(entry["path"])} for entry in result.matches],
            truncated=result.truncated,
        )

    def _grep(self, result: GrepResult) -> GrepResult:
        if result.error or not result.matches:
            return result
        return GrepResult(
            matches=[{**match, "path": self._local(match["path"])} for match in result.matches],
            truncated=result.truncated,
        )

    async def als(self, path: str) -> LsResult:
        return self._ls(await self.drafts.als(self._full(path)))

    async def aread(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        return await self.drafts.aread(self._full(file_path), offset=offset, limit=limit)

    async def awrite(self, file_path: str, content: str) -> WriteResult:
        return await self.drafts.awrite(self._full(file_path), content)

    async def aedit(
        self,
        file_path: str,
        old_string: str,
        new_string: str,
        replace_all: bool = False,  # noqa: FBT001, FBT002 - positional, to match the backend protocol
    ) -> EditResult:
        return await self.drafts.aedit(self._full(file_path), old_string, new_string, replace_all)

    async def aglob(self, pattern: str, path: str | None = None) -> GlobResult:
        return self._glob(await self.drafts.aglob(pattern, self._full(path)))

    async def agrep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        return self._grep(await self.drafts.agrep(pattern, self._full(path), glob, max_count=max_count))


class DocumentFilesystem(FilesystemMiddleware):
    @property
    def name(self) -> str:
        return "FilesystemMiddleware"

    async def evicted(self, message: ToolMessage) -> ToolMessage:
        shown = await self._aintercept_large_tool_result(message)
        return shown if isinstance(shown, ToolMessage) else message
