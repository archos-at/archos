from __future__ import annotations

from types import SimpleNamespace

from knowledge_layer.search import _file_name_matches
from knowledge_layer.search import apply_agent_filters
from knowledge_layer.search import empty_search_message


def _chunk(
    file_name: str = "doc.pdf",
    doc_class: str | None = None,
    chunk_id: str | None = None,
) -> SimpleNamespace:
    metadata = {"collection": "base_corpus"}
    if doc_class:
        metadata["doc_class"] = doc_class
    return SimpleNamespace(
        chunk_id=chunk_id or f"{file_name}-{doc_class or 'none'}",
        file_name=file_name,
        content="text",
        score=0.9,
        content_type=SimpleNamespace(value="text"),
        metadata=metadata,
    )


def test_doc_class_filter_uses_store_value_when_available(monkeypatch) -> None:
    chunk = _chunk(file_name="oib-3.pdf", doc_class="other")
    monkeypatch.setattr(
        "agent.knowledge.factory.get_document_doc_classes",
        lambda *args, **kwargs: {"oib-3.pdf": "oib_guideline"},
    )
    kept = apply_agent_filters([chunk], doc_class="oib_guideline", title_contains=None)
    assert len(kept) == 1


def test_doc_class_filter_drops_non_matching() -> None:
    chunks = [_chunk(file_name="a.pdf", doc_class="oib_guideline"), _chunk(file_name="b.pdf", doc_class="law")]
    kept = apply_agent_filters(chunks, doc_class="oib_guideline", title_contains=None)
    assert [c.file_name for c in kept] == ["a.pdf"]


def test_title_contains_matches_file_name_case_insensitive() -> None:
    chunks = [_chunk(file_name="OIB-3-Brandschutz.pdf"), _chunk(file_name="Wiener Bauordnung.pdf")]
    kept = apply_agent_filters(chunks, doc_class=None, title_contains="oib-3")
    assert [c.file_name for c in kept] == ["OIB-3-Brandschutz.pdf"]


def test_title_contains_matches_display_title(monkeypatch) -> None:
    chunks = [_chunk(file_name="norms_2023.pdf"), _chunk(file_name="other.pdf")]
    monkeypatch.setattr(
        "agent.knowledge.factory.get_document_display_titles",
        lambda *args, **kwargs: {"norms_2023.pdf": "OIB Richtlinie 3"},
    )
    kept = apply_agent_filters(chunks, doc_class=None, title_contains="richtlinie")
    assert [c.file_name for c in kept] == ["norms_2023.pdf"]


def test_doc_class_and_title_combined() -> None:
    chunks = [
        _chunk(file_name="a.pdf", doc_class="oib_guideline"),
        _chunk(file_name="b.pdf", doc_class="law"),
        _chunk(file_name="c.pdf", doc_class="oib_guideline"),
    ]
    kept = apply_agent_filters(chunks, doc_class="oib_guideline", title_contains="c")
    assert [c.file_name for c in kept] == ["c.pdf"]


def test_file_name_matches_exact_and_contained() -> None:
    assert _file_name_matches("Brandschutzplan_EG.pdf", "Brandschutzplan_EG.pdf")
    assert _file_name_matches("Brandschutzplan_EG.pdf", "brandschutzplan_eg.pdf")
    assert _file_name_matches("Brandschutzplan_EG.pdf", "Brandschutzplan")
    assert not _file_name_matches("Schnitt.pdf", "Brandschutzplan")
    assert not _file_name_matches(None, "x.pdf")


def test_file_name_filter_keeps_only_the_named_file() -> None:
    chunks = [_chunk(file_name="Brandschutzplan_EG.pdf"), _chunk(file_name="Schnitt.pdf")]
    kept = apply_agent_filters(chunks, doc_class=None, title_contains=None, file_name="Brandschutzplan")
    assert [c.file_name for c in kept] == ["Brandschutzplan_EG.pdf"]


def test_empty_search_message_steers_and_forbids_invented_citations() -> None:
    text = empty_search_message("Fluchtwege", file_name="fehlend.pdf")
    assert "fehlend.pdf" in text
    assert "inventory" in text
    assert "do not invent" in text.lower()
    assert "surface_documents" not in text and "open a document by the id" in text
