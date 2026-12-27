from types import SimpleNamespace

import pytest
from knowledge_layer.browse import FileRow
from knowledge_layer.estate import _chunk_hit
from knowledge_layer.estate import _page_hit
from knowledge_layer.estate import grep
from knowledge_layer.estate.files import EstateFile
from knowledge_layer.search import grounding_hits
from knowledge_layer.stored_pages import Page

from agent.knowledge.schema import ContentType

NORM_LINE = "| Zeile 07 | Absturzhöhe bis 23,7 m | Mindesthöhe 111 cm |"


def _chunk(**metadata) -> SimpleNamespace:
    return SimpleNamespace(
        file_name="oenorm_b_1600.pdf",
        metadata={"collection": "office-org-a", "shelf": "office_shelf", **metadata},
        page_number=12,
        content=NORM_LINE,
        score=0.9,
        content_type=ContentType.TEXT,
    )


def _hit(chunk):
    return grounding_hits.grounding_hit(chunk, resolved={}, resolved_titles={}, resolved_folders={}, ambiguous=set())


def test_a_search_hit_carries_the_points_licence():
    hit = _hit(_chunk(licence_class="licensed", quote_max_chars=300))
    assert hit.licence is not None and hit.licence.licensed and hit.licence.quote_max_chars == 300
    assert _hit(_chunk()).licence is None


def test_a_search_hit_states_the_edition_its_point_was_marked_with():
    assert _hit(_chunk(knowledge_edition_id="edition:guideline-2-2021")).edition_id == "edition:guideline-2-2021"
    assert _hit(_chunk()).edition_id is None


def test_an_office_or_project_hit_states_what_its_name_says_about_its_revision():

    def named(file_name: str, shelf: str = "project"):
        chunk = _chunk()
        chunk.file_name, chunk.metadata = file_name, {"collection": "proj_a", "shelf": shelf}
        return _hit(chunk).revision

    assert named("EG_Grundriss_Index_C_2026-08-14.pdf").model_dump() == {"index": "C", "date": "2026-08-14"}
    assert named("Brandschutzkonzept_Stand_2026-09-02.pdf", "office_shelf").model_dump() == {
        "index": None,
        "date": "2026-09-02",
    }
    assert named("Raumprogramm.pdf") is None
    assert named("guideline_2_2026-08-14.pdf", "base") is None


def _file(file_name: str) -> EstateFile:
    return EstateFile(
        row=FileRow(file_name=file_name, shelf="office_shelf", collection="office-org-a"),
        mount="office",
        path=f"/office/{file_name}",
    )


LICENSED, ATTESTED, PUBLIC = (_file(name) for name in ("oenorm_b_1600.pdf", "oenorm_b_1601.pdf", "bescheid.pdf"))


@pytest.fixture
def licences(monkeypatch):
    from knowledge_layer.estate import render

    from agent.common.licensed_text import LicenceTerms

    terms = {
        LICENSED.row.file_name: LicenceTerms(licence_class="licensed"),
        ATTESTED.row.file_name: LicenceTerms(licence_class="licensed", ai_processing=True),
    }
    monkeypatch.setattr(
        render, "document_licence", lambda collection, file_name, document_id=None: terms.get(file_name)
    )


def test_an_estate_page_and_chunk_carry_the_documents_licence(licences):
    page = Page(number=12, text=NORM_LINE, source="text_layer")
    assert _page_hit(LICENSED, page, budget=4000).licence.licensed
    chunk = SimpleNamespace(page_number=12, content=NORM_LINE, metadata={}, content_type=ContentType.TEXT)
    assert _chunk_hit(LICENSED, chunk).licence.licensed
    assert _page_hit(PUBLIC, page, budget=4000).licence is None


def test_grep_shows_a_licensed_documents_lines_as_a_reference_and_any_others_as_they_are(licences):
    from agent.common.grounding_block import begin_grounding_capture
    from agent.common.grounding_block import end_grounding_capture
    from agent.common.licensed_text import UNATTESTED_NOTE

    query = grep.compile_query("Mindesthöhe", "exact", stemmed=False)

    def doc(file):
        return SimpleNamespace(file=file, texts={12: NORM_LINE}, path=file.path, pages=[12])

    token = begin_grounding_capture(licensed_text=True)
    try:
        unattested = grep._context_index([(doc(LICENSED), 12)], query, 1)
        attested = grep._context_index([(doc(ATTESTED), 12)], query, 1)
    finally:
        end_grounding_capture(token)
    assert UNATTESTED_NOTE in unattested and "Mindesthöhe 111 cm" not in unattested
    assert "⟦licensed:lp_" in attested and "Mindesthöhe 111 cm" not in attested
    assert "Mindesthöhe 111 cm" in grep._context_index([(doc(PUBLIC), 12)], query, 1)


def test_a_judge_reads_a_licensed_excerpt_as_a_reference_and_an_unattested_one_not_at_all():
    from knowledge_layer.search import rerank

    from agent.common.grounding_block import begin_grounding_capture
    from agent.common.grounding_block import end_grounding_capture
    from agent.common.licensed_text import UNATTESTED_NOTE

    token = begin_grounding_capture(licensed_text=True)
    try:
        attested = rerank._build_user_prompt(
            "Brüstung", [_chunk(licence_class="licensed", ai_processing_attested=True)]
        )
        unattested = rerank._build_user_prompt("Brüstung", [_chunk(licence_class="licensed")])
        public = rerank._build_user_prompt("Brüstung", [_chunk()])
    finally:
        end_grounding_capture(token)

    assert "⟦licensed:lp_" in attested and NORM_LINE not in attested
    assert UNATTESTED_NOTE in unattested and NORM_LINE not in unattested
    assert NORM_LINE in public, "positive control: an unmarked excerpt is read as it was"


def test_a_licensed_page_is_read_again_from_its_points_and_its_page_text(monkeypatch):
    from knowledge_layer import stored_pages
    from knowledge_layer import vector_store
    from knowledge_layer.estate import render
    from knowledge_layer.stored_pages import PageText

    from agent.common.licensed_text import LicenceTerms

    asked = {}

    class Store:
        def scroll(self, collection, filters, *, limit, fields):
            asked.update(collection=collection, filters=filters, fields=fields)
            return [SimpleNamespace(payload={vector_store.TEXT_FIELD: NORM_LINE})]

    async def read_pages(collection, file_name, *, wanted=None, document_id=None):
        return PageText(
            pages=[Page(number=12, text="page twelve", source="text_layer")], origin="stored", page_count=40
        )

    attested = LicenceTerms(licence_class="licensed", ai_processing=True)
    monkeypatch.setattr(render, "document_licence", lambda collection, file_name, document_id=None: attested)
    monkeypatch.setattr(vector_store, "get_store", Store)
    monkeypatch.setattr(stored_pages, "read_pages", read_pages)

    terms, texts = render.licensed_passage_sources("office-org-a", "oenorm_b_1600.pdf", 12)

    assert terms == attested and texts == [NORM_LINE, "page twelve"]
    assert asked["filters"] == {"file_name": {"$eq": "oenorm_b_1600.pdf"}, "page_label": "12"}

    monkeypatch.setattr(
        render,
        "document_licence",
        lambda collection, file_name, document_id=None: LicenceTerms(licence_class="licensed"),
    )
    assert render.licensed_passage_sources("office-org-a", "oenorm_b_1600.pdf", 12)[1] == [], "unattested: no text"


def test_a_document_with_no_point_answers_what_its_caller_says_an_unindexed_one_is(monkeypatch):
    from knowledge_layer import vector_store
    from knowledge_layer.estate import document_licence

    class Empty:
        def scroll(self, *_args, **_kwargs):
            return iter(())

    monkeypatch.setenv("QDRANT_URL", "http://qdrant.test:6333")
    monkeypatch.setattr(vector_store, "get_store", Empty)

    assert document_licence("office-org-a", "norm.pdf") is None
    assert document_licence("office-org-a", "norm.pdf", unindexed="closed") == "closed"


def test_a_search_hit_and_an_index_backed_read_name_the_version_the_indexer_read():
    from agent.common.source_records import SourceVersion

    indexed = "sha256:" + "ab" * 32
    assert _hit(_chunk(content_hash=indexed)).version == SourceVersion(content_hash=indexed)
    assert _hit(_chunk()).version is None
    chunk = SimpleNamespace(
        page_number=12, content=NORM_LINE, metadata={"content_hash": indexed}, content_type=ContentType.TEXT
    )
    assert _chunk_hit(PUBLIC, chunk).version == SourceVersion(content_hash=indexed)


def test_a_shared_corpus_hit_names_no_indexed_version_as_no_office_document_has_one():
    indexed = "sha256:" + "ab" * 32
    assert _hit(_chunk(content_hash=indexed, shelf="base", collection="base_corpus")).version is None
    assert _hit(_chunk(content_hash=indexed, shelf=None)).version is None
