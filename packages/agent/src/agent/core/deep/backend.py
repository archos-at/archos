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
from deepagents.backends.utils import create_file_data
from deepagents.backends.utils import slice_read_response
from langgraph.runtime import get_runtime
from langgraph.store.base import BaseStore

from agent.skills import SKILLS_ROOT
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.filesystem import NO_DRAFTS
from agent.tools.documents.filesystem import _DraftRoute
from agent.tools.documents.filesystem import _NoEstate
from agent.tools.documents.scratch import SCRATCH_ROOTS
from agent.tools.documents.scratch import scratch_backend

from .context import ChatTurnContext
from .memory import MEMORY_ROOT
from .memory import memory_files
from .memory import turn_skills

DRAFTS_KEY = "drafts"

NO_SKILLS = "This turn offers no skills: /skills/ is empty."
NO_CONVERSATION = "This turn has no conversation, so it keeps no offloaded results or history."
READ_ONLY = "is read-only"


def turn_context() -> ChatTurnContext | None:
    try:
        context = getattr(get_runtime(), "context", None)
    except RuntimeError, KeyError:
        return None
    return context if isinstance(context, ChatTurnContext) else None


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
        return getattr(self._resolve(turn_context()), name)


class MemoryFiles(_Refused):
    def __init__(self, files: dict[str, str]) -> None:
        super().__init__(f"{MEMORY_ROOT} {READ_ONLY}")
        self._files = {"/" + path.removeprefix(MEMORY_ROOT).lstrip("/"): text for path, text in files.items() if text}

    def ls(self, path: str) -> LsResult:
        return LsResult(
            entries=[{"path": name, "is_dir": False, "size": len(text)} for name, text in self._files.items()]
        )

    def read(self, file_path: str, offset: int = 0, limit: int = 2000) -> ReadResult:
        text = self._files.get(file_path)
        if text is None:
            return ReadResult(error=f"File '{MEMORY_ROOT.rstrip('/')}{file_path}' not found")
        return slice_read_response(create_file_data(text), offset, limit)


def _drafts(context: ChatTurnContext | None) -> BackendProtocol:
    drafts = context.extras.get(DRAFTS_KEY) if context is not None else None
    return _Refused(NO_DRAFTS) if drafts is None else _DraftRoute(drafts)


def _skills(context: ChatTurnContext | None) -> BackendProtocol:
    skills = turn_skills(context)
    return _Refused(NO_SKILLS) if skills is None else skills.backend


def _memory(context: ChatTurnContext | None) -> BackendProtocol:
    return MemoryFiles(memory_files(context) if context is not None else {})


def _scratch(store: BaseStore, root: str) -> Callable[[ChatTurnContext | None], BackendProtocol]:
    def resolve(context: ChatTurnContext | None) -> BackendProtocol:
        if context is None or not context.conversation_id:
            return _Refused(NO_CONVERSATION)
        return scratch_backend(store, context.conversation_id, root)

    return resolve


def chat_backend(store: BaseStore, estate: BackendProtocol | None = None) -> CompositeBackend:
    routes: dict[str, BackendProtocol] = {
        DRAFT_ROOT: TurnRouted(_drafts),
        SKILLS_ROOT: TurnRouted(_skills),
        MEMORY_ROOT: TurnRouted(_memory),
        **{root: TurnRouted(_scratch(store, root)) for root in SCRATCH_ROOTS},
    }
    return CompositeBackend(default=estate or _NoEstate(), routes=routes, artifacts_root="/")


def on_deep_turn() -> bool:
    return turn_context() is not None
