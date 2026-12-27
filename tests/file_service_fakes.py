from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import UTC
from datetime import datetime
from typing import Any

from agent import corpus_store
from agent import oib_sync
from agent.common import file_service
from agent.common.file_service import FileServiceRefusedError
from agent.common.file_service import FileServiceUnreachableError
from agent.common.files_contract import Declared
from agent.common.files_contract import DeclaredTold
from agent.common.files_contract import Document
from agent.common.files_contract import DocumentQueued
from agent.common.files_contract import RefusalCode


def _told(declared: Declared) -> dict[str, Any]:
    told = {"folder": "", "round": 0, **declared.model_dump(mode="json", exclude_none=True)}
    told["reading"] = {"priority": "normal", "facts": {}, **told["reading"]}
    return told


@dataclass(frozen=True)
class StoredBytes:
    organization_id: str
    home: str
    content: bytes
    media: str


class FakeFileService:
    def __init__(self) -> None:
        self.files: dict[str, StoredBytes] = {}
        self.documents: dict[str, Document] = {}
        self.declarations: list[tuple[str, str, Declared]] = []
        self.forgotten_documents: list[str] = []
        self.forgotten_files: list[str] = []
        self.down = False
        self.refused_names: set[str] = set()
        self.learned: list[Document] = []
        self.learned_is_written = True

    def _answer(self) -> None:
        if self.down:
            raise FileServiceUnreachableError("the file service gave no answer (ConnectError)")

    def store_file(self, organization_id: str, file_id: str, home: str, content: bytes, *, media: str) -> None:
        self._answer()
        self.files.setdefault(file_id, StoredBytes(organization_id, home, content, media))

    def keep(self, name: str, content: bytes) -> corpus_store.FileRow:
        row = corpus_store.record(name, hashlib.sha256(content).hexdigest(), len(content))
        self.files[row.file_id] = StoredBytes(
            corpus_store.PLATFORM_ORGANIZATION, oib_sync.HOME, content, oib_sync.MEDIA
        )
        return row

    def declare(self, organization_id: str, document_id: str, declared: Declared) -> Document:
        self._answer()
        if declared.file not in self.files:
            raise FileServiceRefusedError(
                "the file service refused the call (404)", status=404, code=RefusalCode.no_such_file
            )
        if declared.name in self.refused_names:
            raise FileServiceRefusedError(
                "the file service refused the call (422)", status=422, code=RefusalCode.bad_request
            )
        before = self.documents.get(document_id)
        self.declarations.append((organization_id, document_id, declared))
        told = _told(declared)
        if before is not None and DeclaredTold.model_validate(before.model_dump()) == DeclaredTold.model_validate(told):
            return before
        document = DocumentQueued(
            **told,
            id=document_id,
            revision=(before.revision if before else 0) + 1,
            searchable_passages=0,
            changed=datetime.now(UTC),
            state="queued",
        )
        self.documents[document_id] = document
        return document

    def document(self, organization_id: str, document_id: str) -> Document | None:
        self._answer()
        return self.documents.get(document_id)

    def forget_document(self, organization_id: str, document_id: str) -> None:
        self._answer()
        self.forgotten_documents.append(document_id)
        self.documents.pop(document_id, None)

    def forget_file(self, organization_id: str, file_id: str) -> None:
        self._answer()
        self.forgotten_files.append(file_id)
        self.files.pop(file_id, None)

    def apply_learned(self, document: Document) -> None:
        if not self.learned_is_written:
            raise RuntimeError("the metadata store is down")
        self.learned.append(document)

    @property
    def declared_names(self) -> list[str]:
        return [declared.name for _organization, _document, declared in self.declarations]

    def settle(self, state: str = "searchable") -> None:
        for document_id, document in self.documents.items():
            if document.state in ("queued", "reading", "waiting"):
                self.documents[document_id] = document.model_copy(
                    update={"state": state, "revision": document.revision + 1}
                )


def install(monkeypatch) -> FakeFileService:
    service = FakeFileService()
    for call in ("store_file", "declare", "document", "forget_document", "forget_file"):
        monkeypatch.setattr(file_service, call, getattr(service, call))
    monkeypatch.setattr(oib_sync, "_apply_learned", service.apply_learned)
    return service
