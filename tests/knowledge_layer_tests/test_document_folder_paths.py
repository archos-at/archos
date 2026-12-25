import asyncio
import tempfile
from pathlib import Path

import pytest

from agent.knowledge.document_metadata_store import DocumentMetadataStore


@pytest.fixture
def store():
    with tempfile.TemporaryDirectory() as tmpdir:
        db_url = f"sqlite:///{Path(tmpdir) / 'folders.db'}"
        DocumentMetadataStore._tables_initialized.discard(db_url)
        instance = DocumentMetadataStore(db_url)
        yield instance
        with DocumentMetadataStore._cache_lock:
            for cache in (
                DocumentMetadataStore._sync_engine_cache,
                DocumentMetadataStore._async_engine_cache,
            ):
                engine = cache.pop(db_url, (None, None))[0]
                if engine is None:
                    continue
                try:
                    disposed = engine.dispose()
                    if asyncio.iscoroutine(disposed):
                        asyncio.run(disposed)
                except RuntimeError, OSError:
                    pass
        DocumentMetadataStore._tables_initialized.discard(db_url)


def _file(store: DocumentMetadataStore, name: str, folder: str | None) -> None:
    store.register("proj_a", name, f"Summary of {name}")
    if folder is not None:
        assert store.set_folder_path("proj_a", name, folder) is True


class TestFolderPathColumn:
    def test_set_then_get_round_trips_the_path(self, store):
        _file(store, "plan.pdf", "Brandschutz/Fluchtwege")
        assert store.get_folder_path("proj_a", "plan.pdf") == "Brandschutz/Fluchtwege"

    def test_setting_a_folder_on_a_missing_row_reports_false(self, store):
        assert store.set_folder_path("proj_a", "never-ingested.pdf", "Brandschutz") is False

    def test_clearing_the_folder_re_files_at_the_root(self, store):
        _file(store, "plan.pdf", "Brandschutz")
        assert store.set_folder_path("proj_a", "plan.pdf", None) is True
        assert store.get_folder_path("proj_a", "plan.pdf") is None

    def test_the_batch_read_returns_only_filed_documents(self, store):
        _file(store, "plan.pdf", "Brandschutz")
        _file(store, "lose.pdf", None)
        paths = store.get_folder_paths_batch("proj_a", ["plan.pdf", "lose.pdf", "absent.pdf"])
        assert paths == {"plan.pdf": "Brandschutz"}

    def test_the_folder_rides_along_on_the_available_documents_read(self, store):
        _file(store, "plan.pdf", "Brandschutz/Fluchtwege")
        docs = {doc.file_name: doc for doc in store.get_all("proj_a")}
        assert docs["plan.pdf"].folder_path == "Brandschutz/Fluchtwege"

    def test_the_async_read_carries_the_folder_too(self, store):
        _file(store, "plan.pdf", "Brandschutz")
        docs = asyncio.run(store.get_all_async("proj_a"))
        assert {doc.file_name: doc.folder_path for doc in docs} == {"plan.pdf": "Brandschutz"}

    def test_the_folder_survives_a_summary_re_register(self, store):
        _file(store, "plan.pdf", "Brandschutz")
        store.register("proj_a", "plan.pdf", "A newer summary")
        assert store.get_folder_path("proj_a", "plan.pdf") == "Brandschutz"


class TestRowsOfSomeFiles:
    def test_reads_only_the_named_rows_and_guards_the_revision_link(self, store):
        _file(store, "alt.pdf", "Statik")
        _file(store, "neu.pdf", None)
        _file(store, "verwaist.pdf", None)
        _file(store, "anderes.pdf", None)
        assert store.set_superseded_by("proj_a", "alt.pdf", "neu.pdf") is True
        assert store.set_superseded_by("proj_a", "verwaist.pdf", "geloescht.pdf") is True

        documents = {doc.file_name: doc for doc in store.get_many("proj_a", ["alt.pdf", "verwaist.pdf", "fehlt.pdf"])}

        assert sorted(documents) == ["alt.pdf", "verwaist.pdf"]
        assert documents["alt.pdf"].superseded_by == "neu.pdf"
        assert documents["alt.pdf"].folder_path == "Statik"
        assert documents["verwaist.pdf"].superseded_by is None
        assert store.get_many("proj_a", []) == []
