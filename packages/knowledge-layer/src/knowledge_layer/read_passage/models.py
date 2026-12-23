from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from pydantic import AliasChoices
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import model_validator


class ReadPassageInput(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    document: str = Field(
        default="", description="Id, file name or title, exactly as a listing or a hit printed it; alone, its outline."
    )
    citation: str | None = Field(default=None, description="A source's citation, instead of `document` and `page`.")
    clause: str | int | None = Field(
        default=None,
        validation_alias=AliasChoices("clause", "punkt"),
        description="A number (`3.5` brings 3.5.1 and the rest) or a table's caption.",
    )
    page: int | str | None = None
    pages: str | int | None = Field(default=None, description="A range (`4-6`), at most 30 pages.")
    cursor: str | None = Field(default=None, description="From a read that stopped early, to go on.")
    shelf: str | None = None
    jurisdiction: str | None = Field(
        default=None,
        description=(
            "The Land whose binding editions this read is for: a full name, alias or territory id the binding data "
            "names. Omitted, the read uses the project's site, and without one pass it, or ask the person "
            "where the project is. An unknown or "
            "ambiguous jurisdiction is refused with the names it accepts."
        ),
    )
    edition: str | None = Field(
        default=None,
        description=(
            "The edition to read when `document` names a work with more than one: its edition label as a listing or "
            "hit prints it (for example `Ausgabe Mai 2023`), or its year. Omitted, the one binding at the site is "
            "read."
        ),
    )
    against: str | None = Field(
        default=None,
        description=(
            "Another document's id, file name or display title to compare with `document`. Returns the same clause "
            "or page from both documents verbatim, with each document's citation; the model compares the wording. "
            "Requires `clause` or `page`."
        ),
    )
    changes: bool = Field(default=False, description="Of a change list: only the changes it marks.")
    conclusion: str = ""

    @model_validator(mode="after")
    def _read_a_citation_as_document_and_page(self) -> ReadPassageInput:
        if not (self.citation or "").strip() or self.document.strip():
            return self
        from agent.citations.citation_keys import parse_citation_key

        cited, page = parse_citation_key(self.citation.strip())
        self.document = cited.strip()
        if page is not None and self.page is None and self.pages is None:
            self.page = page
        return self


@dataclass(frozen=True)
class PassageTarget:
    collection: str
    file_name: str
    shelf: str | None
    current: str | None = None
    mail_origin: Mapping[str, Any] | None = field(default=None, compare=False)
    document_id: str | None = None
    folder_path: str = field(default="", compare=False)
    title: str | None = field(default=None, compare=False)
    newer_read: Any = field(default=None, compare=False)

    @property
    def selector(self) -> dict[str, Any]:
        from knowledge_layer.vector_store import document_chunks

        return document_chunks(self.file_name, self.document_id)


@dataclass(frozen=True)
class Fetched:
    chunks: list[Any]
    failures: list[BaseException]
    structural: bool
