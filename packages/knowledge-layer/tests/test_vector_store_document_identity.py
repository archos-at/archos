from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.vector_store import QdrantStore
from knowledge_layer.vector_store import facts_by_file
from knowledge_layer.vector_store import name_scope
from knowledge_layer.vector_store import write_chunks
from knowledge_layer_testing.vector_store import IDENTITY
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import write

pytestmark = pytest.mark.filterwarnings("ignore:Payload indexes have no effect:UserWarning")

SCOPE = "proj_same_names"
PLAN = "Plan.pdf"


def _seed(local_qdrant_store) -> None:
    write(
        SCOPE,
        [record("Erdgeschoss", PLAN, chunk_id="a1"), record("EG Detail", PLAN, chunk_id="a2")],
        {"document_id": "doc-a"},
    )
    write(SCOPE, [record("Obergeschoss", PLAN, chunk_id="b1")], {"document_id": "doc-b"})
    write(SCOPE, [record("Alte Fassung", PLAN, chunk_id="legacy-1")])


def _payloads(store: QdrantStore) -> dict[str, dict]:
    return {str(point.payload["chunk_id"]): dict(point.payload) for point in store.scroll(SCOPE)}


def _document(file_name: str, document_id: str | None, folder_path: str | None) -> SimpleNamespace:
    return SimpleNamespace(
        file_name=file_name,
        document_id=document_id,
        tags=[],
        topics=[],
        superseded_by=None,
        doc_class=None,
        folder_path=folder_path,
    )


@pytest.fixture
def two_plans(monkeypatch):
    from agent import knowledge

    documents = [_document(PLAN, "doc-a", "Einreichung"), _document(PLAN, "doc-b", "Ausführung/OG")]
    asked: list[tuple[list[str], list[str] | None]] = []

    def get_documents(collection, filenames, *, document_ids=None):
        asked.append((list(filenames), document_ids))
        wanted = set(document_ids or ())
        return [doc for doc in documents if doc.document_id in wanted or doc.file_name in filenames]

    monkeypatch.setattr(knowledge, "get_documents", get_documents)
    monkeypatch.setattr(knowledge, "get_available_documents", lambda collection: list(documents))
    return asked


class TestFactsOfTwoDocumentsThatShareAName:
    def test_the_facts_are_keyed_by_id(self, two_plans):
        facts = facts_by_file(SCOPE, document_ids=["doc-a", "doc-b"])
        assert set(facts) == {"doc-a", "doc-b"}
        assert facts["doc-a"]["folder_ancestors"] == ["einreichung"]
        assert facts["doc-b"]["folder_ancestors"] == ["ausführung", "ausführung/og"]

    def test_a_write_takes_the_facts_of_its_own_document(self, local_qdrant_store, two_plans):
        records = [record("OG neu", PLAN, chunk_id="b2")]

        write_chunks(SCOPE, PLAN, records, identity=IDENTITY, config={"document_id": "doc-b"})

        assert _payloads(local_qdrant_store)["b2"]["folder_path"] == "Ausführung/OG"
        assert two_plans == [([], ["doc-b"])]

    def test_while_names_still_reach_identified_points_a_write_takes_the_facts_of_a_row_without_an_id(
        self, local_qdrant_store, monkeypatch
    ):
        from agent import knowledge

        monkeypatch.setattr(name_scope, "NAMES_SKIP_IDENTIFIED_POINTS", False)
        legacy_row = _document(PLAN, None, "Einreichung")
        monkeypatch.setattr(
            knowledge,
            "get_documents",
            lambda collection, filenames, *, document_ids=None: [] if document_ids else [legacy_row],
        )

        write_chunks(
            SCOPE, PLAN, [record("EG", PLAN, chunk_id="a3")], identity=IDENTITY, config={"document_id": "doc-a"}
        )

        assert _payloads(local_qdrant_store)["a3"]["folder_path"] == "Einreichung"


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
