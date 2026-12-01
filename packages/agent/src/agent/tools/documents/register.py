from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
import re
from dataclasses import dataclass
from dataclasses import replace
from typing import Any
from typing import Literal

from agent import project_context
from agent.common.bff_http import SignedEnvelope
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.observability.langfuse_scores import emit_scores
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

from ..execute.runner_client import WORKSPACE as RUN_WORKSPACE
from ..execute.trace import filed_scores
from .cards import draft_title
from .cards import emit_draft_card
from .draft_store import DRAFT_ROOT
from .draft_store import FILED_AS_REVISION
from .draft_store import FILED_DOCUMENT_KEY
from .draft_store import FILED_HASH_KEY
from .draft_store import FILED_STATE_KEY
from .draft_store import FILED_VERSION_KEY
from .draft_store import MADE_BY_RUN
from .draft_store import DraftBackend
from .draft_store import DraftUsage
from .draft_store import filing_record
from .draft_store import get_draft_backend
from .draft_store import modernize_draft_path
from .filing import FilingError
from .filing import post_document_version
from .media_types import file_content_type

logger = logging.getLogger(__name__)

MAX_TITLE_CHARS = 200
MAX_REF_CHARS = 200

IN_REVIEW_STATE = "in_review"

FILE_AS_REVISION = "new_revision"

FILE_AS_SEPARATE = "separate_file"


MAX_FOLDER_CHARS = 300

MAX_CHANGE_NOTE_CHARS = 500

_SIGNED_OFF = "The user filed it, so it is their project document, marked as made by you; it waits for no approval."

_NO_PROJECT = (
    "Error: There is no project in this conversation, so there are no project files in which a "
    "draft could be filed. The draft stays in this conversation's working directory. "
    "Do not retry."
)

_NO_ENVELOPE = (
    "Error: This run has no signed session credential, so nothing can be filed in a "
    "person's name. Nothing was filed. Do not retry."
)

_NO_CONVERSATION = (
    "Error: This run belongs to no conversation, so there is no working directory. Nothing was filed. Do not retry."
)

_ALREADY_SUBMITTED = (
    "Error: This draft is already submitted for approval and can no longer be changed. "
    "Tell the user that a person must first return or approve it."
)


_NOT_REPLACEABLE_NOW = (
    "Error: The draft in the project cannot be replaced right now. Either it is submitted for approval, "
    "or a person has changed it since it was last filed. Tell the user that a "
    "person must first return it, or that they should check the current state in the project."
)

_IN_REVIEW = (
    "Error: The document in the project is in review right now, so it cannot take a new version. Nothing was "
    "filed. Tell the user that a person must first decide the review."
)

_NO_SOURCE = (
    "Error: `{path}` was not made from a project document, so it cannot become a new version of one. Nothing was "
    "filed. File it as its own file instead."
)


def _changed_in_project(details: dict[str, Any]) -> str:
    number = details.get("versionNumber")
    which = f" (it is now Fassung {number})" if isinstance(number, int) else ""
    return (
        f"Error: A person changed the document in the project since this draft was filed{which}. Nothing was "
        "filed. Tell the user so in one sentence: they decide on the draft's card whether it goes over their "
        'change. Only if they ask for a separate file, call again with `file_as="separate_file"`.'
    )


def _unknown_folder(details: dict[str, Any]) -> str:
    folders = [str(folder) for folder in details.get("folders") or [] if isinstance(folder, str)]
    named = ", ".join(f"„{folder}“" for folder in folders) or "none"
    return (
        f"Error: There is no folder „{details.get('folder', '')}“ in this project. Nothing was filed. "
        f"The folders are: {named}. Ask the user which one they meant, or file without `folder`."
    )


def _slug(path: str) -> str:
    name = path.rsplit("/", 1)[-1]
    name = re.sub(r"\.md$", "", name, flags=re.IGNORECASE)
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "draft"


def _filing_hash(conversation_id: str, path: str) -> str:
    return hashlib.sha256(f"{conversation_id}\0{path}".encode()).hexdigest()[:8]


def filing_reference(conversation_id: str, path: str) -> str:
    normalized = path.strip().lstrip("/")
    raw = f"{conversation_id}-{_slug(normalized)}"
    if len(raw) <= MAX_REF_CHARS:
        return raw
    suffix = f"-{_filing_hash(conversation_id, normalized)}"
    return f"{raw[: MAX_REF_CHARS - len(suffix)]}{suffix}"


def _file_bytes(usage: DraftUsage) -> str:
    content = usage.content or ""
    return content if usage.is_binary else base64.b64encode(content.encode("utf-8")).decode("ascii")


def _card_size(usage: DraftUsage) -> int | None:
    return len(base64.b64decode(usage.content or "")) if usage.is_binary else None


class _Gone(Exception): ...


class _Refused(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _envelope() -> SignedEnvelope:
    header, signature = project_context.get_request_envelope_from_context()
    if not header or not signature:
        raise _Refused(_NO_ENVELOPE)
    return SignedEnvelope(header=header, signature=signature)


def _conversation_id() -> str:
    live = project_context.get_conversation_id_from_context()
    if not live:
        raise _Refused(_NO_CONVERSATION)
    signed = project_context.RequestContext.from_context().conversation_id
    if signed and signed != live:
        logger.warning("Envelope conversation %r disagrees with the turn's %r; refusing to file", signed, live)
        raise _Refused(_NO_ENVELOPE)
    return live


async def _draft(path: str) -> tuple[DraftBackend, DraftUsage]:
    if not path.startswith(DRAFT_ROOT) or ".." in path:
        raise _Refused(
            f"Error: `{path}` is not in the working directory. Only what was written under `{DRAFT_ROOT}` can be filed."
        )
    backend = await get_draft_backend(_conversation_id())
    usage = await backend.ausage(path)
    if usage.content is None:
        raise _Refused(f"Error: There is no draft at `{path}`. Use `ls` to see what the draft is really called.")
    if not path.lower().endswith(".md") and file_content_type(path) is None:
        raise _Refused(
            f"Error: `{path}` cannot be filed: only Markdown drafts and .docx, .xlsx, .pptx, .pdf, .svg or .png "
            "files go into the project. Convert it with execute first (a CSV into .xlsx, for example)."
        )
    return backend, usage


_CALL_FAILED = "Error filing: {error}. Nothing was filed; tell the user that the draft is in the working directory."


def _refusal_for(exc: FilingError) -> str | None:
    if exc.reason == "changed-in-project":
        return _changed_in_project(exc.details)
    if exc.reason == "in-review":
        return _IN_REVIEW
    if exc.reason == "folder-unknown":
        return _unknown_folder(exc.details)
    return None


async def _post(
    payload: dict[str, Any],
    envelope: SignedEnvelope,
    *,
    bad_request: str | None = None,
    conflict: str | None = None,
    failure: str = _CALL_FAILED,
) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(post_document_version, payload, envelope)
    except FilingError as exc:
        if exc.status == 404 and payload.get("op") in {"update", "update_file", "revise_file"}:
            raise _Gone from exc
        named = _refusal_for(exc)
        if named is not None:
            raise _Refused(named) from exc
        if bad_request is not None and exc.status == 400:
            raise _Refused(bad_request) from exc
        if conflict is not None and exc.status == 409:
            raise _Refused(conflict) from exc
        raise _Refused(failure.format(error=exc)) from exc


@dataclass(frozen=True)
class _Choice:
    title: str = ""
    folder: str = ""
    file_as: str = ""
    change_note: str = ""
    separate_ref: str = ""


def _create_payload(path: str, usage: DraftUsage, choice: _Choice) -> dict[str, Any]:
    common = {
        "projectId": project_context.get_project_id_from_context(),
        "ref": choice.separate_ref or filing_reference(_conversation_id(), path),
        "title": choice.title,
        **({"folder": choice.folder} if choice.folder else {}),
    }
    kind = file_content_type(path)
    if kind is None:
        return {"op": "create", **common, "content": usage.content or ""}
    source = usage.derived_from.get("document_id")
    return {
        "op": "create_file",
        **common,
        **({"sourceDocumentId": source} if source and not choice.folder else {}),
        "filename": path.rsplit("/", 1)[-1],
        "contentType": kind,
        "contentBase64": _file_bytes(usage),
    }


async def _create(path: str, usage: DraftUsage, choice: _Choice, envelope: SignedEnvelope) -> dict[str, str]:
    body = await _post(_create_payload(path, usage, choice), envelope)
    filing = filing_record(body)
    if not body.get("alreadyFiled"):
        return filing
    if filing[FILED_STATE_KEY] == IN_REVIEW_STATE:
        raise _Refused(_ALREADY_SUBMITTED)
    return await _update(path, usage, filing, envelope)


async def _revise(
    path: str, usage: DraftUsage, envelope: SignedEnvelope, *, change_note: str, own: dict[str, str]
) -> dict[str, str]:
    source = own.get(FILED_DOCUMENT_KEY) or usage.derived_from.get("document_id")
    kind = file_content_type(path)
    if not source or kind is None:
        raise _Refused(_NO_SOURCE.format(path=path))
    match = own.get(FILED_HASH_KEY) or usage.derived_from.get("content_hash")
    payload = {
        "op": "revise_file",
        "documentId": source,
        "contentType": kind,
        "contentBase64": _file_bytes(usage),
        **({"versionId": own[FILED_VERSION_KEY]} if own.get(FILED_VERSION_KEY) else {}),
        **({"ifMatch": match} if match else {}),
        **({"changeNote": change_note} if change_note else {}),
    }
    return filing_record(await _post(payload, envelope))


def _update_payload(path: str, usage: DraftUsage, filing: dict[str, str]) -> dict[str, Any]:
    common = {
        "documentId": filing[FILED_DOCUMENT_KEY],
        "versionId": filing[FILED_VERSION_KEY],
        "ifMatch": filing[FILED_HASH_KEY],
    }
    kind = file_content_type(path)
    if kind is None:
        return {"op": "update", **common, "content": usage.content or ""}
    return {"op": "update_file", **common, "contentType": kind, "contentBase64": _file_bytes(usage)}


async def _update(path: str, usage: DraftUsage, filing: dict[str, str], envelope: SignedEnvelope) -> dict[str, str]:
    body = await _post(_update_payload(path, usage, filing), envelope, conflict=_NOT_REPLACEABLE_NOW)
    return filing_record(body)


def _project_or_refuse() -> str:
    project_id = project_context.get_project_id_from_context()
    if not project_id:
        raise _Refused(_NO_PROJECT)
    return project_id


_FILE_DRAFT_DESCRIPTION = (
    "Files a draft from the working directory into the project. `path`: `" + DRAFT_ROOT + "<name>.md`; "
    "`title` optional. "
    "Call it only when the user asks („leg das ins Projekt“, „abspeichern“, „ablegen“), not on your own after "
    "every write: the user who files it signs it off, and it becomes a project document like their own upload, "
    "marked as made by you. Again for the same path puts the current draft into the same document. "
    "`folder`: a folder the user named. A file made from a project document files as its own file, unless "
    'the user asks for its new version: `file_as="new_revision"` and `change_note`. '
    '`file_as="separate_file"` only when the user asks for one after a refusal.'
)


declare(
    ToolDeclaration(
        name="file_draft",
        nat_type="file_draft",
        chat=True,
        evidence=NotASource("files a draft from the working directory"),
        corpus=None,
        status="status.action.draftFiled",
        step="filing",
        writes_project_state=True,
        needs=frozenset({Needs.PROJECT, Needs.PERSON}),
        scripts=Scripts.NOT_CALLABLE,
        restricted=Restricted(
            RestrictedKind.NO_COLLECTION_CONTENT, "files the conversation's own draft; returns the filing outcome"
        ),
    )
)


class FileDraftConfig(FunctionBaseConfig, name="file_draft"): ...


@dataclass(frozen=True)
class _Put:
    filing: dict[str, str]
    first: bool
    kind: str | None


async def _refile(path: str, usage: DraftUsage, choice: _Choice, envelope: SignedEnvelope) -> _Put:
    try:
        if usage.filed_kind == FILED_AS_REVISION:
            filing = await _revise(path, usage, envelope, change_note=choice.change_note, own=usage.filing)
            return _Put(filing, first=False, kind=FILED_AS_REVISION)
        return _Put(await _update(path, usage, usage.filing, envelope), first=False, kind=None)
    except _Gone:
        return _Put(await _create(path, usage, choice, envelope), first=True, kind="")


async def _put(path: str, usage: DraftUsage, choice: _Choice, envelope: SignedEnvelope) -> _Put:
    if choice.file_as == FILE_AS_REVISION:
        filing = await _revise(path, usage, envelope, change_note=choice.change_note, own={})
        return _Put(filing, first=False, kind=FILED_AS_REVISION)
    filed = bool(usage.filing.get(FILED_DOCUMENT_KEY))
    if filed and choice.file_as != FILE_AS_SEPARATE:
        return await _refile(path, usage, choice, envelope)
    if filed:
        choice = replace(choice, separate_ref=_separate_reference(path, usage.filing[FILED_DOCUMENT_KEY]))
    return _Put(await _create(path, usage, choice, envelope), first=True, kind="")


def _separate_reference(path: str, filed_document: str) -> str:
    ref = filing_reference(_conversation_id(), path)
    suffix = f"-{hashlib.sha256(filed_document.encode()).hexdigest()[:8]}"
    return f"{ref[: MAX_REF_CHARS - len(suffix)]}{suffix}"


def _filed_message(chosen: str, usage: DraftUsage, choice: _Choice, put: _Put) -> str:
    unmoved = (
        f" It stays in its folder; `folder` „{choice.folder}“ was not applied, because a filed document is not moved."
        if choice.folder and not put.first
        else ""
    )
    if put.kind == FILED_AS_REVISION:
        source = usage.derived_from.get("name") or "the project document"
        return f"Filed in the project as the new version of „{source}“.{unmoved} {_SIGNED_OFF}"
    verb = "Filed in the project" if put.first else "Filed in the project as the current version of the draft"
    return f"{verb}: „{chosen}“.{unmoved} {_SIGNED_OFF}"


async def _file(path: str, choice: _Choice) -> str:
    path = modernize_draft_path(path)
    envelope = _envelope()
    _project_or_refuse()
    backend, usage = await _draft(path)
    chosen = choice.title or draft_title(path, usage.content or "")
    put = await _put(path, usage, replace(choice, title=chosen), envelope)
    filing = put.filing
    if put.first and usage.made_by == MADE_BY_RUN:
        emit_scores(filed_scores(path), writer="file-draft")
    await backend.arecord_filing(path, filing, draft_version=usage.version, kind=put.kind)
    emit_draft_card(
        path=path,
        content=usage.content or "",
        version=usage.version or 1,
        filing=filing,
        title=chosen,
        size=_card_size(usage),
        filed_at_version=usage.version or 1,
        derived_from=usage.derived_from,
    )
    return _filed_message(chosen, usage, choice, put)


def _clean(text: str | None, limit: int) -> str:
    return " ".join((text or "").split())[:limit]


async def run_file_draft(
    path: str,
    title: str | None = None,
    folder: str | None = None,
    file_as: Literal["new_revision", "separate_file"] | None = None,
    change_note: str | None = None,
) -> str:
    choice = _Choice(
        title=_clean(title, MAX_TITLE_CHARS),
        folder=_clean(folder, MAX_FOLDER_CHARS),
        file_as=file_as or "",
        change_note=_clean(change_note, MAX_CHANGE_NOTE_CHARS),
    )
    try:
        return await _file(path, choice)
    except _Refused as refused:
        return refused.message


@register_function(config_type=FileDraftConfig)
async def file_draft(tool_config: FileDraftConfig, builder: Builder):
    yield FunctionInfo.from_fn(run_file_draft, description=_FILE_DRAFT_DESCRIPTION)


_PRESENT_DRAFT_DESCRIPTION = (
    "Shows one file of the working directory to the person, as a card they open and download. Nothing written "
    "under `" + DRAFT_ROOT + "` is shown until you call this. `path`: `" + DRAFT_ROOT + "<name>.<ext>`; "
    "`title` optional. Present what is for the person: a document or file they asked for or will use. Never "
    "present a working file: data you saved for yourself, an intermediate step, a part you merge later. Once "
    "presented, later changes to that file update its card. A filed draft is shown already."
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
            "shows the conversation's own working-directory file as a card; returns that it was shown",
        ),
    )
)


class PresentDraftConfig(FunctionBaseConfig, name="present_draft"): ...


def _draft_path(path: str) -> str:
    candidate = modernize_draft_path(path.strip())
    if candidate.startswith(RUN_WORKSPACE):
        return DRAFT_ROOT + candidate[len(RUN_WORKSPACE) :]
    return candidate


async def run_present_draft(path: str, title: str | None = None) -> str:
    path = _draft_path(path)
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
