from __future__ import annotations

from agent import project_context
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

from .draft_store import DRAFT_ROOT
from .draft_store import draft_path
from .draft_store import get_draft_backend

MAX_TITLE_CHARS = 200


def _clean(text: str | None, limit: int) -> str:
    return " ".join((text or "").split())[:limit]


_PRESENT_DRAFT_DESCRIPTION = (
    "Shows one file you made in the working directory to the person, as a card they open and download; nothing "
    "written under `" + DRAFT_ROOT + "` is shown until you call this. A chart or drawing inside the answer is "
    "show_view's, a file of theirs surface_documents'. `path`: `" + DRAFT_ROOT + "<name>.<ext>`; `title` "
    "optional. Present what is for the person, a document or file they asked for or will use, and not a working "
    "file: data you saved for yourself, an intermediate step, a part you merge later. Once presented, later changes "
    "to that file update its card. A filed draft is shown already."
)

_PRESENT_NO_CONVERSATION = (
    "Error: This run belongs to no conversation, so there is no working directory. Nothing was shown. Do not retry."
)


declare(
    ToolDeclaration(
        name="present_draft",
        nat_type="present_draft",
        chat=True,
        evidence=NotASource("shows a draft from the working directory as a card"),
        corpus=None,
        status="status.action.draftPresented",
        step="draft",
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.AFTER_THE_RUN,
        restricted=Restricted(
            RestrictedKind.NO_COLLECTION_CONTENT,
            "shows the conversation's own draft as a card; reads no collection",
        ),
    )
)


class PresentDraftConfig(FunctionBaseConfig, name="present_draft"): ...


async def run_present_draft(path: str, title: str | None = None) -> str:
    path = draft_path(path)
    if not path.startswith(DRAFT_ROOT) or path == DRAFT_ROOT or ".." in path:
        return (
            f"Error: `{path}` is not in the working directory. Only a file written under `{DRAFT_ROOT}` can be shown."
        )
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        return _PRESENT_NO_CONVERSATION
    backend = await get_draft_backend(conversation_id)
    value = await backend.apresent(path, _clean(title, MAX_TITLE_CHARS))
    if value is None:
        return f"Error: There is no file at `{path}`. Use `ls` to see what it is really called. Nothing was shown."
    return f"Shown to the person: `{path}`. Later changes to it update its card."


@register_function(config_type=PresentDraftConfig)
async def present_draft(tool_config: PresentDraftConfig, builder: Builder):
    yield FunctionInfo.from_fn(run_present_draft, description=_PRESENT_DRAFT_DESCRIPTION)
