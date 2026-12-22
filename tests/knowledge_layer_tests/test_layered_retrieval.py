import pytest
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.search import _resolve_target_collections
from knowledge_layer.search import merge_results
from knowledge_layer.search import restrict_scope_to_turn

from agent.knowledge.base import TTLCleanupMixin
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import CollectionInfo
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult


def _chunk(score: float, name: str = "doc.pdf", rank: int | None = None, collection: str | None = None) -> Chunk:
    return Chunk(
        chunk_id=f"{collection or ''}-{name}-{score}",
        content=f"content {score}",
        score=score,
        file_name=name,
        display_citation=name,
        content_type=ContentType.TEXT,
        retrieval_rank=rank,
        metadata={"collection": collection} if collection else {},
    )


def _result(chunks, success=True, error=None, backend="llamaindex", query="q") -> RetrievalResult:
    return RetrievalResult(
        chunks=chunks,
        query=query,
        backend=backend,
        success=success,
        error_message=error,
    )


class TestResolveTargetCollections:
    def test_legacy_fixed_collection_ignores_session(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            use_fixed_collection=True,
            include_session_collection=True,
        )
        assert _resolve_target_collections(config, "s_abc") == ["base_corpus"]

    def test_base_plus_session(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            include_base_collection=True,
            include_session_collection=True,
        )
        assert _resolve_target_collections(config, "s_abc") == ["base_corpus", "s_abc"]

    def test_raw_conversation_id_is_normalized_to_session_collection(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            include_base_collection=True,
            include_session_collection=True,
        )
        assert _resolve_target_collections(config, "abc") == ["base_corpus", "s_abc"]

    def test_session_only_when_base_disabled(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            include_base_collection=False,
            include_session_collection=True,
        )
        assert _resolve_target_collections(config, "s_abc") == ["s_abc"]

    def test_project_collections_appended_in_order(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            include_base_collection=True,
            include_session_collection=True,
            project_collections=["proj_a", "proj_b"],
        )
        assert _resolve_target_collections(config, "s_abc") == [
            "base_corpus",
            "s_abc",
            "proj_a",
            "proj_b",
        ]

    def test_dedup_preserves_order(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            include_base_collection=True,
            include_session_collection=True,
            project_collections=["base_corpus", "s_abc", "proj_a", "proj_a"],
        )
        assert _resolve_target_collections(config, "s_abc") == ["base_corpus", "s_abc", "proj_a"]

    def test_no_session_available(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            include_base_collection=True,
            include_session_collection=True,
        )
        assert _resolve_target_collections(config, None) == ["base_corpus"]

    def test_empty_falls_back_to_base(self):
        config = KnowledgeRetrievalConfig(
            collection_name="base_corpus",
            include_base_collection=False,
            include_session_collection=False,
        )
        assert _resolve_target_collections(config, None) == ["base_corpus"]


class TestRestrictScopeToTurn:
    @pytest.mark.parametrize("shelf", ["session", "project", "office_shelf"])
    def test_an_open_file_keeps_every_shelf_in_the_search(self, shelf):
        from agent.common.focus_file import set_turn_intent
        from agent.common.source_kinds import Shelf
        from agent.knowledge.scoping import ScopedCollection

        set_turn_intent(file_name="Baubeschreibung.pdf", shelf=shelf)
        try:
            entries = [
                ScopedCollection("base_corpus", Shelf.BASE),
                ScopedCollection("archiv_org", Shelf.OFFICE_SHELF),
                ScopedCollection("proj_1", Shelf.PROJECT),
                ScopedCollection("s_1", Shelf.SESSION),
            ]
            kept = [entry.collection for entry in restrict_scope_to_turn(entries)]
            assert kept == ["base_corpus", "archiv_org", "proj_1", "s_1"]
        finally:
            set_turn_intent()

    def test_project_preset_drops_office_shelf(self):
        from agent.common.focus_file import set_turn_intent
        from agent.common.source_kinds import Shelf
        from agent.knowledge.scoping import ScopedCollection

        set_turn_intent(source_preset="project")
        try:
            entries = [
                ScopedCollection("base_corpus", Shelf.BASE),
                ScopedCollection("archiv_org", Shelf.OFFICE_SHELF),
                ScopedCollection("proj_1", Shelf.PROJECT),
                ScopedCollection("s_1", Shelf.SESSION),
            ]
            assert [entry.collection for entry in restrict_scope_to_turn(entries)] == [
                "base_corpus",
                "proj_1",
                "s_1",
            ]
        finally:
            set_turn_intent()


@pytest.fixture
def open_file():
    from agent.common.focus_file import set_turn_intent

    yield lambda name: set_turn_intent(file_name=name)
    set_turn_intent()


class TestMergeResults:
    def test_merge_orders_by_per_collection_rank_not_by_raw_score(self):
        r1 = _result([_chunk(0.5, "a.pdf", rank=0), _chunk(0.9, "b.pdf", rank=1)])
        r2 = _result([_chunk(0.7, "c.pdf", rank=0)])
        merged = merge_results([r1, r2], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is True
        assert [(c.file_name, c.score) for c in merged.chunks] == [("a.pdf", 0.5), ("c.pdf", 0.7), ("b.pdf", 0.9)]

    def test_the_open_file_leads_and_the_other_documents_still_fill_the_slate(self, open_file):
        open_file("upload.pdf")
        r1 = _result([_chunk(0.95, "upload.pdf"), _chunk(0.9, "archiv-plan.pdf")])
        merged = merge_results([r1], query="q", top_k=5, backend_name="llamaindex")
        assert [c.file_name for c in merged.chunks] == ["upload.pdf", "archiv-plan.pdf"]

    def test_a_better_match_elsewhere_reaches_the_slate_behind_the_open_file(self, open_file):
        open_file("Baubeschreibung.pdf")
        project = _result(
            [
                _chunk(0.91, "Brandschutzkonzept.pdf", rank=0, collection="proj_1"),
                _chunk(0.88, "Brandschutzkonzept.pdf", rank=1, collection="proj_1"),
                _chunk(0.42, "Baubeschreibung.pdf", rank=2, collection="proj_1"),
            ]
        )
        law = _result([_chunk(0.8, "oib-rl_2.pdf", rank=0, collection="base_corpus")])
        merged = merge_results([law, project], query="q", top_k=4, backend_name="llamaindex")
        assert [c.file_name for c in merged.chunks] == [
            "Baubeschreibung.pdf",
            "oib-rl_2.pdf",
            "Brandschutzkonzept.pdf",
            "Brandschutzkonzept.pdf",
        ]

    def test_the_open_file_takes_no_more_than_its_share_of_the_slate(self, open_file):
        open_file("Baubeschreibung.pdf")
        own = [_chunk(0.9 - i / 100, "Baubeschreibung.pdf", rank=i) for i in range(5)]
        other = [_chunk(0.5, "Brandschutzkonzept.pdf", rank=5)]
        merged = merge_results([_result([*own, *other])], query="q", top_k=3, backend_name="llamaindex")
        assert [c.file_name for c in merged.chunks] == [
            "Baubeschreibung.pdf",
            "Baubeschreibung.pdf",
            "Brandschutzkonzept.pdf",
        ]

    def test_truncates_to_top_k_of_the_fused_order(self):
        r1 = _result([_chunk(0.5, "a.pdf", rank=0), _chunk(0.9, "b.pdf", rank=1), _chunk(0.1, "c.pdf", rank=2)])
        r2 = _result([_chunk(0.7, "d.pdf", rank=0), _chunk(0.8, "e.pdf", rank=1)])
        merged = merge_results([r1, r2], query="q", top_k=2, backend_name="llamaindex")
        assert [(c.file_name, c.score) for c in merged.chunks] == [("a.pdf", 0.5), ("d.pdf", 0.7)]

    def test_unranked_layer_falls_back_to_its_position_in_the_result_list(self):
        r1 = _result([_chunk(0.5, "a.pdf"), _chunk(0.9, "b.pdf")])
        merged = merge_results([r1], query="q", top_k=5, backend_name="llamaindex", max_per_document=0)
        assert [(c.file_name, c.score) for c in merged.chunks] == [("a.pdf", 0.5), ("b.pdf", 0.9)]

    def test_merge_records_a_fusion_score_without_touching_the_displayed_similarity(self):
        r1 = _result([_chunk(0.5, "a.pdf", rank=0)])
        merged = merge_results([r1], query="q", top_k=5, backend_name="llamaindex")
        assert merged.chunks[0].score == 0.5
        assert merged.chunks[0].fusion_score is not None
        assert merged.chunks[0].fusion_score != merged.chunks[0].score

    def test_tolerates_failed_layer(self):
        ok = _result([_chunk(0.6)])
        failed = _result([], success=False, error="Collection not found")
        merged = merge_results([ok, failed], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is True
        assert [c.score for c in merged.chunks] == [0.6]

    def test_tolerates_exception_layer(self):
        ok = _result([_chunk(0.6)])
        merged = merge_results([ok, RuntimeError("boom")], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is True
        assert [c.score for c in merged.chunks] == [0.6]

    def test_a_collection_that_does_not_exist_yet_is_an_empty_success(self):
        absent = _result([], success=False, error="Collection not found")
        merged = merge_results([absent], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is True
        assert merged.chunks == []
        assert merged.error_message is None

    def test_nothing_answered_is_a_failed_search_that_names_why(self):
        absent = _result([], success=False, error="Collection not found")
        merged = merge_results([absent, RuntimeError("boom")], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is False
        assert merged.chunks == []
        assert "boom" in merged.error_message

    def test_backend_preserved_from_successful_result(self):
        r1 = _result([_chunk(0.6)], backend="fake")
        merged = merge_results([r1], query="q", top_k=5, backend_name="fallback")
        assert merged.backend == "fake"


class TestMergeEmbeddingMismatch:
    def _mismatch(self, collection: str = "base_corpus"):
        return _result(
            [],
            success=False,
            error=(
                f"Retrieval failed: Collection '{collection}' embedding mismatch: "
                "collection was written with 'model-a' (fingerprint aaaa), but this "
                "process is configured for 'model-b' at 'https://host' (fingerprint "
                "bbbb). Stored and query vectors are from different spaces."
            ),
        )

    def test_total_mismatch_is_an_error_not_a_miss(self):
        merged = merge_results([self._mismatch()], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is False
        assert merged.chunks == []
        assert "embedding mismatch" in (merged.error_message or "").lower()

    def test_mismatch_exception_layer_is_an_error(self):
        merged = merge_results(
            [RuntimeError("Collection 'base_corpus' embedding mismatch: stale vectors")],
            query="q",
            top_k=5,
            backend_name="llamaindex",
        )
        assert merged.success is False
        assert merged.chunks == []

    def test_partial_mismatch_is_degraded_not_silent(self):
        ok = _result([_chunk(0.6)])
        merged = merge_results([self._mismatch(), ok], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is True
        assert [c.score for c in merged.chunks] == [0.6]
        assert merged.error_message
        assert "mismatch" in merged.error_message.lower()

    def test_routine_not_found_stays_quiet_success(self):
        failed = _result([], success=False, error="Collection 's_abc' not found")
        merged = merge_results([failed], query="q", top_k=5, backend_name="llamaindex")
        assert merged.success is True
        assert merged.error_message is None
        assert merged.chunks == []

    def test_total_mismatch_formats_as_failure(self):
        from knowledge_layer.search import format_results

        merged = merge_results([self._mismatch()], query="q", top_k=5, backend_name="llamaindex")
        text = format_results(merged, "q")
        assert "failed" in text.lower()
        assert "embedding mismatch" in text.lower()

    def test_partial_mismatch_formats_with_warning_banner(self):
        from knowledge_layer.search import format_results

        ok = _result([_chunk(0.6)])
        merged = merge_results([self._mismatch(), ok], query="q", top_k=5, backend_name="llamaindex")
        text = format_results(merged, "q")
        assert "warning" in text.lower()
        assert "content 0.6" in text


class TestMergeDiversity:
    def test_cap_spreads_across_documents_by_displacing_deeper_ranks(self):
        r1 = _result(
            [
                _chunk(0.95, "a.pdf", rank=0),
                _chunk(0.90, "a.pdf", rank=1),
                _chunk(0.85, "a.pdf", rank=2),
                _chunk(0.80, "a.pdf", rank=3),
                _chunk(0.50, "b.pdf", rank=4),
            ]
        )
        merged = merge_results([r1], query="q", top_k=3, backend_name="llamaindex", max_per_document=2)
        assert [(c.file_name, c.score) for c in merged.chunks] == [("a.pdf", 0.95), ("a.pdf", 0.90), ("b.pdf", 0.50)]

    def test_fill_pass_exceeds_the_cap_when_distinct_documents_run_out(self):
        r1 = _result([_chunk(0.9, "a.pdf", rank=0), _chunk(0.8, "a.pdf", rank=1), _chunk(0.7, "a.pdf", rank=2)])
        r2 = _result([_chunk(0.6, "b.pdf", rank=0)])
        merged = merge_results([r1, r2], query="q", top_k=4, backend_name="llamaindex", max_per_document=2)
        assert [(c.file_name, c.score) for c in merged.chunks] == [
            ("a.pdf", 0.9),
            ("b.pdf", 0.6),
            ("a.pdf", 0.8),
            ("a.pdf", 0.7),
        ]

    def test_single_collection_with_cap_matches_plain_truncation(self):
        chunks = [_chunk(score, "a.pdf", rank=rank) for rank, score in enumerate((0.9, 0.8, 0.7, 0.6, 0.5))]
        merged = merge_results([_result(chunks)], query="q", top_k=4, backend_name="llamaindex", max_per_document=2)
        assert [c.score for c in merged.chunks] == [0.9, 0.8, 0.7, 0.6]

    def test_same_file_name_in_different_collections_counts_separately(self):
        base = _result([_chunk(0.9, "a.pdf", rank=0, collection="base_corpus"), _chunk(0.5, "b.pdf", rank=1)])
        project = _result([_chunk(0.8, "a.pdf", rank=0, collection="proj_123")])
        merged = merge_results([base, project], query="q", top_k=2, backend_name="llamaindex", max_per_document=1)
        assert [(c.file_name, c.score) for c in merged.chunks] == [("a.pdf", 0.9), ("a.pdf", 0.8)]

    def test_cap_one_keeps_one_chunk_per_document(self):
        r1 = _result([_chunk(0.9, "a.pdf", rank=0), _chunk(0.85, "a.pdf", rank=1), _chunk(0.5, "b.pdf", rank=2)])
        merged = merge_results([r1], query="q", top_k=2, backend_name="llamaindex", max_per_document=1)
        assert [(c.file_name, c.score) for c in merged.chunks] == [("a.pdf", 0.9), ("b.pdf", 0.5)]

    def test_cap_zero_disables_diversity(self):
        r1 = _result([_chunk(0.9, "a.pdf", rank=0), _chunk(0.8, "a.pdf", rank=1), _chunk(0.5, "b.pdf", rank=2)])
        merged = merge_results([r1], query="q", top_k=2, backend_name="llamaindex", max_per_document=0)
        assert [(c.file_name, c.score) for c in merged.chunks] == [("a.pdf", 0.9), ("a.pdf", 0.8)]


class _FakeReaper(TTLCleanupMixin):
    backend_name = "fake"

    def __init__(self, collections):
        self._collections = collections
        self.deleted = []
        self._ttl_hours = 24

    def list_collections(self):
        return self._collections

    def delete_collection(self, name):
        self.deleted.append(name)
        return True


def _expired_collection(name: str) -> CollectionInfo:
    from datetime import UTC
    from datetime import datetime
    from datetime import timedelta

    return CollectionInfo(
        name=name,
        backend="fake",
        updated_at=datetime.now(UTC) - timedelta(days=30),
    )


class TestTTLSessionExclusion:
    def test_only_session_collections_reaped(self):
        reaper = _FakeReaper(
            [
                _expired_collection("s_session1"),
                _expired_collection("base_corpus"),
                _expired_collection("project_corpus"),
            ]
        )
        reaper._cleanup_expired_collections()
        assert reaper.deleted == ["s_session1"]

    def test_non_session_never_deleted_even_when_expired(self):
        reaper = _FakeReaper([_expired_collection("base_corpus")])
        reaper._cleanup_expired_collections()
        assert reaper.deleted == []


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-v"]))


class TestRelevanceFloor:
    def test_the_floor_is_disabled_by_default(self) -> None:
        from agent.common.retrieval_settings import get_retrieval_setting

        assert get_retrieval_setting("knowledge.relevance_floor_pct", 0) == 0

    def test_the_catalog_allows_a_floor_but_never_a_total_blackout(self) -> None:
        from agent.common.retrieval_settings import _BOUNDS

        low, high = _BOUNDS["knowledge.relevance_floor_pct"]
        assert low == 0, "0 must remain expressible — it is the disabled state"
        assert high <= 90, "a floor near 1.0 would reject everything the corpus contains"
