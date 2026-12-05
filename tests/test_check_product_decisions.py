from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def checker():
    spec = importlib.util.spec_from_file_location(
        "check_product_decisions", ROOT / "scripts" / "check_product_decisions.py"
    )
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def write_doc(tmp_path, monkeypatch, text: str) -> Path:
    monkeypatch.chdir(tmp_path)
    doc = Path("docs/design/spec.md")
    doc.parent.mkdir(parents=True, exist_ok=True)
    doc.write_text(text, encoding="utf-8")
    return doc


@pytest.mark.parametrize(
    "heading",
    [
        "## Open for the product owner",
        "### C10. Open questions for the owner",
        "## 6. Open decisions for the product owner",
        "## Open owner decisions",
    ],
)
def test_an_unlisted_question_for_the_owner_fails(checker, tmp_path, monkeypatch, heading):
    doc = write_doc(tmp_path, monkeypatch, f"# Spec\n\n{heading}\n\n1. Which one?\n")

    errors = checker.check([doc], log_text="")

    assert errors and "does not list it" in errors[0]


def test_a_listed_question_passes(checker, tmp_path, monkeypatch):
    doc = write_doc(tmp_path, monkeypatch, "## Open for the product owner\n\n1. Which one?\n")

    errors = checker.check([doc], log_text="| [spec](../../design/spec.md#open-for-the-product-owner) |")

    assert errors == []


def test_a_resolved_section_needs_no_row(checker, tmp_path, monkeypatch):
    doc = write_doc(
        tmp_path, monkeypatch, "## Open questions for the owner\n\n> **RESOLVED 2026-07-29.** All decided.\n"
    )

    assert checker.check([doc], log_text="") == []


@pytest.mark.parametrize(
    "heading", ["## Open Questions / Follow-ups", "## Prod: one promotion (owner decision 2026-11-14)"]
)
def test_follow_ups_and_decisions_already_made_are_not_open_questions(checker, tmp_path, monkeypatch, heading):
    doc = write_doc(tmp_path, monkeypatch, f"{heading}\n\n- later\n")

    assert checker.check([doc], log_text="") == []
