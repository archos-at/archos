from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from pydantic import Field

from public_sources.access.base import AccessConfig
from public_sources.access.base import AccessError
from public_sources.access.base import AccessType
from public_sources.access.base import Fetched
from public_sources.access.base import Strict
from public_sources.access.base import if_changed_since


class Document(Strict):
    id: str
    url: str
    title: str = ""


class WebDocumentConfig(AccessConfig):
    documents: tuple[Document, ...] = Field(min_length=1)

    def urls(self) -> list[str]:
        return [document.url for document in self.documents]


class WebDocument(AccessType):
    name = "web_document"
    config_model = WebDocumentConfig
    served_operations = ("document",)

    def document(self, document_id: str) -> Document:
        for document in self.config.documents:
            if document.id == document_id:
                return document
        raise AccessError(f"{self.source.id}: no document {document_id!r}")

    async def fetch(self, client, operation: str, args: Mapping[str, Any]) -> Fetched:
        if operation != "document":
            raise AccessError(f"{self.source.id}: web_document serves the 'document' operation, not {operation!r}")
        document = self.document(str(args.get("id", "")))
        return await self._get(client, document.url, headers=if_changed_since(args))
