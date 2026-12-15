from __future__ import annotations

import base64
from typing import Any
from typing import NoReturn

from agent import project_context
from agent.observability.langfuse_scores import emit_scores
from agent.tools.workspace.client import ToolResult

from ..execute.trace import filed_scores
from .cards import draft_title
from .cards import emit_draft_card
from .draft_store import DRAFT_ROOT
from .draft_store import FILED_DOCUMENT_KEY
from .draft_store import FILED_STATE_KEY
from .draft_store import FILED_VERSION_KEY
from .draft_store import MADE_BY_RUN
from .draft_store import DraftUsage
from .draft_store import get_draft_backend
from .draft_store import modernize_draft_path
from .media_types import file_content_type

DRAFT_FILE_OPERATION = "conversation-draft-file"

MAX_TITLE_CHARS = 200

MAX_FOLDER_CHARS = 300

MAX_CHANGE_NOTE_CHARS = 500

_SIGNED_OFF = "The user filed it, so it is their project document, marked as made by you; it waits for no approval."

_NO_PROJECT = (
    "Error: There is no project in this conversation, so there are no project files in which a "
    "draft could be filed. The draft stays in this conversation's working directory. "
    "Do not retry."
)

_NO_CONVERSATION = (
    "Error: This run belongs to no conversation, so there is no working directory. Nothing was filed. Do not retry."
)

_IN_REVIEW = (
    "Error: The document in the project is in review right now, so it cannot take a new version. Nothing was "
    "filed. Tell the user that a person must first decide the review."
)

_SAME_NAME = (
    "Error: A document with this title is already in the folder it would be filed into. Nothing was filed. "
    "Tell the user so in one sentence. Only if they want it filed beside it anyway, call again with `force` true; "
    "otherwise ask for another `title` or `folder`."
)

_CALL_FAILED = "Error filing: {error}. Nothing was filed; tell the user that the draft is in the working directory."


def _refuse(message: str) -> NoReturn:
    from agent.tools.workspace.presenters import PresenterRefusal

    raise PresenterRefusal(message)


def _clean(text: object, limit: int) -> str:
    return " ".join(str(text or "").split())[:limit]


def _changed_in_project(details: dict[str, Any]) -> str:
    number = details.get("versionNumber")
    which = f" (it is now Fassung {number})" if isinstance(number, int) else ""
    return (
        f"Error: A person changed the document in the project since this draft was filed{which}. Nothing was "
        "filed. Tell the user so in one sentence: they decide on the draft's card whether it goes over their "
        'change. Only if they ask for a separate file, call again with `as="own"`.'
    )


def _unknown_folder(details: dict[str, Any]) -> str:
    folders = [str(folder) for folder in details.get("folders") or [] if isinstance(folder, str)]
    named = ", ".join(f"„{folder}“" for folder in folders) or "none"
    return (
        f"Error: There is no folder „{details.get('folder', '')}“ in this project. Nothing was filed. "
        f"The folders are: {named}. Ask the user which one they meant, or file without `folder`."
    )


def _failure(result: ToolResult) -> str:
    problem = result.problem or {}
    details = problem.get("details") if isinstance(problem.get("details"), dict) else {}
    reason = details.get("reason")
    if reason == "changed-in-project":
        return _changed_in_project(details)
    if reason == "in-review":
        return _IN_REVIEW
    if reason == "folder-unknown":
        return _unknown_folder(details)
    if reason == "same-name":
        return _SAME_NAME
    return _CALL_FAILED.format(error=result.text.removeprefix("Error: "))


async def _usage_of(conversation_id: str, path: str) -> DraftUsage:
    usage = await (await get_draft_backend(conversation_id)).ausage(path)
    if usage.content is None:
        _refuse(f"Error: There is no draft at `{path}`. Use `ls` to see what the draft is really called.")
    return usage


def _checked_path(raw: object) -> str:
    path = modernize_draft_path(str(raw or "").strip())
    if not path.startswith(DRAFT_ROOT) or ".." in path:
        _refuse(
            f"Error: `{path}` is not in the working directory. Only what was written under `{DRAFT_ROOT}` can be filed."
        )
    if not path.lower().endswith(".md") and file_content_type(path) is None:
        _refuse(
            f"Error: `{path}` cannot be filed: only Markdown drafts and .docx, .xlsx, .pptx, .pdf, .svg or .png "
            "files go into the project. Convert it with execute first (a CSV into .xlsx, for example)."
        )
    return path


def _clean_field(body: dict[str, Any], key: str, limit: int) -> None:
    if key not in body:
        return
    body[key] = _clean(body[key], limit)
    if not body[key]:
        del body[key]


async def prepare(arguments: dict[str, Any]) -> dict[str, Any]:
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        _refuse(_NO_CONVERSATION)
    if not project_context.get_project_id_from_context():
        _refuse(_NO_PROJECT)
    given = arguments.get("input") or {}
    body = dict(given.get("body") or {})
    path = _checked_path(body.get("path"))
    usage = await _usage_of(conversation_id, path)
    body["path"] = path
    body["title"] = _clean(body.get("title"), MAX_TITLE_CHARS) or draft_title(path, usage.content or "")
    for key, limit in (("folder", MAX_FOLDER_CHARS), ("changeNote", MAX_CHANGE_NOTE_CHARS)):
        _clean_field(body, key, limit)
    return {**arguments, "input": {**given, "params": {"id": conversation_id}, "body": body}}


def without_params(schema: dict[str, Any]) -> dict[str, Any]:
    properties = {key: value for key, value in (schema.get("properties") or {}).items() if key != "params"}
    required = [key for key in schema.get("required") or [] if key != "params"]
    shaped = {**schema, "properties": properties}
    if required:
        shaped["required"] = required
    else:
        shaped.pop("required", None)
    return shaped


def _card_size(usage: DraftUsage) -> int | None:
    return len(base64.b64decode(usage.content or "")) if usage.is_binary else None


def _message(filed: dict[str, Any], title: str, folder: str) -> str:
    unmoved = (
        f" It stays in its folder; `folder` „{folder}“ was not applied, because a filed document is not moved."
        if folder and filed.get("outcome") != "filed"
        else ""
    )
    revision = filed.get("revisionOf")
    if isinstance(revision, dict):
        source = revision.get("name") or "the project document"
        return f"Filed in the project as the new version of „{source}“.{unmoved} {_SIGNED_OFF}"
    if filed.get("outcome") == "unchanged":
        return f"Nothing changed since the draft was filed: „{title}“ is still the current version.{unmoved}"
    first = filed.get("outcome") == "filed"
    verb = "Filed in the project" if first else "Filed in the project as the current version of the draft"
    return f"{verb}: „{title}“.{unmoved} {_SIGNED_OFF}"


def _filing_of(filed: dict[str, Any]) -> dict[str, str]:
    return {
        FILED_DOCUMENT_KEY: str(filed.get("documentId") or ""),
        FILED_VERSION_KEY: str(filed.get("versionId") or ""),
        FILED_STATE_KEY: str(filed.get("state") or ""),
    }


async def present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    filed = result.structured
    if result.is_error or not isinstance(filed, dict) or not filed.get("documentId"):
        return _failure(result)
    given = arguments.get("input") or {}
    body = given.get("body") or {}
    path, title = str(body.get("path") or ""), str(body.get("title") or "")
    conversation_id = str((given.get("params") or {}).get("id") or "")
    usage = await (await get_draft_backend(conversation_id)).ausage(path)
    if filed.get("outcome") == "filed" and usage.made_by == MADE_BY_RUN:
        emit_scores(filed_scores(path), writer="file-draft")
    outcome["card"] = emit_draft_card(
        path=path,
        content=usage.content or "",
        version=usage.version or 1,
        filing=_filing_of(filed),
        title=title,
        size=_card_size(usage),
        filed_at_version=int(filed.get("draftVersion") or usage.version or 1),
        derived_from=usage.derived_from,
    )
    return _message(filed, title, str(body.get("folder") or ""))
