from __future__ import annotations

from knowledge_layer import stored_pages
from knowledge_layer_testing.estate_grep import COLLECTION
from knowledge_layer_testing.estate_grep import Retriever
from knowledge_layer_testing.estate_grep import _backend
from knowledge_layer_testing.estate_grep import _chunks
from knowledge_layer_testing.estate_grep import _setup  # noqa: F401 - autouse fixture

from agent.common.source_records import SourceVersion
from agent.common.version_ref import ServedVersion

VERSION_ID = "cccccccc-0000-4000-8000-000000000002"
SERVED = ServedVersion(
    version_id=VERSION_ID,
    number=2,
    state="superseded",
    index_code=None,
    content_hash="sha256:ab12",
    is_current=False,
    current=None,
    newer_draft=None,
    count=3,
)
PINNED = SourceVersion(id=VERSION_ID, number=2, content_hash="sha256:ab12")
INDEXED = "sha256:" + "ab" * 32


class TestGrep:
    async def test_a_match_verified_on_the_stored_pages_carries_their_version(self) -> None:
        def stored(collection, file_name):
            page = stored_pages.Page(number=3, text="Der Fluchtweg führt ins Freie.")
            return stored_pages.PageText(pages=[page], origin="stored", page_count=14, served=SERVED)

        result = await _backend(Retriever({COLLECTION: _chunks()}), stored=stored).grep(
            "Fluchtweg", output_mode="content"
        )
        assert [hit.version for hit in result.hits] == [PINNED]

    async def test_a_match_read_only_from_the_index_pins_no_version(self) -> None:
        result = await _backend(Retriever({COLLECTION: _chunks()})).grep("Fluchtweg", output_mode="content")
        assert result.hits and all(hit.version is None for hit in result.hits)

    async def test_a_match_read_only_from_the_index_names_the_version_the_indexer_read(self) -> None:
        chunks = _chunks()
        for chunk in chunks:
            chunk.metadata["content_hash"] = INDEXED
        result = await _backend(Retriever({COLLECTION: chunks})).grep("Fluchtweg", output_mode="content")
        assert result.hits and all(hit.version == SourceVersion(content_hash=INDEXED) for hit in result.hits)

    async def test_a_file_half_read_again_names_no_version(self) -> None:
        chunks = _chunks()
        for at, chunk in enumerate(chunks):
            chunk.metadata["content_hash"] = f"sha256:{at:064x}"
        result = await _backend(Retriever({COLLECTION: chunks})).grep("Fluchtweg", output_mode="content")
        assert result.hits and all(hit.version is None for hit in result.hits)
