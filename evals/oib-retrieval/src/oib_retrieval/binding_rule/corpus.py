from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from collections.abc import Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest import mock

from oib_retrieval.binding_rule import release
from oib_retrieval.binding_rule.questions import ProjectPassage
from oib_retrieval.binding_rule.questions import change_key
from oib_retrieval.binding_rule.questions import place_key

BASE = "base_corpus"
PROJECT = "proj_binding_rule"
OFFICE = "org_binding_rule"
NAMESPACE = uuid.UUID("5d1c7a58-4b1e-4c57-9e0f-7d6f0a8f2b11")
UNKNOWN_CLASS = "doc_class: None"
CHANGE_CLASS = "oib_amendment"


@dataclass(frozen=True)
class IndexedFile:
    scope: str
    file_name: str
    doc_class: str | None
    document_type: str | None
    mark: dict[str, Any]
    passages: tuple[Passage, ...]
    display_title: str | None = None


@dataclass(frozen=True)
class Passage:
    key: str
    text: str
    embedded: str
    metadata: dict[str, Any]

    @property
    def chunk_id(self) -> str:
        return str(uuid.uuid5(NAMESPACE, f"{self.key}\n{self.embedded}"))


def law_files(directory: Path) -> list[IndexedFile]:
    return [_law_file(directory, text) for text in release.law_texts()]


def _law_file(directory: Path, text: release.LawText) -> IndexedFile:
    cut = directory / f"{Path(text.file_name).stem}.law.json"
    rows = json.loads(cut.read_text(encoding="utf-8"))
    passages = tuple(
        Passage(
            key=place_key(text.edition, row["place"].get("clause_id")),
            text=row["text"],
            embedded=row["embedded"].replace(UNKNOWN_CLASS, f"doc_class: {text.doc_class}", 1),
            metadata={**row["place"], "file_name": text.file_name, "doc_class": text.doc_class},
        )
        for row in rows
    )
    return IndexedFile(
        BASE, text.file_name, text.doc_class, None, release.release_mark(text), passages, text.display_title
    )


def change_files(directory: Path, names: Sequence[str]) -> list[IndexedFile]:
    return [_change_file(directory, name) for name in names]


def _change_file(directory: Path, file_name: str) -> IndexedFile:
    rows = json.loads((directory / f"{Path(file_name).stem}.law.json").read_text(encoding="utf-8"))
    passages = tuple(
        Passage(
            key=change_key(file_name),
            text=row["text"],
            embedded=row["embedded"].replace(UNKNOWN_CLASS, f"doc_class: {CHANGE_CLASS}", 1),
            metadata={**row["place"], **(row.get("changes") or {}), "file_name": file_name, "doc_class": CHANGE_CLASS},
        )
        for row in rows
    )
    return IndexedFile(BASE, file_name, CHANGE_CLASS, None, release.unedited_mark(), passages)


def project_files(passages: Sequence[ProjectPassage]) -> list[IndexedFile]:
    return [
        _project_file([passage for passage in passages if passage.file_name == name])
        for name in dict.fromkeys(passage.file_name for passage in passages)
    ]


def _project_file(passages: Sequence[ProjectPassage]) -> IndexedFile:
    first = passages[0]
    cut = tuple(
        Passage(
            key=passage.key,
            text=f"{passage.place} {passage.title}\n{passage.text}",
            embedded=f"file_name: {passage.file_name}\npage_label: {page}\ncontent_type: text\n\n"
            f"{passage.place} {passage.title}\n{passage.text}",
            metadata={
                "file_name": passage.file_name,
                "page_label": str(page),
                "content_type": "text",
                "chunking": "section",
                "section_path": f"{passage.place} {passage.title}",
            },
        )
        for page, passage in enumerate(passages, start=1)
    )
    return IndexedFile(PROJECT, first.file_name, None, first.document_type, {"office_id": OFFICE}, cut)


@contextmanager
def known_documents(files: Sequence[IndexedFile]) -> Iterator[None]:
    from agent import knowledge
    from agent.knowledge import factory

    by_name = {
        (file.scope, file.file_name): SimpleNamespace(
            file_name=file.file_name, doc_class=file.doc_class, dossier={"document_type": file.document_type}
        )
        for file in files
    }

    def documents(scope: str, file_names: Sequence[str], **_: Any) -> list[SimpleNamespace]:
        return [by_name[(scope, name)] for name in file_names if (scope, name) in by_name]

    async def available(scope: str) -> list[SimpleNamespace]:
        return [document for (held, _), document in by_name.items() if held == scope]

    titles = {(file.scope, file.file_name): file.display_title for file in files if file.display_title}

    def display_titles(scope: str, file_names: Sequence[str], **_: Any) -> dict[str, str]:
        return {name: titles[(scope, name)] for name in file_names if (scope, name) in titles}

    with (
        mock.patch.object(factory, "get_document_display_titles", display_titles),
        mock.patch.object(knowledge, "get_documents", documents),
        mock.patch.object(knowledge, "get_available_documents_async", available),
    ):
        yield


def write(files: Sequence[IndexedFile], vectors: dict[str, list[float]], identity: dict[str, str]) -> None:
    from knowledge_layer.vector_store import get_store
    from knowledge_layer_testing.chunk_writer import ChunkRecord
    from knowledge_layer_testing.chunk_writer import upsert

    store = get_store(identity)
    for file in files:
        records = [
            ChunkRecord(passage.chunk_id, passage.text, vectors[passage.embedded], passage.metadata, ordinal)
            for ordinal, passage in enumerate(file.passages)
        ]
        upsert(store, file.scope, records, {**file.mark, "document_type": file.document_type})


def keys_by_chunk(files: Sequence[IndexedFile]) -> dict[str, str]:
    return {passage.chunk_id: passage.key for file in files for passage in file.passages}


def marks_by_chunk(files: Sequence[IndexedFile]) -> dict[str, str]:
    return {
        passage.chunk_id: _marked(passage)
        for file in files
        for passage in file.passages
        if "change_marks" in passage.metadata
    }


def _marked(passage: Passage) -> str:
    kinds = {
        mark["kind"] for mark in passage.metadata["change_marks"] if passage.text[mark["start"] : mark["end"]].strip()
    }
    return "content" if "content" in kinds else "editorial" if kinds else "unchanged"


def titles_by_chunk(files: Sequence[IndexedFile]) -> dict[str, str]:
    from agent.common.norm_registry import guess_display_title

    titles = {file.file_name: file.display_title or guess_display_title(file.file_name) or "" for file in files}
    return {
        passage.chunk_id: titles[file.file_name] for file in files if file.scope == BASE for passage in file.passages
    }
