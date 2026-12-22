from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from knowledge_layer.vector_store import DENSE
from knowledge_layer.vector_store import LEXICAL
from knowledge_layer.vector_store import QdrantStore
from knowledge_layer.vector_store import bm25
from knowledge_layer.vector_store import store as store_module
from qdrant_client import models


class Asked:
    def __init__(self) -> None:
        self.queries: list[dict[str, Any]] = []

    def query_points(self, alias: str, **asked: Any) -> Any:
        self.queries.append({"alias": alias, **asked})
        return SimpleNamespace(points=[])


VECTOR = [0.1, 0.2]
RRF = models.RrfQuery(rrf=models.Rrf(k=60))


def _dense() -> models.Prefetch:
    return models.Prefetch(query=VECTOR, using=DENSE, limit=10)


def _refused(query: Any, *channels: models.Prefetch, match: str) -> None:
    asked = Asked()
    with pytest.raises(ValueError, match=match):
        QdrantStore(asked).query("office", query, prefetch=channels, limit=10)
    assert asked.queries == []


@pytest.mark.parametrize("fusion", [RRF, models.FusionQuery(fusion=models.Fusion.DBSF)])
def test_a_fusion_inside_a_prefetch_is_refused_at_any_depth(fusion):
    formula = models.FormulaQuery(formula=models.MultExpression(mult=["$score", 1.0]))
    fused = models.Prefetch(prefetch=[_dense()], query=fusion, limit=10)
    _refused(formula, fused, match="per shard")
    _refused(RRF, models.Prefetch(prefetch=fused, query=formula, limit=10), match="per shard")


def test_an_rrf_without_its_k_is_refused():
    _refused(models.RrfQuery(rrf=models.Rrf()), _dense(), match="defaults to 2")


def test_a_channel_weighted_below_one_is_refused():
    _refused(models.RrfQuery(rrf=models.Rrf(k=60, weights=[1.0, 0.1])), _dense(), _dense(), match="scales the rank")


def test_a_lexical_query_analysed_otherwise_than_the_documents_is_refused():
    plain = models.Document(text="fluchtweg", model="qdrant/bm25")
    _refused(plain, match="bm25_query")
    _refused(RRF, models.Prefetch(query=plain, using=LEXICAL, limit=10), match="bm25_query")


def test_the_shapes_the_search_sends_reach_the_server():
    asked = Asked()
    lexical = models.Prefetch(query=bm25("fluchtweg", {"b": 0.5}), using=LEXICAL, limit=10)
    weighted = models.RrfQuery(rrf=models.Rrf(k=60, weights=[2.0, 1.0]))
    assert QdrantStore(asked).query("office", weighted, prefetch=[_dense(), lexical], limit=5) == []
    [sent] = asked.queries
    assert (sent["alias"], sent["query"], sent["limit"], sent["with_payload"]) == ("office", weighted, 5, True)


def test_a_lexical_query_never_carries_a_stopword_the_folding_lets_through():
    sent = store_module.bm25_query("Regeln über die Breite, für GK 4: Fürstengasse")
    assert sent.text.split() == ["Regeln", "die", "Breite,", "GK", "4:", "Fürstengasse"]
    assert store_module.bm25_query("fluchtweg  breite").text == "fluchtweg  breite"
