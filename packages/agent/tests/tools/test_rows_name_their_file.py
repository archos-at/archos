from __future__ import annotations

from types import SimpleNamespace

import pytest

from agent.common.action_rows import ActionRow
from agent.tools import measuring_rows
from agent.tools import named_document

DOCUMENT_ID = "11111111-0000-4000-8000-000000000001"

BY_DOCUMENT = [measuring_rows.look_row, measuring_rows.dxf_row, measuring_rows.drawing_row]


@pytest.fixture
def one_document(monkeypatch: pytest.MonkeyPatch) -> None:
    rows = {DOCUMENT_ID: SimpleNamespace(file_name="Lageplan.dxf", collection=None)}
    monkeypatch.setattr(named_document, "row_with_id", rows.get)
    monkeypatch.setattr(named_document, "get_focused_document_id", lambda: None)
    monkeypatch.setattr(named_document, "get_focused_file_name", lambda: "Offen.pdf")


def _announced(emitted) -> str | None:
    return next(step for step in emitted.steps if step.kind == "action").target


@pytest.mark.parametrize("row", BY_DOCUMENT)
@pytest.mark.parametrize(
    ("asked", "named"),
    [("Schnitt.pdf", "Schnitt.pdf"), (DOCUMENT_ID, "Lageplan.dxf"), ("", "Offen.pdf"), ("/drafts/Liste.xlsx",) * 2],
)
def test_a_row_names_its_file_while_the_call_still_runs(row, asked, named, one_document, emitted) -> None:
    row({"operation": "area", "document": asked}).finish()

    assert _announced(emitted) == named


def test_a_row_does_not_name_a_file_the_person_may_not_know_of(one_document, monkeypatch, emitted) -> None:
    monkeypatch.setattr("agent.knowledge.restricted_use.may_name", lambda collection: False)

    measuring_rows.look_row({"document": DOCUMENT_ID}).finish()

    assert _announced(emitted) is None


def test_a_model_row_names_the_model_asked_for(emitted) -> None:
    measuring_rows.ifc_row({"operation": "measure", "model_name": "Haus_A.ifc"}).finish()

    assert _announced(emitted) == "Haus_A.ifc"


@pytest.mark.parametrize("verb", ["read", "look", "measure", "model"])
def test_no_row_shows_a_bare_id(verb, emitted) -> None:
    ActionRow(verb, target=DOCUMENT_ID).finish()

    assert _announced(emitted) is None
