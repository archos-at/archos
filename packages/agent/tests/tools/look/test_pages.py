from __future__ import annotations

import base64
import io
from typing import Any

import knowledge_layer.view_image as view
import pypdfium2 as pdfium
import pytest
from agent_testing.bff import fake_bff
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import stand_in_file_service

from agent.common import image_view_budget
from agent.common.stored_file import StoredFile
from agent.knowledge import AvailableDocument
from agent.knowledge.turn_inventory import set_turn_documents
from agent.tools.look import page
from agent.tools.look import register
from agent.tools.look.register import run_look

PAGE = "aaaaaaaa-0000-4000-8000-00000000000a"
CURRENT = "bbbbbbbb-0000-4000-8000-00000000000b"
TYPED = "cccccccc-0000-4000-8000-00000000000c"

PUBLISHED = {
    "documentId": PAGE,
    "contentType": "text/markdown",
    "versionId": CURRENT,
    "versionNumber": 1,
    "versionState": "published",
    "isCurrent": True,
    "versionCount": 2,
}

STILL_TYPED = {**PUBLISHED, "newerDraft": {"versionId": TYPED, "versionNumber": 2, "versionState": "draft"}}


def _drawn(sheets: int = 2) -> dict[str, Any]:
    document = pdfium.PdfDocument.new()
    for _ in range(sheets):
        document.new_page(645, 912)
    pdf = io.BytesIO()
    document.save(pdf)
    blob = base64.b64encode(pdf.getvalue()).decode("ascii")
    resource = {"uri": f"workspace://operation/wiki-rendition-get/{PAGE}", "mimeType": "application/pdf", "blob": blob}
    return {"jsonrpc": "2.0", "id": 1, "result": {"content": [{"type": "resource", "resource": resource}]}}


def _refused(status: int) -> dict[str, Any]:
    problem = {"type": "urn:problem-type:x", "title": "x", "status": status, "detail": "x", "code": "X"}
    result = {"isError": True, "content": [{"type": "text", "text": "x"}], "structuredContent": {"problem": problem}}
    return {"jsonrpc": "2.0", "id": 1, "result": result}


@pytest.fixture(autouse=True)
def _a_page_on_the_shelf(monkeypatch):
    async def sees() -> bool:
        return True

    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true")
    monkeypatch.setenv("VLM_API_KEY", "sk-test")
    monkeypatch.setattr(view, "_corpus_file", lambda _name: None)
    monkeypatch.setattr(view, "turn_sees", sees)
    stand_in_file_service(monkeypatch)
    set_turn_documents(
        [AvailableDocument(file_name="Jour fixe.md", shelf="project", collection="proj_1", document_id=PAGE)]
    )
    yield
    set_turn_documents(None)


@pytest.fixture
def stored(monkeypatch):
    def hold(answer: dict[str, Any]) -> None:
        async def locate(*_: Any, **__: Any) -> StoredFile:
            return StoredFile(ORGANISATION, FILE_ID, answer)

        monkeypatch.setattr(view, "locate", locate)

    hold(STILL_TYPED)
    return hold


@pytest.fixture
def asked(monkeypatch) -> list[tuple[str, dict]]:
    calls: list[tuple[str, dict]] = []
    through = page.read_operation_result

    async def read(name: str, given: dict):
        calls.append((name, given))
        return await through(name, given)

    monkeypatch.setattr(page, "read_operation_result", read)
    return calls


@pytest.fixture
def noted(monkeypatch) -> list[dict[str, Any]]:
    kept: list[dict[str, Any]] = []
    monkeypatch.setattr(
        register, "note_look", lambda resolved, number, *_, **more: kept.append({"page": number, **more})
    )
    return kept


class TestAPageIsSeenAsPeopleSeeIt:
    async def test_it_is_drawn_by_the_operation_a_person_s_own_agent_has_and_counts_as_a_look(
        self, monkeypatch, stored, asked
    ) -> None:
        fake_bff(monkeypatch, _drawn(), token="t")
        token = image_view_budget.begin_image_view_budget()
        try:
            result = await run_look("Jour fixe.md")
            left = image_view_budget.remaining_views_text()
        finally:
            image_view_budget.end_image_view_budget(token)

        assert isinstance(result, list), result
        assert result[0]["text"].startswith("Page 1 of 2 of the page 'Jour fixe.md' as it stands now")
        assert result[1]["type"] == "image_url"
        assert asked == [("document-get", {"id": PAGE, "view": "page-rendition"})]
        assert left and left in result[0]["text"]

    async def test_what_is_cited_is_the_version_that_was_shown(self, monkeypatch, stored, noted) -> None:
        fake_bff(monkeypatch, _drawn(), token="t")
        await run_look("Jour fixe.md", page=2)

        stored(PUBLISHED)
        fake_bff(monkeypatch, _drawn(), token="t")
        await run_look("Jour fixe.md")

        assert [(look["page"], look["revision_id"]) for look in noted] == [(2, TYPED), (1, CURRENT)]

    async def test_a_version_asked_for_is_the_one_that_is_drawn(self, monkeypatch, stored, asked, noted) -> None:
        fake_bff(monkeypatch, _drawn(), token="t")

        result = await run_look("Jour fixe.md@v1")

        assert isinstance(result, list) and "in v1" in result[0]["text"]
        assert asked == [("document-get", {"id": PAGE, "versionId": CURRENT, "view": "page-rendition"})]
        assert noted[0]["revision_id"] == CURRENT

    async def test_a_box_of_it_is_shown_sharper(self, monkeypatch, stored) -> None:
        fake_bff(monkeypatch, _drawn(), token="t")

        result = await run_look("Jour fixe.md", region=[0.1, 0.1, 0.4, 0.2])

        assert isinstance(result, list) and "Jour fixe.md" in result[0]["text"]

    async def test_a_sheet_it_does_not_have_is_named_with_how_many_there_are(self, monkeypatch, stored) -> None:
        fake_bff(monkeypatch, _drawn(), token="t")

        assert "has no page 7; it has 2" in str(await run_look("Jour fixe.md", page=7))


class TestWhatCannotBeDrawnSaysSo:
    @pytest.mark.parametrize(
        ("status", "sentence"),
        [
            (404, page.NOT_A_PAGE),
            (413, page.TOO_LARGE),
            (502, page.NOT_NOW),
            (503, page.NOT_NOW),
            (403, page.NOT_DRAWN),
        ],
    )
    async def test_a_refusal_is_a_sentence_and_no_look_is_cited(
        self, monkeypatch, stored, noted, status, sentence
    ) -> None:
        fake_bff(monkeypatch, _refused(status), token="t")

        result = await run_look("Jour fixe.md")

        assert result == f"[look] {sentence.format(name='Jour fixe.md', status=status)}"
        assert noted == []

    async def test_a_drawing_is_not_taken_for_a_page(self, asked) -> None:
        drawn = await page.draw_page("Plan.pdf", None)(StoredFile(ORGANISATION, FILE_ID, {"documentId": PAGE}))

        assert drawn is None and asked == []
