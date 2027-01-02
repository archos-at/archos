from __future__ import annotations

import logging
from collections.abc import Sequence

from deepagents.backends.protocol import BackendProtocol
from deepagents.middleware.filesystem import FilesystemPermission

from agent.common.door_operations import FILES_BROWSE
from agent.common.estate_paths import CONTEXT_ROOT
from agent.common.estate_paths import OFFICE_ROOTS
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.project_context import get_conversation_id_from_context
from agent.skills import SKILLS_ROOT

from .draft_store import DRAFT_ROOT
from .draft_store import DraftBackend
from .draft_store import get_draft_backend
from .filesystem import DocumentFilesystem
from .scratch import HISTORY_ROOT
from .scratch import LARGE_RESULTS_ROOT

logger = logging.getLogger(__name__)

ESTATE_TOOL_NAMES = ("ls", "read_file", "glob", "grep")

DRAFT_ONLY_TOOL_NAMES = ("write_file", "edit_file")


_READS_OWN_FILES = NotASource(
    "reads the agent's own files: its drafts, skills, context files and offloaded results; the office's documents "
    f"are read through {FILES_BROWSE}"
)
_WRITES_DRAFTS = NotASource("writes the conversation's own working directory, which only the agent reads")
_RESTRICTED = {
    "ls": Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "lists the agent's own files"),
    "glob": Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "finds the agent's own files by name"),
    "grep": Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "searches the agent's own files"),
    "read_file": Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "reads the agent's own files"),
    "write_file": Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "writes the conversation's own working directory"),
    "edit_file": Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "edits the conversation's own working directory"),
}
_FILESYSTEM_VERBS = (
    ("ls", _READS_OWN_FILES, "status.action.draftList", "draft"),
    ("read_file", _READS_OWN_FILES, "status.action.draftRead", "draft"),
    ("glob", _READS_OWN_FILES, None, None),
    ("grep", _READS_OWN_FILES, None, None),
    ("write_file", _WRITES_DRAFTS, "status.action.draftWrite", "draft"),
    ("edit_file", _WRITES_DRAFTS, "status.action.draftEdit", "draft"),
)
for _verb, _evidence, _status, _step in _FILESYSTEM_VERBS:
    declare(
        ToolDeclaration(
            name=_verb,
            nat_type=None,
            chat=True,
            evidence=_evidence,
            corpus=None,
            status=_status,
            step=_step,
            writes_project_state=False,
            needs=frozenset(),
            scripts=Scripts.IN_THE_RUN,
            restricted=_RESTRICTED[_verb],
        )
    )

_WRITE_DESCRIPTIONS = {
    "write_file": (
        f"Writes a draft as Markdown at `{DRAFT_ROOT}<name>.md` (short, lowercase, hyphens). For a commissioned "
        "document (Aktenvermerk, Protokoll, Checkliste, Flächenaufstellung): write it here, complete and starting "
        "with a `# ` heading, rather than in the answer, which then says in one sentence what was written. The "
        "person sees a draft only once present_draft shows it. A draft "
        f"is written once: an existing path is refused, and edit_file changes it. Only {DRAFT_ROOT} is writable."
    ),
    "edit_file": (
        "Changes part of a draft: replaces `old_string`, which must occur exactly once (or pass "
        "`replace_all=true`), with `new_string`. Copy `old_string` verbatim from read_file's output below its "
        f"`@@ … @@` header, anchored on a heading and covering the whole paragraph you change. Only {DRAFT_ROOT} "
        "is editable."
    ),
}

_SKILL_READ = (
    "a skill's instructions: the `SKILL.md` at a path the Skills section lists, under "
    f"`{SKILLS_ROOT}`. Pass `limit=1000` so the whole method arrives in one read. A file the skill links "
    f"beside it is at `{SKILLS_ROOT}<name>/<path>`."
)


async def turn_drafts() -> DraftBackend | None:
    conversation_id = get_conversation_id_from_context()
    if not conversation_id:
        return None
    try:
        return await get_draft_backend(conversation_id)
    except Exception:  # noqa: BLE001 - a working directory is never worth the turn
        logger.warning("Working directory unavailable; this turn is answered without it.", exc_info=True)
        return None


CHAT_FILESYSTEM_TOOLS = (*ESTATE_TOOL_NAMES, *DRAFT_ONLY_TOOL_NAMES)

_CHAT_PERMISSIONS = [
    FilesystemPermission(
        operations=["write"], paths=[DRAFT_ROOT.rstrip("/"), DRAFT_ROOT, f"{DRAFT_ROOT}**"], mode="allow"
    ),
    FilesystemPermission(operations=["write"], paths=["/**"], mode="deny"),
]

_OWN_FOLDERS = (
    f"{DRAFT_ROOT} (this conversation's drafts), {SKILLS_ROOT} (procedures), {CONTEXT_ROOT} (the project "
    f"facts and standing notes), {LARGE_RESULTS_ROOT} (tool results too long to keep in the conversation) and "
    f"{HISTORY_ROOT} (earlier turns of a long conversation)"
)

_AT_THE_DOOR = (
    f"The office's documents ({', '.join(OFFICE_ROOTS)}) are not your own files: `call_operation` with "
    f"`{FILES_BROWSE}` lists, finds, greps and reads them."
)

_OWN_FILES_DESCRIPTIONS = {
    "ls": f'Lists one of your own folders: {_OWN_FOLDERS}; `ls("/")` lists them. {_AT_THE_DOOR}',
    "read_file": (
        f"Reads one of your own files: a draft under {DRAFT_ROOT}, a context file, an offloaded result, an "
        "earlier turn, or "
        f"{_SKILL_READ} The output starts with a header line `@@ lines … @@` that belongs to the display and not "
        "to the file; the lines below it are the file verbatim, so `old_string` for edit_file comes from them. "
        f"A draft is what the answer wrote, never evidence. {_AT_THE_DOOR}"
    ),
    "glob": f"Finds your own files by name under `path`, one of {_OWN_FOLDERS}. {_AT_THE_DOOR}",
    "grep": f"Finds wording in your own files under `path`, one of {_OWN_FOLDERS}. {_AT_THE_DOOR}",
    **_WRITE_DESCRIPTIONS,
}


def chat_filesystem(
    backend: BackendProtocol, *, evict_tokens: int, tools: Sequence[str] = CHAT_FILESYSTEM_TOOLS
) -> DocumentFilesystem:
    return DocumentFilesystem(
        backend=backend,
        custom_tool_descriptions={name: text for name, text in _OWN_FILES_DESCRIPTIONS.items() if name in tools},
        permissions=list(_CHAT_PERMISSIONS),
        tools=list(tools),
        tool_token_limit_before_evict=evict_tokens,
    )
