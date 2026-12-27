from __future__ import annotations

from types import SimpleNamespace

from knowledge_layer.search.binding_edition import RELEVANCE_FIELD
from knowledge_layer.search.binding_edition import with_relevance
from knowledge_layer.search.cross_encoder import _parse_rankings


def test_the_best_score_of_each_candidate_is_kept_best_first():
    payload = {
        "results": [
            {"index": 0, "relevance_score": 0.2},
            {"index": 2, "relevance_score": 0.9},
            {"index": 0, "relevance_score": 0.1},
            {"index": 7, "relevance_score": 1.0},
        ]
    }
    assert list(_parse_rankings(payload, 3).items()) == [(2, 0.9), (0, 0.2)]


def test_a_reply_without_a_usable_entry_is_no_ranking():
    assert _parse_rankings({"results": [{"index": "0"}]}, 3) is None


def test_a_score_joins_what_the_passage_already_says():
    chunk = with_relevance(SimpleNamespace(metadata={"clause_id": "1.1"}), 0.5)
    assert chunk.metadata == {"clause_id": "1.1", RELEVANCE_FIELD: 0.5}
