from __future__ import annotations

import io

import knowledge_layer.view_image as view
import pypdfium2 as pdfium
import pytest

from agent.common.stored_file import StoredFile
from agent_testing.canvas import answering
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import JPEG
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import stand_in_file_service
from agent_testing.file_service import words


def _pdf() -> bytes:
    doc = pdfium.PdfDocument.new()
    doc.new_page(595, 842)
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


@pytest.fixture
def stored(monkeypatch):
    asked: list[tuple[str, str]] = []
    service = stand_in_file_service(monkeypatch)
    service.hold(data=_pdf(), pictures={1: JPEG, 2: JPEG}, words={1: words(), 2: words()})

    async def locate(collection, file_name, organization_id=None, document_id=None, version=None, strict=False):
        asked.append((collection, file_name))
        return StoredFile(ORGANISATION, FILE_ID) if collection == "proj_1" else None

    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true")
    monkeypatch.setenv("VLM_API_KEY", "sk-test")
    monkeypatch.setattr(view, "_corpus_file", lambda _name: None)
    monkeypatch.setattr(view, "locate", locate)
    monkeypatch.setattr(view, "turn_sees", _sees)
    return asked


@pytest.fixture(autouse=True)
def room(monkeypatch, calls):
    answering(monkeypatch, calls, {"ok": True})
    return calls


async def _sees():
    return True
