from __future__ import annotations

import pytest
from knowledge_layer.vector_store import PassageSource
from knowledge_layer.vector_store import find_similar
from knowledge_layer.vector_store import folders
from knowledge_layer.vector_store import grouped_search
from knowledge_layer.vector_store import hybrid_search
from knowledge_layer.vector_store import kind_filter
from knowledge_layer.vector_store import reads
from knowledge_layer.vector_store import retrieval
from knowledge_layer.vector_store import schema
from knowledge_layer.vector_store import scope_filter
from knowledge_layer_testing.vector_store import chunk_texts
from knowledge_layer_testing.vector_store import folder_cards
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import vector
from knowledge_layer_testing.vector_store import write

pytestmark = pytest.mark.usefixtures("reads_as_an_office")

PROJECT = "proj_kind"
RESTRICTED = "proj_kind_r_9"
CARD_TEXT = "Brandschutz Fluchtwege Gutachten"

CARD = {
    "folder_path": "Gutachten/Brandschutz",
    "abstract": "Brandschutzgutachten und Fluchtwegnachweise des Projekts.",
    "key_facts": [{"statement": "Fluchtwegbreite 1,20 m nachgewiesen.", "documents": ["BS.pdf"]}],
    "status": "fresh",
    "abstract_hash": "abc",
}

DETAILS = {
    "folder_path": "Details",
    "abstract": "Detailzeichnungen einer Dachterrasse mit Sitzstufen und Sockelanschlüssen.",
    "key_facts": [{"statement": "Anschluss eines Fertigteilbalkons an eine Außenwand.", "documents": ["D1.pdf"]}],
    "status": "fresh",
    "abstract_hash": "def",
}


@pytest.fixture
def placed(qdrant_store):
    write(
        PROJECT,
        [
            record(CARD_TEXT, "BS.pdf", folder_path="Gutachten/Brandschutz", reading_order=1, chunk_ordinal=0),
            record("Statik Bewehrung Decke", "Statik.pdf", folder_path="Gutachten", reading_order=1, chunk_ordinal=0),
        ],
    )
    folders.upsert_folder_card(qdrant_store, PROJECT, CARD, vector(CARD_TEXT))
    write(RESTRICTED, [record("Geheim", "Vertrag.pdf", reading_order=1, chunk_ordinal=0)])
    folders.upsert_folder_card(qdrant_store, RESTRICTED, {**CARD, "folder_path": "Verträge"}, vector(CARD_TEXT))
    return qdrant_store


def _no_folder(payloads) -> None:
    payloads = [dict(payload or {}) for payload in payloads]
    assert payloads, "the read returned nothing at all, so it proves nothing"
    assert all(payload.get(schema.KIND_FIELD) != schema.FOLDER_KIND for payload in payloads)


class TestNoChunkReadSeesAFolder:
    def test_the_ranked_search(self, placed):
        hits = hybrid_search(
            placed, [PROJECT], vector=vector(CARD_TEXT), lexical_text=CARD_TEXT, limit=10, office_id="org_test"
        )

        _no_folder(hit.payload for hit in hits)
        assert len(hits) == 2

    def test_the_grouped_search(self, placed):
        groups = grouped_search(
            placed,
            [PROJECT, RESTRICTED],
            vector=vector(CARD_TEXT),
            lexical_text=CARD_TEXT,
            group_by="scope",
            groups=5,
            group_size=5,
            office_id="org_test",
        )

        _no_folder(hit.payload for _scope, hits in groups for hit in hits)

    def test_similar_passages(self, placed):
        result = find_similar(
            placed,
            [PROJECT],
            source=PassageSource(scope=PROJECT, file_name="Statik.pdf", text="Statik Bewehrung Decke"),
            embed=vector,
            documents=5,
            per_document=3,
            office_id="org_test",
        )

        assert [document.file_name for document in result.documents] == ["BS.pdf"]

    def test_scroll_and_ordered_scroll(self, placed):
        _no_folder(point.payload for point in placed.scroll(PROJECT))
        _no_folder(point.payload for point in placed.scroll_ordered(PROJECT, None, schema.READING_ORDER_FIELD, 10))

    def test_the_structural_fetch(self, placed):
        _no_folder(hit.payload for hit in reads.fetch(PROJECT, None, 10))

    def test_grep(self, placed):
        hits = retrieval.find_text(PROJECT, r"(?i)brandschutz", None, 50, office_id="org_test")

        _no_folder(hit.payload for hit in hits)

    def test_counts_and_facets(self, placed):
        assert placed.count(PROJECT) == 2
        assert placed.file_counts(PROJECT) == {"BS.pdf": 1, "Statik.pdf": 1}
        assert placed.facet_counts(PROJECT, "folder_ancestors") == {"gutachten/brandschutz": 1, "gutachten": 2}
        assert placed.scope_counts(schema.Physical.OFFICE) == {PROJECT: 2, RESTRICTED: 1}

    def test_the_chunk_id_listings(self, placed):
        _no_folder(point.payload for point in placed.scroll(PROJECT))
        ids = {point.payload["chunk_id"] for point in placed.scroll(PROJECT, fields=["chunk_id"])}

        assert len(ids) == 2

    def test_term_frequencies(self, placed):
        total, counts = retrieval.term_frequencies(PROJECT, ["Brandschutz"])

        assert total == 2


class TestTheFolderReads:
    def test_the_folder_search_lands_on_the_card(self, placed):
        [hit] = folders.search_folders(placed, [PROJECT], vector(CARD_TEXT), query=CARD_TEXT)

        assert hit.folder_path == "Gutachten/Brandschutz"
        assert hit.abstract == CARD["abstract"]
        assert hit.scope == PROJECT and hit.score == pytest.approx(1.0, abs=1e-2)

    def test_a_restricted_folders_card_is_invisible_without_its_scope(self, placed):
        assert [
            hit.folder_path for hit in folders.search_folders(placed, [PROJECT], vector(CARD_TEXT), query=CARD_TEXT)
        ] == ["Gutachten/Brandschutz"]
        both = folders.search_folders(placed, [PROJECT, RESTRICTED], vector(CARD_TEXT), query=CARD_TEXT)
        assert {hit.folder_path for hit in both} == {"Gutachten/Brandschutz", "Verträge"}

    def test_within_a_folder_only_the_folders_beneath_it(self, placed):
        assert folders.search_folders(placed, [PROJECT], vector(CARD_TEXT), query=CARD_TEXT, folder="Gutachten")[
            0
        ].folder_path == ("Gutachten/Brandschutz")
        assert (
            folders.search_folders(
                placed, [PROJECT], vector(CARD_TEXT), query=CARD_TEXT, folder="Gutachten/Brandschutz"
            )
            == []
        )
        assert folders.search_folders(placed, [PROJECT], vector(CARD_TEXT), query=CARD_TEXT, folder="Pläne") == []

    def test_a_near_card_that_names_no_word_of_the_question_stays_out(self, placed):
        folders.upsert_folder_card(placed, PROJECT, DETAILS, vector(CARD_TEXT))

        hits = folders.search_folders(placed, [PROJECT], vector(CARD_TEXT), query="OIB-Richtlinie 2 Brandschutz")

        assert [hit.folder_path for hit in hits] == ["Gutachten/Brandschutz"]
        assert folders.search_folders(placed, [PROJECT], vector(CARD_TEXT), query="Mindestraumhöhe Wien") == []

    def test_the_corpus_has_no_folder_channel(self, placed):
        assert folders.search_folders(placed, ["base_corpus"], vector(CARD_TEXT), query=CARD_TEXT) == []

    def test_the_folder_scroll_and_a_kind_read(self, placed):
        [card] = folder_cards(placed, PROJECT)

        assert card["folder_ancestors"] == ["gutachten", "gutachten/brandschutz"]
        assert card["key_facts"] == CARD["key_facts"]
        assert placed.client.count(placed.alias(PROJECT), count_filter=kind_filter("folder"), exact=True).count == 2
        folder_read = scope_filter([PROJECT], None, kind="folder")
        assert placed.client.count(placed.alias(PROJECT), count_filter=folder_read, exact=True).count == 1


class TestTheCardsLifecycle:
    def test_a_rewrite_replaces_the_point(self, placed):
        folders.upsert_folder_card(
            placed, PROJECT, {**CARD, "folder_path": "gutachten/brandschutz/", "abstract": "Neu."}, vector("x")
        )

        [card] = folder_cards(placed, PROJECT)
        assert card["abstract"] == "Neu."

    def test_a_status_change_keeps_the_vector(self, placed):
        folders.set_folder_card_status(placed, PROJECT, "Gutachten/Brandschutz", "stale")

        [hit] = folders.search_folders(placed, [PROJECT], vector(CARD_TEXT), query=CARD_TEXT)
        assert hit.status == "stale" and hit.score == pytest.approx(1.0, abs=1e-2)

    def test_a_deleted_card_leaves_the_chunks(self, placed):
        folders.delete_folder_card(placed, PROJECT, "Gutachten/Brandschutz")

        assert folder_cards(placed, PROJECT) == []
        assert placed.count(PROJECT) == 2
        folders.delete_folder_card(placed, PROJECT, "Gutachten/Brandschutz")

    def test_deleting_a_file_leaves_the_card_and_deleting_the_scope_takes_it(self, placed):
        placed.delete_chunks(PROJECT, list(chunk_texts(PROJECT, {"file_name": "BS.pdf"})))
        assert len(folder_cards(placed, PROJECT)) == 1

        placed.delete_scope(PROJECT)
        assert folder_cards(placed, PROJECT) == []
        assert len(folder_cards(placed, RESTRICTED)) == 1

    def test_the_corpus_takes_no_card(self, placed):
        with pytest.raises(ValueError, match="office scope"):
            folders.upsert_folder_card(placed, "base_corpus", CARD, vector(CARD_TEXT))


class _Embedder:
    def embed_query(self, text: str) -> list[float]:
        return vector(text)

    def embedding_identity(self) -> dict[str, str]:
        from knowledge_layer_testing.vector_store import IDENTITY

        return dict(IDENTITY)


class TestThroughTheCallers:
    def test_the_builder_writes_the_point_the_search_channel_finds(self, qdrant_store, monkeypatch):
        from knowledge_layer.search import folder_channel

        from agent.knowledge import factory
        from agent.knowledge.folder_cards import worker

        write(PROJECT, [record("Statik Bewehrung Decke", "Statik.pdf", folder_path="Gutachten")])
        monkeypatch.setattr(factory, "get_active_retriever", _Embedder)
        card = {**CARD, "organization_id": "org_1", "collection": PROJECT}

        worker._publish_point(PROJECT, card)
        text = folders.embedding_text(card["folder_path"], card["abstract"], card["key_facts"])
        lines = folder_channel.folder_lines(folder_channel._matches(_Embedder(), [PROJECT], text, None), "Fluchtweg")

        assert lines.splitlines()[1:3] == ['folder "Gutachten/Brandschutz"', f"> {CARD['abstract']}"]
        assert qdrant_store.count(PROJECT) == 1

        worker._restamp_point(PROJECT, "Gutachten/Brandschutz", "failed")
        assert folder_cards(qdrant_store, PROJECT)[0]["status"] == "failed"
        worker._drop_point(PROJECT, "Gutachten/Brandschutz")
        assert folder_cards(qdrant_store, PROJECT) == []
