from __future__ import annotations

from collections.abc import Callable
from typing import Any

from deepagents.backends import CompositeBackend
from deepagents.backends.protocol import BackendProtocol
from deepagents.backends.protocol import EditResult
from deepagents.backends.protocol import GlobResult
from deepagents.backends.protocol import GrepResult
from deepagents.backends.protocol import LsResult
from deepagents.backends.protocol import ReadResult
from deepagents.backends.protocol import WriteResult
from deepagents.backends.utils import InvalidGlobPatternError
from deepagents.backends.utils import _glob_search_files
from deepagents.backends.utils import create_file_data
from deepagents.backends.utils import grep_matches_from_files
from deepagents.backends.utils import slice_read_response
from langgraph.store.base import BaseStore

from agent.common.door_operations import FILES_BROWSE
from agent.common.estate_paths import AGENT_FILE_ROOTS
from agent.common.estate_paths import OFFICE_ROOTS
from agent.common.estate_paths import AgentFileMount
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.filesystem import NO_DRAFTS
from agent.tools.documents.filesystem import _DraftRoute
from agent.tools.documents.scratch import scratch_backend

from .context import ChatTurnContext
from .context import current_turn_context
from .head import CONTEXT_ROOT
from .head import context_files
from .head import turn_skills

DRAFTS_KEY = "drafts"

NO_SKILLS = "This turn offers no skills: /skills/ is empty."
NO_CONVERSATION = "This turn has no conversation, so it keeps no offloaded results or history."
READ_ONLY = "is read-only"

OWN_ROOTS = tuple(AGENT_FILE_ROOTS.values())


def at_the_door(path: str | None) -> str:
    asked = (path or "").strip() or "/"
    own = ", ".join(OWN_ROOTS)
    head = (
        f"Name one of your own folders as `path`: {own}."
        if asked == "/"
        else f"{asked} is not one of your own files, which lie under {own}."
    )
    office = ", ".join(OFFICE_ROOTS)
    return f"{head} The office's documents ({office}) are read with `call_operation` and `{FILES_BROWSE}`."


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


class TurnRouted(BackendProtocol):
    def __init__(self, resolve: Callable[[ChatTurnContext | None], BackendProtocol]) -> None:
        self._resolve = resolve

    def __getattribute__(self, name: str) -> Any:
        if name.startswith("_"):
            return object.__getattribute__(self, name)
        return getattr(self._resolve(current_turn_context()), name)


class ContextFiles(_Refused):
    def __init__(self, files: dict[str, str]) -> None:
        super().__init__(f"{CONTEXT_ROOT} {READ_ONLY}")
        self._files = {"/" + path.removeprefix(CONTEXT_ROOT).lstrip("/"): text for path, text in files.items() if text}

    def ls(self, path: str) -> LsResult:
        under = "/" + path.strip("/") + "/" if path.strip("/") else "/"
        return LsResult(
            entries=[
                {"path": name, "is_dir": False, "size": len(text)}
                for name, text in self._files.items()
                if name.startswith(under)
            ]
        )

    def read(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        text = self._files.get(file_path)
        if text is None:
            return ReadResult(error=f"File '{CONTEXT_ROOT.rstrip('/')}{file_path}' not found")
        return slice_read_response(create_file_data(text), offset, limit)

    def grep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        return grep_matches_from_files(self._as_files(), pattern, path or "/", glob, max_count=max_count)

    def glob(self, pattern: str, path: str | None = None) -> GlobResult:
        try:
            found = _glob_search_files(self._as_files(), pattern, path or "/")
        except InvalidGlobPatternError as exc:
            return GlobResult(error=str(exc))
        names = [] if found == "No files found" else sorted(found.split("\n"))
        return GlobResult(matches=[{"path": name, "is_dir": False, "size": len(self._files[name])} for name in names])

    def _as_files(self) -> dict[str, Any]:
        return {name: create_file_data(text) for name, text in self._files.items()}


def _drafts(context: ChatTurnContext | None) -> BackendProtocol:
    drafts = context.extras.get(DRAFTS_KEY) if context is not None else None
    return _Refused(NO_DRAFTS) if drafts is None else _DraftRoute(drafts)


def _skills(context: ChatTurnContext | None) -> BackendProtocol:
    skills = turn_skills(context)
    return _Refused(NO_SKILLS) if skills is None else skills.backend


def _context(context: ChatTurnContext | None) -> BackendProtocol:
    return ContextFiles(context_files(context) if context is not None else {})


def _scratch(store: BaseStore, root: str) -> Callable[[ChatTurnContext | None], BackendProtocol]:
    def resolve(context: ChatTurnContext | None) -> BackendProtocol:
        if context is None or not context.conversation_id:
            return _Refused(NO_CONVERSATION)
        return scratch_backend(store, context.conversation_id, root)

    return resolve


class _AtTheDoor(BackendProtocol):
    def ls(self, path: str) -> LsResult:
        return LsResult(entries=[]) if (path or "").strip() in ("", "/") else LsResult(error=at_the_door(path))

    def read(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        return ReadResult(error=at_the_door(file_path))

    def write(self, file_path: str, content: str) -> WriteResult:
        return WriteResult(error=f"{file_path} is outside {DRAFT_ROOT} (permission denied)")

    def edit(self, file_path: str, old_string: str, new_string: str, replace_all: bool = False) -> EditResult:  # noqa: FBT001, FBT002
        return EditResult(error=f"{file_path} is outside {DRAFT_ROOT} (permission denied)")

    def glob(self, pattern: str, path: str | None = None) -> GlobResult:
        return GlobResult(error=at_the_door(path))

    def grep(
        self, pattern: str, path: str | None = None, glob: str | None = None, *, max_count: int | None = None
    ) -> GrepResult:
        return GrepResult(error=at_the_door(path))


def chat_backend(store: BaseStore) -> CompositeBackend:
    own: dict[AgentFileMount, Callable[[ChatTurnContext | None], BackendProtocol]] = {
        "drafts": _drafts,
        "skills": _skills,
        "context": _context,
        "results": _scratch(store, AGENT_FILE_ROOTS["results"]),
        "history": _scratch(store, AGENT_FILE_ROOTS["history"]),
    }
    routes: dict[str, BackendProtocol] = {
        AGENT_FILE_ROOTS[mount]: TurnRouted(resolve) for mount, resolve in own.items()
    }
    return CompositeBackend(default=_AtTheDoor(), routes=routes, artifacts_root="/")
