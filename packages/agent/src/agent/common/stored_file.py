from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from dataclasses import field
from typing import Any
from typing import Literal

from agent.common import bff_http
from agent.common import file_service
from agent.common.files_contract import RefusalCode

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
]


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


def ambiguous_name_message(file_name: str) -> str:
    return (
        f"Ambiguous: more than one document here is called '{file_name}'; they lie in different folders. Ask the "
        "person which one is meant, then name it by its document id or its folder path (Ordner/Name, /Name at "
        "the top level); never pick one."
    )


def document_file_query(collection: str, file_name: str, document_id: str | None = None) -> dict[str, str]:
    query = {"collection": collection, "filename": file_name}
    if document_id:
        query["documentId"] = document_id
    return query


def names_several_documents(refusal: bff_http.BffRefusedError) -> bool:
    details = refusal.body.get("details")
    reason = details.get("reason") if isinstance(details, dict) else refusal.body.get("reason")
    return refusal.status == 409 and reason == AMBIGUOUS_NAME


def _organization(organization_id: str | None) -> str:
    from agent.project_context import get_organization_id_from_context

    found = organization_id or get_organization_id_from_context()
    if not found:
        raise StoredFileUnavailable("no_organization")
    return found


def locate_stored_file(
    collection: str,
    file_name: str,
    headers: Mapping[str, str],
    *,
    document_id: str | None = None,
    organization_id: str | None = None,
    calibrations_page: int | None = None,
) -> StoredFile:
    query: dict[str, Any] = document_file_query(collection, file_name, document_id)
    if organization_id:
        query["organizationId"] = organization_id
    if calibrations_page is not None:
        query["calibrationsPage"] = calibrations_page
    try:
        body = bff_http.get_json(DOCUMENT_FILE_PATH, timeout=10.0, query=query, headers=headers)
    except bff_http.BffRefusedError as exc:
        raise StoredFileUnavailable("ambiguous" if names_several_documents(exc) else "refused") from exc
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
