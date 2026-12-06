from __future__ import annotations

import base64
import io
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from knowledge_layer.ingest import revisions
from knowledge_layer.ingest import sheet_match
from knowledge_layer.ingest.sheet_match import SheetLook
from knowledge_layer_testing.pdf_fixtures import build_placed_pdf
from PIL import Image

from agent.common.decisions import Decision


def _pdf(label: str) -> bytes:
    return build_placed_pdf([[(label, 100, 300, 24.0)]])


def _row(name: str, added: str = "2026-11-01") -> Any:
    return SimpleNamespace(file_name=name, added_at=added, document_id=None)


def _choice(value: str, p: float) -> Decision:
    return Decision(answers={"earlier": {"type": "choice", "choice": value, "probabilities": {value: p}}})


@pytest.fixture
def new_sheet(tmp_path: Path) -> SheetLook:
    path = tmp_path / "scan_0314.pdf"
    path.write_bytes(_pdf("Grundriss EG"))
    return SheetLook(str(path), 1, "org_1")


def test_the_new_sheet_and_each_candidate_are_shown_as_numbered_images(new_sheet, monkeypatch):
    asked: list[tuple[list[dict[str, Any]], dict[str, Any]]] = []

    def decide(state, questions, *, slot, timeout, organization_id):
        asked.append((state, questions))
        assert slot == "revision:sheet_match" and organization_id == "org_1"
        return _choice("s2", 0.92)

    monkeypatch.setattr(sheet_match.decisions, "decide_blocking", decide)
    rows = [_row("Planung_alt.pdf", "2026-11-02"), _row("Lageplan.pdf", "2026-11-01"), _row("notes.docx")]

    verdict = sheet_match.match_sheet(new_sheet, rows, "proj_1", load=lambda shown: [_pdf("A"), _pdf("B")])

    assert verdict is not None
    assert (verdict.of, verdict.basis, verdict.confidence) == ("Lageplan.pdf", "sheet", 0.92)
    state, questions = asked[0]
    assert [part["type"] for part in state] == ["text", "image_url", "text", "image_url", "text", "image_url"]
    assert state[2]["text"] == "Existing sheet 1:"
    assert set(questions["earlier"]["criteria"]) == {"s1", "s2", "none"}
    for part in state[1::2]:
        image = Image.open(io.BytesIO(base64.b64decode(part["image_url"]["url"].split(",", 1)[1])))
        assert 280 <= min(image.size) and max(image.size) <= 1568


@pytest.mark.parametrize("answer", [_choice("s1", 0.6), _choice("none", 0.99), _choice("s9", 0.99), None])
def test_an_unsure_or_impossible_answer_proposes_nothing(new_sheet, monkeypatch, answer):
    monkeypatch.setattr(sheet_match.decisions, "decide_blocking", lambda *a, **k: answer)

    assert (
        sheet_match.match_sheet(new_sheet, [_row("Planung_alt.pdf")], "proj_1", load=lambda shown: [_pdf("A")]) is None
    )


def test_nothing_fetched_asks_nothing(new_sheet, monkeypatch):
    monkeypatch.setattr(sheet_match.decisions, "decide_blocking", lambda *a, **k: pytest.fail("asked"))

    assert sheet_match.match_sheet(new_sheet, [_row("a.pdf")], "proj_1", load=lambda shown: [None]) is None
    assert (
        sheet_match.match_sheet(new_sheet, [_row("a.docx")], "proj_1", load=lambda shown: pytest.fail("loaded")) is None
    )


def test_a_sheet_that_names_its_drawing_number_is_settled_by_the_title_block_not_by_its_look(new_sheet, monkeypatch):
    monkeypatch.setattr(sheet_match, "match_sheet", lambda *a, **k: pytest.fail("looked"))

    assert revisions._looked("proj_1", new_sheet, {"document_number": "EP-03"}, [_row("a.pdf")]) is None
    assert revisions._looked("proj_1", None, None, [_row("a.pdf")]) is None


def test_a_failing_look_falls_back_to_the_judge(new_sheet, monkeypatch):
    def broken(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("storage down")

    monkeypatch.setattr(sheet_match, "match_sheet", broken)

    assert revisions._looked("proj_1", new_sheet, None, [_row("a.pdf")]) is None
