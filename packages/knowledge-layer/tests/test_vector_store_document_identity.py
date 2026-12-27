from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import write

pytestmark = pytest.mark.filterwarnings("ignore:Payload indexes have no effect:UserWarning")

SCOPE = "proj_same_names"
PLAN = "Plan.pdf"


def _similar_point(chunk_id: str, document_id: str | None) -> SimpleNamespace:
    payload = {"scope": SCOPE, "file_name": PLAN, "chunk_id": chunk_id, "text": chunk_id}
    return SimpleNamespace(
        id=chunk_id, score=0.9, payload={**payload, **({"document_id": document_id} if document_id else {})}
    )


class TestSimilarPassagesOfNamesakes:
    def test_two_namesakes_are_two_similar_documents(self):
        from knowledge_layer.vector_store import similar

        found = similar.group_by_document(
            [_similar_point("a1", "doc-a"), _similar_point("b1", "doc-b"), _similar_point("l1", None)], 5, 3
        )

        assert [(document.file_name, document.document_id) for document in found] == [
            (PLAN, "doc-a"),
            (PLAN, "doc-b"),
            (PLAN, None),
        ]

    def test_the_source_document_is_left_out_by_its_id_with_its_points_from_before_ids(self, local_qdrant_store):
        from knowledge_layer.vector_store import similar

        write(SCOPE, [record("Erdgeschoss", PLAN, chunk_id="a1")], {"document_id": "doc-a"})
        write(SCOPE, [record("Alte Fassung", PLAN, chunk_id="legacy-1")])
        write(SCOPE, [record("Anderes", "Anderes.pdf", chunk_id="x1")], {"document_id": "doc-x"})

        excluded = similar._excluded(similar.PassageSource(SCOPE, PLAN, document_id="doc-a"))

        assert {str(point.payload["chunk_id"]) for point in local_qdrant_store.scroll(SCOPE, None, excluded)} == {"x1"}
