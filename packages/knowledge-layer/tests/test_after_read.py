from __future__ import annotations

import asyncio
from datetime import UTC
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from knowledge_layer import after_read
from knowledge_layer.after_read import AfterRead

from agent.common import cost_tracking
from agent.common import decisions
from agent.knowledge import learned_revisions
from agent.knowledge.document_metadata_store import DocumentMetadataStore
from agent.knowledge.document_revisions import RevisionVerdict
from agent.knowledge.factory import configure_summary_db
from agent.knowledge.factory import get_available_documents

SCOPE = "proj_one"
NEW, OLD = "doc-new", "doc-old"
FILE = "file-new"


@pytest.fixture
def rows(tmp_path: Path):
    db_url = f"sqlite:///{tmp_path / 'after-read.db'}"
    DocumentMetadataStore._tables_initialized.discard(db_url)
    learned_revisions._initialized.discard(db_url)
    configure_summary_db(db_url)
    store = DocumentMetadataStore(db_url)
    store.register(SCOPE, "Grundriss EG Index B.pdf", "Grundriss des Erdgeschosses, Index B.", document_id=NEW)
    store.register(SCOPE, "Grundriss EG Index A.pdf", "Grundriss des Erdgeschosses, Index A.", document_id=OLD)
    yield store
    with DocumentMetadataStore._cache_lock:
        for cache in (DocumentMetadataStore._sync_engine_cache, DocumentMetadataStore._async_engine_cache):
            engine = cache.pop(db_url, (None, None))[0]
            if engine is not None:
                disposed = engine.dispose()
                if asyncio.iscoroutine(disposed):
                    asyncio.run(disposed)


def step(kind: str, **fields: Any) -> AfterRead:
    return AfterRead(kind=kind, collection=SCOPE, document_id=NEW, file=FILE, **fields)


def row(document_id: str) -> Any:
    return next(document for document in get_available_documents(SCOPE) if document.document_id == document_id)


def applied(previous_summary: str | None, file: str = FILE) -> None:
    learned_revisions.record(
        NEW, SCOPE, "Grundriss EG Index B.pdf", 2, datetime.now(UTC), "searchable", file, previous_summary
    )


def test_the_judge_writes_the_suggestion_naming_the_older_document_by_id(rows, monkeypatch):
    judged: list[tuple[str, list[str]]] = []

    def judge(new, candidates, llm):
        judged.append((new.file_name, [candidate.file_name for candidate in candidates]))
        return RevisionVerdict(of="Grundriss EG Index A.pdf", confidence=0.9, reason="Index A to B", basis="content")

    monkeypatch.setattr(after_read, "judge_revision", judge)

    result = after_read.run(step("judge"), llm=object())

    assert judged == [("Grundriss EG Index B.pdf", ["Grundriss EG Index A.pdf"])]
    assert result["suggestion"]["of_id"] == OLD
    assert row(NEW).revision_suggestion["of"] == "Grundriss EG Index A.pdf"


def test_the_change_step_compares_with_the_summary_kept_from_the_file_before(rows, monkeypatch):
    applied("Grundriss des Erdgeschosses, erster Stand.")
    compared: list[tuple[str, str]] = []

    def summarize(older, newer, llm):
        compared.append((older.summary, newer.summary))
        return "- Index B ergänzt die Fluchtwege."

    monkeypatch.setattr(after_read, "summarize_change", summarize)

    result = after_read.run(step("change"), llm=object())

    assert compared == [("Grundriss des Erdgeschosses, erster Stand.", "Grundriss des Erdgeschosses, Index B.")]
    assert result == {"change": "- Index B ergänzt die Fluchtwege."}
    assert row(NEW).change_summary == "- Index B ergänzt die Fluchtwege."


def test_a_change_step_for_a_file_no_longer_the_last_one_read_names_what_it_misses(rows, monkeypatch):
    applied("Vorher.", file="file-newer")
    monkeypatch.setattr(after_read, "summarize_change", lambda *a: pytest.fail("a newer read has its own step"))

    result = after_read.run(step("change"), llm=object())

    assert "newer read" in result["missing"]
    assert row(NEW).change_summary is None


def test_a_change_step_without_a_summary_before_names_it_and_clears_the_old_change(rows, monkeypatch):
    applied(None)
    monkeypatch.setattr(after_read, "summarize_change", lambda *a: pytest.fail("nothing to compare with"))

    assert after_read.run(step("change"), llm=object()) == {"missing": "a summary of the file before"}


def test_a_step_for_a_document_without_a_row_names_the_row(rows):
    gone = AfterRead(kind="judge", collection=SCOPE, document_id="doc-unknown", file=FILE)

    assert after_read.run(gone, llm=object()) == {"missing": "the document's row"}


class _Decision:
    def choice(self, field: str) -> tuple[str, dict[str, float]]:
        assert field == "earlier"
        return "s1", {"s1": 0.93, "none": 0.07}


def test_a_drawing_whose_title_block_names_nothing_is_matched_by_its_sheet(rows, monkeypatch):
    shown: list[list[Any]] = []

    def thumbnails(items):
        shown.append(list(items))
        return [b"png"] * len(items)

    monkeypatch.setattr(decisions, "decide_blocking", lambda *a, **k: _Decision())
    monkeypatch.setattr(after_read, "judge_revision", lambda *a: pytest.fail("the sheet decided"))

    result = after_read.run(step("judge", drawing=True, organization_id="org_1"), llm=object(), thumbnails=thumbnails)

    assert shown[0][0] == FILE and [candidate.document_id for candidate in shown[0][1:]] == [OLD]
    assert (result["suggestion"]["of_id"], result["suggestion"]["basis"]) == (OLD, "sheet")


def test_a_drawing_pushed_without_its_organization_is_judged_by_its_text(rows, monkeypatch, caplog):
    monkeypatch.setattr(after_read, "match_sheet", lambda *a: pytest.fail("no organization, no sheets"))
    verdict = RevisionVerdict(of="Grundriss EG Index A.pdf", confidence=0.9, reason="Index", basis="content")
    monkeypatch.setattr(after_read, "judge_revision", lambda *a: verdict)

    with caplog.at_level("INFO"):
        result = after_read.run(step("judge", drawing=True), llm=object())

    assert result["suggestion"]["basis"] == "content"
    assert "the organization of the push" in caplog.text


def test_a_step_that_fails_reaches_hatchet_without_its_cause(rows, monkeypatch):
    def broken(*_args, **_kwargs):
        raise RuntimeError("Grundriss EG Index B.pdf could not be read")

    monkeypatch.setattr(after_read, "run", broken)

    with pytest.raises(Exception) as raised:
        after_read.after_read_step(step("judge"))

    assert raised.value.__cause__ is None and "Grundriss" not in str(raised.value)


def test_what_a_step_asks_a_model_is_booked_as_ingest_of_its_office(monkeypatch):
    posted: list[dict[str, Any]] = []
    monkeypatch.setattr(cost_tracking, "_post_usage_events", posted.append)
    monkeypatch.setattr(
        after_read,
        "run",
        lambda _step: {"booked": cost_tracking.record_usage_event(model="m", role="summary", prompt_tokens=7)},
    )

    assert after_read.after_read_step(step("judge", organization_id="org_1"))["booked"] is True

    [batch] = posted
    assert (batch["organizationId"], batch["activity"]) == ("org_1", "ingest")
