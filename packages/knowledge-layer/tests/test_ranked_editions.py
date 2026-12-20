from __future__ import annotations

from types import SimpleNamespace

from knowledge_layer.search import fusion
from knowledge_layer.search import superseded as revisions
from knowledge_layer.search.hybrid import fuse_with_ranks


def _chunk(chunk_id: str, document_id: str, file_name: str, point: str, page: int = 4) -> SimpleNamespace:
    return SimpleNamespace(
        chunk_id=chunk_id,
        file_name=file_name,
        page_number=page,
        point=point,
        metadata={"document_id": document_id, "collection": "base_corpus"},
    )


def test_fusion_merges_the_same_chunk_from_two_channels_but_not_two_chunks_of_one_page() -> None:
    a = _chunk("c1", "d2023", "rl2-2023.pdf", "2.1")
    b = _chunk("c2", "d2023", "rl2-2023.pdf", "2.2")

    fused = fuse_with_ranks([[a, b], [a]])

    assert [chunk.chunk_id for chunk, _rank, _score in fused] == ["c1", "c2"]


def test_the_spread_counts_each_edition_as_its_own_document() -> None:
    ordered = [
        _chunk(f"{edition}{point}", edition, f"rl2-{edition}.pdf", point)
        for point in ("0", "2", "2.1", "2.2")
        for edition in ("2023", "2019")
    ]

    kept = fusion.apply_diversity_cap(ordered, top_k=8, max_per_document=2)

    assert {chunk.metadata["document_id"] for chunk in kept} == {"2023", "2019"}
    assert len(kept) == 8


def test_a_base_edition_nobody_replaced_is_never_hidden() -> None:
    chunk = _chunk("c1", "d2019", "rl2-2019.pdf", "2.2")

    assert not revisions.Replaced().hides(chunk)
    assert revisions.without_replaced([chunk], revisions.Replaced()) == [chunk]
    assert revisions.hidden_revisions_notice({}) == ""
