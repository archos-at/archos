from __future__ import annotations

from datetime import datetime
from typing import Any
from typing import Literal

from pydantic import BaseModel
from pydantic import Field

Form = Literal["original", "pdf"]
PageKind = Literal["drawing", "text", "table", "photo", "form"]
StateName = Literal["queued", "reading", "searchable", "kept", "held", "waiting", "failed", "forgotten"]
Wanted = Literal["searchable", "kept"]
Priority = Literal["normal", "bulk"]

UNREAD_STATES: frozenset[str] = frozenset({"held", "failed", "kept"})

NO_SUCH_FILE = "no_such_file"
ALREADY_STORED = "already_stored"


class File(BaseModel):
    id: str
    home: str
    media: str
    size: int
    sha256: str
    pages: int | None = None


class Depiction(BaseModel):
    words: str


class PageLook(BaseModel):
    kind: PageKind | None = None


class PageRead(BaseModel):
    transcript: str | None = None
    depiction: Depiction | None = None
    look: PageLook | None = None
    not_read: str | None = None


class PageText(BaseModel):
    number: int
    width: float
    height: float
    text: str
    read: PageRead | None = None


class Pages(BaseModel):
    count: int | None = None
    pages: list[PageText]


class PageWord(BaseModel):
    text: str
    x: float
    y: float
    size: float
    turn: int


class PageWords(BaseModel):
    width: float
    height: float
    unit: float
    printed: int
    widened: bool
    words: list[PageWord]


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
