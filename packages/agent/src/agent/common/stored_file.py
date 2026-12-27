from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from dataclasses import field
from typing import Any
from typing import Literal

from agent.common import bff_http
from agent.common import file_service
from agent.common.files_contract import RefusalCode
from agent.common.pinned_versions import pinned_version
from agent.common.version_ref import ServedVersion
from agent.common.version_ref import VersionSelector
from agent.common.version_ref import served_version

DOCUMENT_FILE_PATH = "/api/internal/document-file"

AMBIGUOUS_NAME = "ambiguous_name"

READ_TIMEOUT_SECONDS = 30.0

MISSING_FILE_MESSAGE = "The file of '{name}' is missing from storage; ask the person to upload it again."

Reason = Literal[
    "refused",
    "unreachable",
    "missing",
    "no_store",
    "no_organization",
    "too_large",
    "read_failed",
    "ambiguous",
    "no_pdf_form",
    "no_such_version",
    "version_held",
    "licensed_copy",
    "still_reading",
    "unread",
    "held",
]

VERSION_REFUSALS: frozenset[str] = frozenset({"no_such_version", "version_held"})

UNCHECKED_REASONS: frozenset[str] = frozenset({"still_reading", "unread", "held"})

TOLD_REFUSALS: frozenset[str] = VERSION_REFUSALS | UNCHECKED_REASONS

INDEX_FALLBACK_REASONS: frozenset[str] = frozenset({"missing", "no_store", "unreachable", "no_organization"})


class StoredFileUnavailable(Exception):
    def __init__(self, reason: Reason, *, size: int | None = None) -> None:
        super().__init__(reason)
        self.reason: Reason = reason
        self.size = size


class AmbiguousDocumentName(Exception):
    def __init__(self, file_name: str) -> None:
        super().__init__(file_name)
        self.file_name = file_name


@dataclass(frozen=True)
class StoredFile:
    organization_id: str
    file_id: str
    answer: Mapping[str, Any] = field(default_factory=dict)

    def _text(self, name: str) -> str | None:
        value = self.answer.get(name)
        return value if isinstance(value, str) and value else None

    @property
    def document_id(self) -> str | None:
        return self._text("documentId")

    @property
    def version_id(self) -> str | None:
        return self._text("versionId")

    @property
    def content_type(self) -> str | None:
        return self._text("contentType")

    @property
    def served(self) -> ServedVersion | None:
        return served_version(self.answer)


def ambiguous_name_message(file_name: str) -> str:
    return (
        f"Ambiguous: more than one document here is called '{file_name}'; they lie in different folders. Ask the "
        "person which one is meant, then name it by its document id or its folder path (Ordner/Name, /Name at "
        "the top level); never pick one."
    )


def document_file_query(
    collection: str, file_name: str, document_id: str | None = None, version: VersionSelector | None = None
) -> dict[str, str]:
    query = {"collection": collection, "filename": file_name}
    if document_id:
        query["documentId"] = document_id
    version = version or pinned_version(document_id)
    if version is not None:
        query["version"] = version.query
    return query


def _refusal_reason(refusal: bff_http.BffRefusedError) -> str | None:
    details = refusal.body.get("details")
    reason = details.get("reason") if isinstance(details, dict) else refusal.body.get("reason")
    return reason if isinstance(reason, str) else None


_UNCHECKED = {
    "still_reading": (
        "'{name}' is still being read: until that is done and its content is checked, no tool can open it. Do not try "
        "other tools on it. Tell the person that this file is not ready yet and that they can ask again once the chat "
        "shows it as read, and do now what does not need it."
    ),
    "unread": (
        "'{name}' could not be read: it may be damaged or of a kind that is not read, so no tool can open it. Do not "
        "try other tools on it. Tell the person so and ask for the file exported or saved again."
    ),
    "held": (
        "'{name}' is held back by the check of its content, so no tool can open it. Do not try other tools on it. Tell "
        "the person so; a reviewer of the office can release it."
    ),
}


def unchecked_message(file_name: str, reason: str) -> str:
    return _UNCHECKED[reason].format(name=file_name)


def told_refusal_message(file_name: str, version: VersionSelector | None, reason: str) -> str:
    if reason in UNCHECKED_REASONS:
        return unchecked_message(file_name, reason)
    return version_refusal_message(file_name, version, reason)


def version_refusal_message(file_name: str, version: VersionSelector | None, reason: str) -> str:
    asked = f"{file_name}@{version.shown()}" if version is not None else file_name
    if reason == "no_such_version":
        return f"'{asked}' does not exist. List the versions with `document-version-get` and `view: list`."
    return f"The bytes of '{asked}' have not passed screening, so no model may read them; tell the person."


def names_several_documents(refusal: bff_http.BffRefusedError) -> bool:
    return refusal.status == 409 and _refusal_reason(refusal) == AMBIGUOUS_NAME


_LICENSED_COPY_CODES = frozenset({"LICENSED_COPY_NOT_SENT", "BASE_COPY_HELD"})


def _reason_of(refusal: bff_http.BffRefusedError) -> Reason:
    if refusal.code in _LICENSED_COPY_CODES:
        return "licensed_copy"
    if names_several_documents(refusal):
        return "ambiguous"
    reason = _refusal_reason(refusal)
    if refusal.status == 404 and reason == "no_such_version":
        return "no_such_version"
    if refusal.status == 404 and reason == "version_held":
        return "version_held"
    if refusal.status == 404 and reason == "still_reading":
        return "still_reading"
    if refusal.status == 404 and reason == "unread":
        return "unread"
    if refusal.status == 404 and reason == "held":
        return "held"
    if refusal.status == 404 and reason == "no_bytes":
        return "missing"
    if refusal.status >= 500:
        return "unreachable"
    return "refused"


def _organization(organization_id: str | None) -> str:
    from agent.project_context import get_organization_id_from_context

    found = organization_id or get_organization_id_from_context()
    if not found:
        raise StoredFileUnavailable("no_organization")
    return found


def _kept_text(collection: str, file_name: str, document_id: str | None) -> str | None:
    """The id of a text this chat kept by itself: the app has no document of it, only the file service."""
    from agent.knowledge import session_texts

    kept = session_texts.document_id(collection, file_name)
    return kept if document_id == kept and collection == session_texts.session_scope() else None


def _locate_kept_text(organization_id: str, document_id: str, version: VersionSelector | None) -> StoredFile:
    if version is not None:
        raise StoredFileUnavailable("no_such_version")
    try:
        kept = file_service.document(organization_id, document_id)
    except file_service.FileServiceError as exc:
        raise unavailable(exc) from exc
    if kept is None:
        raise StoredFileUnavailable("missing")
    return StoredFile(organization_id, kept.file, {"documentId": document_id})


def locate_stored_file(
    collection: str,
    file_name: str,
    headers: Mapping[str, str],
    *,
    document_id: str | None = None,
    organization_id: str | None = None,
    calibrations_page: int | None = None,
    version: VersionSelector | None = None,
    history: bool = False,
    for_script: bool = False,
) -> StoredFile:
    if kept := _kept_text(collection, file_name, document_id):
        return _locate_kept_text(_organization(organization_id), kept, version)
    query: dict[str, Any] = document_file_query(collection, file_name, document_id, version)
    if history:
        query["history"] = "1"
    if for_script:
        query["forScript"] = "1"
    if organization_id:
        query["organizationId"] = organization_id
    if calibrations_page is not None:
        query["calibrationsPage"] = calibrations_page
    try:
        body = bff_http.get_json(DOCUMENT_FILE_PATH, timeout=10.0, query=query, headers=headers)
    except bff_http.BffRefusedError as exc:
        raise StoredFileUnavailable(_reason_of(exc)) from exc
    except bff_http.BffError as exc:
        raise StoredFileUnavailable("unreachable") from exc
    file_id = body.get("fileId") if isinstance(body, dict) else None
    if not isinstance(file_id, str) or not file_id:
        raise StoredFileUnavailable("missing")
    return StoredFile(_organization(organization_id), file_id, body)


def unavailable(error: file_service.FileServiceError) -> StoredFileUnavailable:
    if isinstance(error, file_service.FileServiceNotConfiguredError):
        return StoredFileUnavailable("no_store")
    if isinstance(error, file_service.FileTooLargeError):
        return StoredFileUnavailable("too_large", size=error.size)
    if isinstance(error, file_service.FileServiceRefusedError) and error.code == RefusalCode.no_such_form:
        return StoredFileUnavailable("no_pdf_form")
    if isinstance(error, file_service.FileServiceRefusedError) and error.no_such_file:
        return StoredFileUnavailable("missing")
    return StoredFileUnavailable("read_failed")


def read_stored_file(
    stored: StoredFile,
    max_bytes: int,
    *,
    form: file_service.Form = "original",
    timeout: float = READ_TIMEOUT_SECONDS,
) -> bytes:
    try:
        return file_service.file_bytes(
            stored.organization_id, stored.file_id, max_bytes=max_bytes, timeout=timeout, form=form
        )
    except file_service.FileServiceError as exc:
        raise unavailable(exc) from exc
