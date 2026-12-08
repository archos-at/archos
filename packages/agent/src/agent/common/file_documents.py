from __future__ import annotations

import os
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from typing import Any
from typing import Literal

import httpx
from pydantic import BaseModel
from pydantic import Field
from pydantic import ValidationError

from agent.common import bff_http

URL_ENV = "FILES_URL"
TOKEN_HEADER = "x-internal-token"
ORGANISATION_HEADER = "x-organization-id"

STORE_TIMEOUT_SECONDS = 300.0
CALL_TIMEOUT_SECONDS = 30.0

StateName = Literal["queued", "reading", "searchable", "kept", "held", "waiting", "failed", "forgotten"]
Wanted = Literal["searchable", "kept"]
Priority = Literal["normal", "bulk"]

UNREAD_STATES: frozenset[str] = frozenset({"held", "failed", "kept"})

NO_SUCH_FILE = "no_such_file"


class Coverage(BaseModel):
    pages: int
    text: int
    transcribed: int
    drawings: int
    drawings_read: int
    not_read: int
    render_cap: int
    vision_failed: int
    transcription_failed: int
    transcription_cap: int


class SheetFacts(BaseModel):
    document_number: str | None = None
    revision: str | None = None
    revision_date: str | None = None
    scale: str | None = None
    title: str | None = None
    page: int


class Party(BaseModel):
    role: str
    name: str


class Dated(BaseModel):
    kind: str
    date: str
    quote: str


class Place(BaseModel):
    address: str | None = None
    municipality: str | None = None
    state: str | None = None


class Fact(BaseModel):
    key: str
    value: str
    unit: str | None = None
    page: int
    quote: str


class DocumentFacts(BaseModel):
    document_type: str
    document_class: str | None = None
    tag: str
    disciplines: list[str]
    topics: list[str]
    summary: str
    title: str | None = None
    parties: list[Party]
    dates: list[Dated]
    place: Place
    facts: list[Fact]


class Understood(BaseModel):
    facts: DocumentFacts


class Learned(BaseModel):
    coverage: Coverage
    sheet: SheetFacts | None = None
    document: Understood | None = None


class AgentAuthorship(BaseModel):
    approved_by: str | None = None
    approved_at: str | None = None
    producer: str | None = None


class Facts(BaseModel):
    licence: str | None = None
    quote_limit: int | None = None
    ai_processing_attested: bool | None = None
    edition: str | None = None
    country: str | None = None
    released: bool | None = None
    doc_class: str | None = None
    project: dict[str, Any] | None = None
    written_by_agent: AgentAuthorship | None = None
    filed_mail: bool = False
    tags: list[str] | None = None
    topics: list[str] | None = None
    type_tag: str | None = None
    superseded: bool = False


class Reading(BaseModel):
    priority: Priority = "normal"
    facts: Facts = Field(default_factory=Facts)
    screening: dict[str, Any]


class Declared(BaseModel):
    file: str
    scope: str
    name: str
    folder: str = ""
    wanted: Wanted
    round: int = 0
    reading: Reading


class Document(Declared):
    id: str
    revision: int
    searchable_passages: int
    changed: datetime
    state: StateName
    pages: int | None = None
    passages: int | None = None
    learned: Learned | None = None
    reason: str | None = None


class Changed(BaseModel):
    documents: list[Document]


class StoredFile(BaseModel):
    id: str
    home: str
    media: str
    size: int
    sha256: str


class FileDocumentsError(RuntimeError):
    def __init__(self, message: str, *, status: int | None = None, code: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


class FileDocumentsNotConfiguredError(FileDocumentsError): ...


class FileDocumentsUnreachableError(FileDocumentsError): ...


def base_url() -> str | None:
    return os.environ.get(URL_ENV, "").strip().rstrip("/") or None


@contextmanager
def _client(organization_id: str, timeout: float) -> Iterator[httpx.Client]:
    url, token = base_url(), bff_http.internal_token()
    if not url:
        raise FileDocumentsNotConfiguredError(f"{URL_ENV} is not configured")
    if not token:
        raise FileDocumentsNotConfiguredError(f"{bff_http.INTERNAL_TOKEN_ENV} is not configured")
    headers = {TOKEN_HEADER: token, ORGANISATION_HEADER: organization_id}
    with httpx.Client(base_url=url, headers=headers, timeout=timeout, trust_env=False) as client:
        try:
            yield client
        except httpx.HTTPError as exc:
            raise FileDocumentsUnreachableError(f"the file service gave no answer ({type(exc).__name__})") from exc


def _refusal(response: httpx.Response) -> FileDocumentsError:
    try:
        body: Any = response.json()
    except ValueError:
        body = None
    code = body.get("error") if isinstance(body, dict) else None
    return FileDocumentsError(
        f"the file service refused the call ({response.status_code})",
        status=response.status_code,
        code=code if isinstance(code, str) else None,
    )


def _parsed[Shape: BaseModel](shape: type[Shape], response: httpx.Response) -> Shape:
    if not response.is_success:
        raise _refusal(response)
    try:
        return shape.model_validate_json(response.content)
    except ValidationError as exc:
        raise FileDocumentsError(
            f"the file service answered with something that is no {shape.__name__}", status=response.status_code
        ) from exc


def store_file(organization_id: str, file_id: str, home: str, content: bytes, *, media: str) -> None:
    with _client(organization_id, STORE_TIMEOUT_SECONDS) as client:
        response = client.put(
            f"/v1/files/{file_id}", params={"home": home}, content=content, headers={"content-type": media}
        )
    if response.status_code == 409 and _refusal(response).code == "already_stored":
        return
    _parsed(StoredFile, response)


def declare(organization_id: str, document_id: str, declared: Declared) -> Document:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        return _parsed(Document, client.put(f"/v1/documents/{document_id}", json=declared.model_dump(mode="json")))


def document(organization_id: str, document_id: str) -> Document | None:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        response = client.get(f"/v1/documents/{document_id}")
    if response.status_code == 404:
        return None
    return _parsed(Document, response)


def forget_document(organization_id: str, document_id: str) -> None:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        response = client.delete(f"/v1/documents/{document_id}")
    if response.status_code not in (204, 404):
        raise _refusal(response)


def forget_file(organization_id: str, file_id: str) -> None:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        response = client.delete(f"/v1/files/{file_id}")
    if response.status_code not in (204, 404):
        raise _refusal(response)
