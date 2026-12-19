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

    assert errors and "no row under Open" in errors[0]


def test_a_listed_question_passes(checker, tmp_path, monkeypatch):
    doc = write_doc(tmp_path, monkeypatch, "## Open for the product owner\n\n1. Which one?\n")

    errors = checker.check([doc], log_text="## Open\n\n| [spec](../../design/spec.md#open-for-the-product-owner) |\n")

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


def test_a_heading_indented_up_to_three_spaces_is_a_question(checker, tmp_path, monkeypatch):
    doc = write_doc(tmp_path, monkeypatch, "   ## Open for the product owner\n\n1. Which one?\n")

    assert checker.check([doc], log_text="")


def test_a_heading_indented_four_spaces_is_code(checker, tmp_path, monkeypatch):
    doc = write_doc(tmp_path, monkeypatch, "Example:\n\n    ## Open for the product owner\n")

    assert checker.check([doc], log_text="") == []


@pytest.mark.parametrize("fence", ["```", "~~~", "```markdown"])
def test_a_heading_inside_a_fenced_example_is_not_a_question(checker, tmp_path, monkeypatch, fence):
    doc = write_doc(
        tmp_path, monkeypatch, f"# Guide\n\n{fence}\n## Open for the product owner\n\n1. Which one?\n{fence[:3]}\n"
    )

    assert checker.check([doc], log_text="") == []


def test_a_resolution_note_after_a_heading_that_goes_on_past_owner_counts(checker, tmp_path, monkeypatch):
    doc = write_doc(tmp_path, monkeypatch, "## Open owner decisions\n\n> **RESOLVED 2026-12-01.** All decided.\n")

    assert checker.check([doc], log_text="") == []


def test_a_second_open_section_in_a_listed_file_needs_its_own_row(checker, tmp_path, monkeypatch):
    doc = write_doc(
        tmp_path,
        monkeypatch,
        "## Open for the product owner\n\n1. Which one?\n\n## Open decisions for the owner\n\n1. And this?\n",
    )
    log = "## Open\n\n| [spec](../../design/spec.md#open-for-the-product-owner) |\n"

    errors = checker.check([doc], log_text=log)

    assert len(errors) == 1 and "Open decisions for the owner" in errors[0]


def test_a_row_under_decided_does_not_list_an_open_question(checker, tmp_path, monkeypatch):
    doc = write_doc(tmp_path, monkeypatch, "## Open for the product owner\n\n1. Which one?\n")
    log = "## Open\n\n## Decided\n\n| [spec](../../design/spec.md#open-for-the-product-owner) |\n"

    assert checker.check([doc], log_text=log)


@pytest.mark.parametrize(
    "heading",
    [
        "## Open for the product owner: _permissions_",
        "## Open for the product owner: *permissions*",
        "## Open for the product owner: `permissions`",
        "## Open for the product owner: [permissions](../permissions.md)",
    ],
)
def test_a_formatted_heading_is_linked_by_its_rendered_anchor(checker, tmp_path, monkeypatch, heading):
    doc = write_doc(tmp_path, monkeypatch, f"{heading}\n\n1. Which one?\n")
    log = "## Open\n\n| [spec](../../design/spec.md#open-for-the-product-owner-permissions) |\n"

    assert checker.check([doc], log_text=log) == []


def test_repeated_headings_are_linked_by_githubs_numbered_anchors(checker, tmp_path, monkeypatch):
    doc = write_doc(
        tmp_path,
        monkeypatch,
        "## Open for the product owner\n\n1. Which one?\n\n## Open for the product owner\n\n1. And this?\n",
    )
    first = "| [spec](../../design/spec.md#open-for-the-product-owner) |\n"
    second = "| [spec](../../design/spec.md#open-for-the-product-owner-1) |\n"

    assert checker.check([doc], log_text=f"## Open\n\n{first}{second}") == []
    errors = checker.check([doc], log_text=f"## Open\n\n{first}")
    assert len(errors) == 1 and "#open-for-the-product-owner-1" in errors[0]
