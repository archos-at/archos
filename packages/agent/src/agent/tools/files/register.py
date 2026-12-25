from __future__ import annotations

import logging
from typing import get_args

from agent import project_context
from agent.cards.file_operation_card import FileOperationKind
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.tool_facts import note_proposed
from agent.tools.files.cards import propose_file_operation
from agent.tools.files.resolve import Refusal
from agent.tools.files.resolve import ResolvedDocument
from agent.tools.files.resolve import documents_in
from agent.tools.files.resolve import is_proposed
from agent.tools.files.resolve import known_folders
from agent.tools.files.resolve import note_proposed_folder
from agent.tools.files.resolve import proposed_folders
from agent.tools.files.resolve import resolve_document
from agent.tools.files.resolve import resolve_folder
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

logger = logging.getLogger(__name__)

_PROPOSED = (
    "A proposal was shown under your answer. NOTHING has been changed YET — "
    "do not say it is done; the person decides on the proposal."
)

_NOT_PROPOSED = (
    "Error: The proposal could not be created (it could not be shown, or the server did not accept it), "
    "so nobody can accept anything. Nothing was changed. Say so; the person can make the change "
    "themselves in the project files or ask you to propose it again. "
    "Do not retry in this turn."
)

_NO_PROJECT = (
    "Error: This conversation belongs to no project, so there are no project files to organise. "
    "Nothing was changed. Do not retry."
)


MAX_REASON_CHARS = 200


def _reason_field(reason: str) -> dict[str, str]:
    text = " ".join((reason or "").split())
    if len(text) > MAX_REASON_CHARS:
        text = text[: MAX_REASON_CHARS - 1].rstrip() + "…"
    return {"reason": text} if text else {}


def _project_or_error() -> str | None:
    return None if project_context.get_project_id_from_context() else _NO_PROJECT


def _document(name: str) -> ResolvedDocument | str:
    resolved = resolve_document(name)
    return resolved.message if isinstance(resolved, Refusal) else resolved


def _addressed(resolved: ResolvedDocument) -> dict[str, str]:
    return {"document": resolved.file_name, **({"document_id": resolved.document_id} if resolved.document_id else {})}


def _holder(folder: str, resolved: ResolvedDocument, name: str) -> ResolvedDocument | None:
    return next((doc for doc in documents_in(folder, resolved.source) if doc != resolved and doc.holds(name)), None)


def _where(folder: str) -> str:
    return f"„{folder}“" if folder else "The top level"


def _move_conflict(folder: str, holder: ResolvedDocument, resolved: ResolvedDocument) -> str:
    return (
        f"Conflict: {_where(folder)} already holds {holder.shown()}, and a name is taken once per folder. No "
        f"proposal was made and nothing is replaced on its own. Tell the person and ask what they want for "
        f"`{resolved.file_name}`: replace that document (it becomes its new Fassung), keep both (the moved file "
        "gets the next free name, „Name 2“), or leave it where it is. Moving it in the project files asks them "
        "the same question."
    )


def _rename_conflict(folder: str, holder: ResolvedDocument, name: str) -> str:
    return (
        f"Conflict: {_where(folder)} already holds {holder.shown()}, which is called „{name}“, and a name is taken "
        "once per folder. No proposal was made. Ask the person for another name."
    )


async def _move(document: str, target_folder: str, reason: str = "") -> str:
    resolved = _document(document)
    if isinstance(resolved, str):
        return resolved
    folder = resolve_folder(target_folder, resolved.source, proposed=resolved.source == "project")
    if isinstance(folder, Refusal):
        return folder.message
    if folder == resolved.folder_path:
        where = f"„{folder}“" if folder else "the top level"
        return f"`{resolved.file_name}` is already in {where}. No proposal needed."
    if (holder := _holder(folder, resolved, resolved.file_name)) is not None:
        return _move_conflict(folder, holder, resolved)

    item = {
        **_addressed(resolved),
        "source": resolved.source,
        "current": resolved.folder_path,
        "target_folder": folder,
        **_reason_field(reason),
    }
    title = (
        f"Verschieben nach „{folder}“" if folder else "Auf die oberste Ebene verschieben"
    )  # card title: shown to the person
    new_folder = folder if resolved.source == "project" and is_proposed(folder) else None
    if not await propose_file_operation(operation="move", title=title, item=item, new_folder=new_folder):
        return _NOT_PROPOSED
    made = " Accepting it also makes the proposed folder, if that card was not accepted first." if new_folder else ""
    return note_proposed(f"Proposed: `{resolved.file_name}` → {folder or 'top level'}.{made} {_PROPOSED}")


MAX_DISPLAY_NAME_CHARS = 255


async def _rename(document: str, new_name: str, reason: str = "") -> str:
    resolved = _document(document)
    if isinstance(resolved, str):
        return resolved
    name = " ".join((new_name or "").split())
    if not name:
        return "Error: `new_name` is empty. Give the new display name."
    if len(name) > MAX_DISPLAY_NAME_CHARS:
        return f"Error: The new name is longer than {MAX_DISPLAY_NAME_CHARS} characters. Shorten it."
    if name == resolved.file_name:
        return f"`{resolved.file_name}` already has that name. No proposal needed."
    if (holder := _holder(resolved.folder_path, resolved, name)) is not None:
        return _rename_conflict(resolved.folder_path, holder, name)

    item = {
        **_addressed(resolved),
        "source": resolved.source,
        "current": resolved.file_name,
        "new_display_name": name,
        **_reason_field(reason),
    }
    if not await propose_file_operation(operation="rename", title="Datei umbenennen", item=item):
        return _NOT_PROPOSED
    return note_proposed(f"Proposed: `{resolved.file_name}` → „{name}“. {_PROPOSED}")


_FOLDER_NAME_MAX = 120


async def _create_folder(name: str, parent: str, reason: str = "") -> str:
    folder_name = " ".join((name or "").split())
    if not folder_name:
        return "Error: `new_name` is empty. Give the name of the new folder."
    if "/" in folder_name or "\\" in folder_name:
        return (
            "Error: `new_name` is ONE folder name without slashes. For a subfolder, give the "
            "parent path in `target_folder`."
        )
    if len(folder_name) > _FOLDER_NAME_MAX:
        return f"Error: Folder names are limited to {_FOLDER_NAME_MAX} characters. Shorten it."

    parent_path = resolve_folder(parent, "project", proposed=False)
    if isinstance(parent_path, Refusal):
        return parent_path.message
    full = f"{parent_path}/{folder_name}" if parent_path else folder_name
    if full.casefold() in {folder.casefold() for folder in known_folders("project")}:
        return f"The folder „{full}“ already exists. No proposal needed; you can move files into it directly."
    if full.casefold() in {folder.casefold() for folder in proposed_folders()}:
        return f"The folder „{full}“ is already proposed in this turn. No second proposal; move files into it."

    item = {"folder_name": folder_name, "parent_folder": parent_path, "current": full, **_reason_field(reason)}
    if not await propose_file_operation(operation="create_folder", title="Neuen Ordner anlegen", item=item):
        return _NOT_PROPOSED
    note_proposed_folder(full)
    return note_proposed(f"Proposed: new folder „{full}“; files can be moved into it in this turn. {_PROPOSED}")


async def _assign(document: str, member: str, reason: str = "") -> str:
    resolved = _document(document)
    if isinstance(resolved, str):
        return resolved
    person = " ".join((member or "").split())
    if not person:
        return "Error: `member` is empty. Give the person as the user named them."

    item = {**_addressed(resolved), "source": resolved.source, "member": person, **_reason_field(reason)}
    if not await propose_file_operation(operation="assign", title="Datei zuweisen", item=item):
        return _NOT_PROPOSED
    return note_proposed(f"Proposed: `{resolved.file_name}` → {person}. {_PROPOSED}")


_DESCRIPTION = (
    "Proposes one change to the project's files, which the person accepts or dismisses; nothing changes until "
    "they accept, and then it runs in their session. Propose only what the person asked for („leg die "
    "Einreichunterlagen in einen Ordner“, „benenn das um“, „gib das Anna“) or a name that is demonstrably wrong. "
    "One call is one change; several files are several calls.\n"
    "`operation`:\n"
    "- `move`: `document` into `target_folder` (a path like „Einreichung/Akten“, empty = top level): a folder that "
    "holds a file in the inventory, or one proposed with `create_folder` in this turn; an empty folder is not "
    "visible here.\n"
    "- `rename`: `document` gets the display name `new_name`; the stored file name stays.\n"
    "- `create_folder`: the folder `new_name` (one segment, no slashes) under `target_folder` (empty = top level). "
    "Files can be moved into it in the same turn; accepting such a move makes the folder too.\n"
    "- `assign`: `document` to `member`, taken over exactly as the person named them (name or email) and resolved "
    "against the project members on acceptance; only someone the person named, not one you inferred.\n"
    "`reason`: one sentence of at most 200 characters, shown in the proposal and kept with the decision for later "
    "turns: why exactly this change („gehört zum Bescheid vom 12. März“), resting only on the file name, its "
    "content or the conversation.\n"
    "`document`: the file name as the inventory or a listing shows it; for two files of one name, its folder path "
    "(Ordner/Name, /Name at the top level) or document id."
)

_OPERATIONS: tuple[str, ...] = get_args(FileOperationKind)


declare(
    ToolDeclaration(
        name="propose_file_change",
        nat_type="propose_file_change",
        chat=True,
        evidence=NotASource("proposes an edit for a person to accept"),
        corpus=None,
        status="status.action.fileProposal",
        step="fileProposal",
        writes_project_state=True,
        needs=frozenset({Needs.PROJECT, Needs.PERSON}),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.LISTS_NOTHING_RESTRICTED,
            "resolves names only against the turn's inventory rows, which conversation_register loads "
            "from without_restricted(scope)",
        ),
    )
)


class ProposeFileChangeConfig(FunctionBaseConfig, name="propose_file_change"): ...


@register_function(config_type=ProposeFileChangeConfig)
async def propose_file_change(tool_config: ProposeFileChangeConfig, builder: Builder):
    async def _propose(
        operation: FileOperationKind,
        document: str = "",
        target_folder: str = "",
        new_name: str = "",
        member: str = "",
        reason: str = "",
    ) -> str:
        if (refused := _project_or_error()) is not None:
            return refused
        op = (operation or "").strip().lower()
        if op == "move":
            return await _move(document, target_folder, reason)
        if op == "rename":
            return await _rename(document, new_name, reason)
        if op == "create_folder":
            return await _create_folder(new_name, target_folder, reason)
        if op == "assign":
            return await _assign(document, member, reason)
        return f"Error: `operation` must be one of {', '.join(_OPERATIONS)}."

    yield FunctionInfo.from_fn(_propose, description=_DESCRIPTION)
