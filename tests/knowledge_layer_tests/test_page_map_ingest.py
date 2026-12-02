from __future__ import annotations

import time
from typing import Any

import pytest
from knowledge_layer.ingest import LlamaIndexIngestor
from knowledge_layer.ingest import page_map
from knowledge_layer_testing.pdf_fixtures import build_placed_pdf
from knowledge_layer_testing.vector_store import FakeEmbedder
from knowledge_layer_testing.vector_store import capture_indexed_documents

from agent.common import decisions
from agent.common.decisions import Decision

WIDTH, HEIGHT = 842.0, 595.0
BOX = {"left": 620 / WIDTH, "top": (HEIGHT - 160) / HEIGHT, "right": 830 / WIDTH, "bottom": (HEIGHT - 20) / HEIGHT}
DOCUMENT_ID = "6f1d2c3b-0000-4000-8000-000000000001"


def _sheet() -> bytes:
    texts = [
        ("Wohnhaus Lindengasse", 60, 540),
        ("Plan-Nr.:", 630, 140),
        ("EP-03", 720, 140),
        ("Index C", 630, 115),
        ("M 1:100", 630, 90),
        ("Grundriss EG", 630, 65),
    ]
    return build_placed_pdf([[(text, x, y, 9.0) for text, x, y in texts]], width=WIDTH, height=HEIGHT)


def _floor_plan() -> Decision:
    return Decision(
        answers={
            "kind": {"type": "choice", "choice": "drawing", "probabilities": {"drawing": 0.97}},
            "view": {"type": "choice", "choice": "floor_plan", "probabilities": {"floor_plan": 0.93}},
            "title_block": {"type": "box", "box": BOX, "confidence": 0.9},
        },
        model="typesafe/jev-1.14",
    )


@pytest.fixture
def summary_db(tmp_path):
    from agent.knowledge import configure_summary_db
    from agent.knowledge import factory

    factory._document_metadata_store = None
    configure_summary_db(f"sqlite:///{tmp_path / 'summaries.db'}")
    yield
    factory._document_metadata_store = None


@pytest.fixture
def ingestor(monkeypatch, summary_db, qdrant_store):
    ing = LlamaIndexIngestor({"generate_summary": False})
    ing._embed_model = FakeEmbedder()
    ing._initialized = True
    capture_indexed_documents(monkeypatch)
    return ing


@pytest.fixture
def stored(monkeypatch) -> list[tuple[Any, ...]]:
    calls: list[tuple[Any, ...]] = []
    monkeypatch.setattr(page_map, "store_page_map", lambda *args: calls.append(args) or True)
    return calls


def _ingest(ing: LlamaIndexIngestor, path: str, config: dict[str, Any]) -> Any:
    job_id = ing.submit_job([path], "proj_plans", config={"original_filenames": ["scan_0314.pdf"], **config})
    deadline = time.time() + 30
    while time.time() < deadline:
        status = ing.get_job_status(job_id)
        if status.is_terminal:
            return status
        time.sleep(0.05)
    raise AssertionError("ingestion job did not terminate in time")


CONFIG = {"document_id": DOCUMENT_ID, "organization_id": "org_1"}


def test_an_upload_is_mapped_stored_and_its_title_block_becomes_the_revision_facts(
    tmp_path, monkeypatch, ingestor, stored
):
    monkeypatch.setenv("DECISIONS_ENABLED", "true")
    monkeypatch.setattr(decisions, "decide_many_blocking", lambda states, *a, **k: [_floor_plan() for _ in states])
    path = tmp_path / "scan_0314.pdf"
    path.write_bytes(_sheet())

    status = _ingest(ingestor, str(path), CONFIG)

    assert status.is_success
    organization_id, document_id, collection, mapped = stored[0]
    assert (organization_id, document_id, collection) == ("org_1", DOCUMENT_ID, "proj_plans")
    entry = mapped.entries[0]
    assert (entry.kind, entry.view, entry.storey) == ("drawing", "floor_plan", "ground")
    assert (entry.drawing_number, entry.revision_index, entry.scale) == ("EP-03", "C", "1:100")

    from agent.knowledge import factory

    row = factory._get_document_metadata_store().get_all("proj_plans")[0]
    assert row.revision_facts == {"document_number": "EP-03", "revision": "C", "scale": "1:100", "page": 1}


def test_without_decisions_the_ingest_runs_as_before_and_stores_nothing(tmp_path, monkeypatch, ingestor, stored):
    monkeypatch.setenv("DECISIONS_ENABLED", "false")
    path = tmp_path / "scan_0314.pdf"
    path.write_bytes(_sheet())

    status = _ingest(ingestor, str(path), CONFIG)

    assert status.is_success and stored == []
    from agent.knowledge import factory

    assert factory._get_document_metadata_store().get_all("proj_plans")[0].revision_facts is None


def test_a_failed_decision_never_fails_the_ingest(tmp_path, monkeypatch, ingestor, stored):
    monkeypatch.setenv("DECISIONS_ENABLED", "true")

    def broken(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("endpoint down")

    monkeypatch.setattr(decisions, "decide_many_blocking", broken)
    path = tmp_path / "scan_0314.pdf"
    path.write_bytes(_sheet())

    status = _ingest(ingestor, str(path), CONFIG)

    assert status.is_success and stored == []
