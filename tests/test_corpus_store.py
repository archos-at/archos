from __future__ import annotations

import hashlib

import pytest
from sqlalchemy import text

from agent import corpus_store
from agent.common.db_utils import present_columns
from agent.common.stored_file import StoredFile
from tests.corpus_fakes import install
from tests.corpus_fakes import list_file

FORMAT = 7
PINNED_FILE_ID = "844b2c70-b953-5b2c-948c-504977a1fe8e"

TABLE_BEFORE_THE_FILE_SERVICE = """
CREATE TABLE oib_corpus_files (
    file_name TEXT PRIMARY KEY,
    storage_key TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    size_bytes BIGINT NOT NULL,
    uploaded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ingested_sha256 TEXT,
    chunk_format_version INTEGER,
    mark_generation INTEGER NOT NULL DEFAULT 0,
    job_mark_generation INTEGER
)
"""


@pytest.fixture
def corpus(monkeypatch, tmp_path) -> None:
    install(monkeypatch, tmp_path)


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _job_done(name: str, sha256: str, chunk_format_version: int) -> bool:
    corpus_store.begin_job(name)
    return corpus_store.mark_ingested(name, sha256, chunk_format_version)


class TestTable:
    def test_without_a_database_it_fails_loudly(self, monkeypatch):
        monkeypatch.delenv("SUMMARY_DB", raising=False)
        monkeypatch.delenv("NAT_JOB_STORE_DB_URL", raising=False)
        with pytest.raises(corpus_store.CorpusStoreError, match="SUMMARY_DB"):
            corpus_store.list_files()

    def test_the_table_is_created_on_first_use(self, corpus):
        assert corpus_store.list_files() == {}
        assert corpus_store.get_file("a.pdf") is None


class TestRecordAndForget:
    def test_a_recorded_file_is_listed_with_its_hash_and_size(self, corpus):
        row = list_file("a.pdf", b"alpha")

        assert row == corpus_store.FileRow("a.pdf", _sha(b"alpha"), 5)
        assert corpus_store.get_file("a.pdf") == row
        assert list(corpus_store.list_files()) == ["a.pdf"]

    def test_recording_again_replaces_the_bytes_and_keeps_what_the_index_was_built_from(self, corpus):
        list_file("a.pdf", b"v1")
        assert _job_done("a.pdf", _sha(b"v1"), FORMAT)

        list_file("a.pdf", b"version two")

        row = corpus_store.get_file("a.pdf")
        assert row is not None and row.sha256 == _sha(b"version two") and row.size_bytes == 11
        assert row.ingested_sha256 == _sha(b"v1")  # the index still holds version one
        assert row.needs_ingestion(FORMAT)

    def test_recording_the_same_bytes_again_does_not_ask_for_a_new_ingestion(self, corpus):
        list_file("a.pdf", b"v1")
        _job_done("a.pdf", _sha(b"v1"), FORMAT)

        list_file("a.pdf", b"v1")

        row = corpus_store.get_file("a.pdf")
        assert row is not None and not row.needs_ingestion(FORMAT)

    @pytest.mark.parametrize("name", ["../a.pdf", "dir/a.pdf", "notes.txt", ""])
    def test_a_name_that_is_not_a_plain_pdf_is_refused(self, corpus, name):
        with pytest.raises(corpus_store.CorpusStoreError):
            list_file(name, b"x")
        with pytest.raises(corpus_store.CorpusStoreError):
            corpus_store.forget(name)
        assert corpus_store.list_files() == {}

    def test_forget_drops_the_row_and_its_mark_and_is_idempotent(self, corpus):
        list_file("a.pdf", b"alpha")
        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="XA"))

        corpus_store.forget("a.pdf")
        corpus_store.forget("a.pdf")

        assert corpus_store.get_file("a.pdf") is None and corpus_store.get_mark("a.pdf") is None


class TestFileInTheService:
    def test_the_file_id_is_a_function_of_the_name_and_the_bytes(self):
        row = corpus_store.FileRow("a.pdf", _sha(b"a"), 1)
        same = corpus_store.FileRow("a.pdf", _sha(b"a"), 1, ingested_sha256="x")
        other_bytes = corpus_store.FileRow("a.pdf", _sha(b"b"), 1)
        other_name = corpus_store.FileRow("b.pdf", _sha(b"a"), 1)

        assert row.file_id == same.file_id == corpus_store.file_id_of("a.pdf", _sha(b"a"))
        assert len({r.file_id for r in (row, other_bytes, other_name)}) == 3

    def test_the_id_the_copy_job_of_the_switch_stores_an_existing_file_under_never_changes(self):
        sha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"  # pragma: allowlist secret

        assert corpus_store.file_id_of("oib-rl_2_ausgabe_mai_2023.pdf", sha256) == PINNED_FILE_ID

    def test_a_row_names_its_bytes_as_a_file_of_the_platform(self):
        row = corpus_store.FileRow("a.pdf", _sha(b"a"), 1)

        assert row.stored == StoredFile("platform", row.file_id)


class TestIngestionState:
    def test_a_new_file_needs_ingestion(self, corpus):
        row = list_file("a.pdf", b"alpha")

        assert row.ingested_sha256 is None and row.chunk_format_version is None
        assert row.needs_ingestion(FORMAT)

    def test_a_file_the_index_was_built_from_does_not(self, corpus):
        list_file("a.pdf", b"alpha")

        assert _job_done("a.pdf", _sha(b"alpha"), FORMAT) is True

        row = corpus_store.get_file("a.pdf")
        assert row == corpus_store.FileRow(
            "a.pdf",
            _sha(b"alpha"),
            5,
            ingested_sha256=_sha(b"alpha"),
            chunk_format_version=FORMAT,
            job_mark_generation=0,
        )
        assert not row.needs_ingestion(FORMAT)

    def test_a_new_chunk_format_makes_every_file_need_ingestion_again(self, corpus):
        list_file("a.pdf", b"alpha")
        _job_done("a.pdf", _sha(b"alpha"), FORMAT)

        row = corpus_store.get_file("a.pdf")

        assert row is not None and not row.needs_ingestion(FORMAT) and row.needs_ingestion(FORMAT + 1)

    def test_a_hash_is_not_recorded_for_bytes_the_row_no_longer_holds(self, corpus):
        list_file("a.pdf", b"v1")
        list_file("a.pdf", b"v2")  # replaced while v1 was being ingested

        assert _job_done("a.pdf", _sha(b"v1"), FORMAT) is False

        row = corpus_store.get_file("a.pdf")
        assert row is not None and row.ingested_sha256 is None and row.needs_ingestion(FORMAT)

    def test_nothing_is_recorded_for_a_file_that_is_gone(self, corpus):
        assert _job_done("ghost.pdf", _sha(b"x"), FORMAT) is False

    def test_forget_ingested_for_one_file_leaves_the_others(self, corpus):
        for name, data in (("a.pdf", b"a"), ("b.pdf", b"b")):
            list_file(name, data)
            _job_done(name, _sha(data), FORMAT)

        corpus_store.forget_ingested("a.pdf")

        files = corpus_store.list_files()
        assert files["a.pdf"].needs_ingestion(FORMAT) and files["a.pdf"].ingested_sha256 is None
        assert not files["b.pdf"].needs_ingestion(FORMAT)

    def test_forget_ingested_without_a_name_forgets_every_file(self, corpus):
        for name, data in (("a.pdf", b"a"), ("b.pdf", b"b")):
            list_file(name, data)
            _job_done(name, _sha(data), FORMAT)

        corpus_store.forget_ingested()

        assert all(row.needs_ingestion(FORMAT) for row in corpus_store.list_files().values())


class TestMarkGeneration:
    AT = corpus_store.FileMark(country_id="AT")

    def test_each_mark_is_a_new_generation_and_a_job_records_the_one_it_was_prepared_at(self, corpus):
        list_file("a.pdf", b"alpha")
        assert corpus_store.begin_job("a.pdf") is None
        corpus_store.set_mark("a.pdf", self.AT)
        row = corpus_store.get_file("a.pdf")
        assert (row.mark_generation, row.job_mark_generation) == (1, 0)

        assert corpus_store.begin_job("a.pdf") == self.AT
        assert corpus_store.get_file("a.pdf").job_mark_generation == 1

    def test_reading_again_is_a_new_generation_for_one_file_or_for_all(self, corpus):
        for name in ("a.pdf", "b.pdf"):
            list_file(name, name.encode())

        corpus_store.read_again("a.pdf")
        assert [corpus_store.get_file(name).mark_generation for name in ("a.pdf", "b.pdf")] == [1, 0]

        corpus_store.read_again()
        assert [corpus_store.get_file(name).mark_generation for name in ("a.pdf", "b.pdf")] == [2, 1]

    def test_a_job_prepared_before_the_mark_is_not_recorded_as_the_index(self, corpus):
        list_file("a.pdf", b"alpha")
        corpus_store.begin_job("a.pdf")
        corpus_store.set_mark("a.pdf", self.AT)

        assert corpus_store.mark_ingested("a.pdf", _sha(b"alpha"), FORMAT) is False
        assert corpus_store.get_file("a.pdf").needs_ingestion(FORMAT)

    def test_a_file_no_job_was_prepared_for_here_is_not_recorded(self, corpus):
        list_file("a.pdf", b"alpha")

        assert corpus_store.mark_ingested("a.pdf", _sha(b"alpha"), FORMAT) is False

    def test_a_table_created_before_the_generation_gets_its_columns_on_first_use(self, corpus):
        list_file("a.pdf", b"alpha")
        with corpus_store._transaction() as conn:
            for column in corpus_store._ADDED_FILE_COLUMNS:
                conn.exec_driver_sql(f"ALTER TABLE oib_corpus_files DROP COLUMN {column}")
        corpus_store._initialized.clear()

        row = corpus_store.get_file("a.pdf")

        assert (row.mark_generation, row.job_mark_generation) == (0, None)
        assert _job_done("a.pdf", _sha(b"alpha"), FORMAT) is True

    def test_a_table_that_still_names_an_object_store_key_loses_the_column_and_keeps_its_rows(self, corpus):
        with corpus_store._transaction() as conn:
            conn.exec_driver_sql("DROP TABLE oib_corpus_files")
            conn.exec_driver_sql(TABLE_BEFORE_THE_FILE_SERVICE)
            conn.execute(
                text(
                    "INSERT INTO oib_corpus_files (file_name, storage_key, sha256, size_bytes) "
                    "VALUES ('a.pdf', 'base-corpus/a.pdf', :sha256, 5)"
                ),
                {"sha256": _sha(b"alpha")},
            )
        corpus_store._initialized.clear()

        kept = corpus_store.get_file("a.pdf")
        added = list_file("b.pdf", b"beta")

        assert kept == corpus_store.FileRow("a.pdf", _sha(b"alpha"), 5)
        assert corpus_store.get_file("b.pdf") == added
        with corpus_store._transaction() as conn:
            assert "storage_key" not in present_columns(conn, "oib_corpus_files")


class TestReleased:
    def test_a_file_is_read_by_its_countries_until_it_is_withdrawn(self, corpus):
        list_file("a.pdf", b"alpha")
        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="XA", released=True))
        assert corpus_store.released_to("a.pdf", ["XA"])
        assert not corpus_store.released_to("a.pdf", ["XB"])

        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="XA", released=False))

        assert not corpus_store.released_to("a.pdf", ["XA"])
        assert corpus_store.get_mark("a.pdf") == corpus_store.FileMark(country_id="XA", released=False)
        assert corpus_store.begin_job("a.pdf") == corpus_store.FileMark(country_id="XA", released=False)

    def test_a_row_from_before_the_flag_is_read_by_its_country_alone(self, corpus):
        list_file("a.pdf", b"alpha")
        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="XA"))

        assert corpus_store.released_to("a.pdf", ["XA"])
        assert corpus_store.begin_job("a.pdf") == corpus_store.FileMark(country_id="XA")

    def test_a_mark_table_created_before_the_flag_gets_its_column_on_first_use(self, corpus):
        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="XA"))
        with corpus_store._transaction() as conn:
            conn.exec_driver_sql("ALTER TABLE oib_corpus_marks DROP COLUMN released")
        corpus_store._initialized.clear()

        assert corpus_store.get_mark("a.pdf") == corpus_store.FileMark(country_id="XA")
        assert corpus_store.released_to("a.pdf", ["XA"])
