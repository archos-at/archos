from __future__ import annotations

import hashlib
import logging
import threading
from dataclasses import dataclass

import pytest

from agent import corpus_store
from agent import oib_sync
from agent.common import files_contract
from agent.common.file_service import FileServiceError
from agent.common.file_service import FileServiceUnreachableError
from tests.corpus_fakes import install
from tests.file_service_fakes import FakeFileService
from tests.file_service_fakes import install as install_file_service


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@dataclass
class FakeCollection:
    chunk_count: int = 1
    file_count: int = 1


class FakeCatalog:
    def __init__(self) -> None:
        self.deleted: list[tuple[str, str]] = []
        self.indexed: set[str] = set()
        self.collection: FakeCollection | None = FakeCollection()

    def get_collection(self, _name: str):
        return self.collection

    def list_files(self, _collection: str):
        return [type("Info", (), {"file_name": name})() for name in sorted(self.indexed)]

    def delete_document(self, document_id: str, name: str, _collection: str, *, permanent: bool) -> bool:
        assert permanent, "a removed corpus file keeps nothing behind"
        self.deleted.append((document_id, name))
        self.indexed.discard(name)
        return True


@pytest.fixture
def service(monkeypatch, tmp_path) -> FakeFileService:
    monkeypatch.setattr(oib_sync, "COLLECTION_NAME", "test_collection")
    install(monkeypatch, tmp_path)
    return install_file_service(monkeypatch)


@pytest.fixture
def catalog(monkeypatch, service) -> FakeCatalog:
    fake = FakeCatalog()
    monkeypatch.setattr(oib_sync, "corpus_catalog", lambda: fake)
    corpus_store.record_legacy_backfill()
    return fake


def _row(name: str) -> corpus_store.FileRow:
    row = corpus_store.get_file(name)
    assert row is not None
    return row


def _declared(service: FakeFileService, name: str):
    return service.documents[oib_sync.document_id(name)]


class TestSync:
    def test_a_pending_file_is_declared_once_over_two_cycles(self, catalog, service):
        service.keep("a.pdf", b"alpha")

        first = oib_sync.sync()
        second = oib_sync.sync()

        assert first == oib_sync.SyncResult(enqueued=1, ingested_recorded=0, failed=0, total=1)
        assert second == oib_sync.SyncResult(enqueued=0, ingested_recorded=0, failed=0, total=1)
        assert len(service.declarations) == 1

    def test_the_document_is_a_bulk_unscreened_one_of_the_platform_in_the_corpus_scope(self, catalog, service):
        row = service.keep("a.pdf", b"alpha")
        oib_sync.sync()

        ((organization, document_id, declared),) = service.declarations

        assert (organization, document_id) == ("platform", oib_sync.document_id("a.pdf"))
        assert (declared.file, declared.scope, declared.name) == (row.file_id, "test_collection", "a.pdf")
        assert (declared.wanted, declared.round) == ("searchable", oib_sync.round_of(row))
        assert (declared.reading.priority, declared.reading.screening) == (
            "bulk",
            files_contract.ScreeningOff(check="off"),
        )
        assert declared.reading.facts.doc_class == "other"
        assert declared.reading.facts.country is None and declared.reading.facts.edition is None

    def test_the_document_carries_the_country_edition_and_release_the_platform_recorded(self, catalog, service):
        service.keep("a.pdf", b"alpha")
        corpus_store.set_mark(
            "a.pdf", corpus_store.FileMark(country_id="DE", edition_id="edition:baybo-2025", released=False)
        )
        oib_sync.sync()

        facts = _declared(service, "a.pdf").reading.facts

        assert (facts.country, facts.edition, facts.released) == ("DE", "edition:baybo-2025", False)

    def test_a_document_the_service_made_searchable_is_recorded_and_current(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle()

        result = oib_sync.sync()

        assert result == oib_sync.SyncResult(enqueued=0, ingested_recorded=1, failed=0, total=1)
        row = _row("a.pdf")
        assert row.ingested_sha256 == _sha(b"a")
        assert not row.needs_ingestion(oib_sync.CORPUS_ROUND)
        assert oib_sync.sync().ingested_recorded == 0
        assert len(service.declarations) == 1

    def test_what_the_service_learned_is_written_before_the_file_counts_as_read(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle()
        service.learned_is_written = False

        refused = oib_sync.sync()

        assert refused == oib_sync.SyncResult(enqueued=0, ingested_recorded=0, failed=0, total=1)
        assert _row("a.pdf").ingested_sha256 is None
        service.learned_is_written = True
        assert oib_sync.sync().ingested_recorded == 1
        assert [(document.name, document.state) for document in service.learned] == [("a.pdf", "searchable")]

    def test_a_document_still_being_read_is_neither_declared_again_nor_recorded(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()

        result = oib_sync.sync()

        assert result.enqueued == 0 and result.ingested_recorded == 0
        assert _row("a.pdf").ingested_sha256 is None
        assert service.learned == []

    @pytest.mark.parametrize("state", ["failed", "held", "kept"])
    def test_a_document_the_service_could_not_make_searchable_is_failed_and_left(self, catalog, service, state):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle(state)

        first = oib_sync.sync()
        second = oib_sync.sync()

        assert first == oib_sync.SyncResult(enqueued=0, ingested_recorded=0, failed=1, total=1)
        assert second.failed == 1 and second.enqueued == 0
        assert len(service.declarations) == 1
        assert {document.state for document in service.learned} == {state}, (
            "the writer removes what an earlier read wrote"
        )

    def test_new_bytes_are_a_new_file_under_the_same_document(self, catalog, service):
        old = service.keep("a.pdf", b"v1")
        oib_sync.sync()
        service.settle("failed")
        assert oib_sync.sync().failed == 1

        new = service.keep("a.pdf", b"version two")
        result = oib_sync.sync()

        assert result == oib_sync.SyncResult(enqueued=1, ingested_recorded=0, failed=0, total=1)
        assert old.file_id != new.file_id
        assert _declared(service, "a.pdf").file == new.file_id
        service.settle()
        assert oib_sync.sync().ingested_recorded == 1
        assert _row("a.pdf").ingested_sha256 == _sha(b"version two")

    def test_a_new_corpus_round_has_the_service_read_every_file_again(self, catalog, service, monkeypatch):
        service.keep("a.pdf", b"a")
        service.keep("b.pdf", b"b")
        oib_sync.sync()
        service.settle()
        oib_sync.sync()
        before = _declared(service, "a.pdf").round

        monkeypatch.setattr(oib_sync, "CORPUS_ROUND", oib_sync.CORPUS_ROUND + 1)
        result = oib_sync.sync()

        assert result.enqueued == 2
        assert _declared(service, "a.pdf").round > before
        service.settle()
        oib_sync.sync()
        assert _row("a.pdf").chunk_format_version == oib_sync.CORPUS_ROUND

    def test_a_reset_vector_store_is_filled_again(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle()
        oib_sync.sync()
        catalog.collection = None

        result = oib_sync.sync()

        assert result.enqueued == 1
        assert _row("a.pdf").ingested_sha256 is None
        assert _declared(service, "a.pdf").state == "queued"

    def test_a_vector_store_that_cannot_be_probed_does_not_discard_what_the_table_knows(
        self, catalog, service, monkeypatch
    ):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle()
        oib_sync.sync()

        def unreachable(_name):
            raise ConnectionError("the vector store is down")

        monkeypatch.setattr(catalog, "get_collection", unreachable)

        assert oib_sync.sync().enqueued == 0
        assert _row("a.pdf").ingested_sha256 == _sha(b"a")

    def test_a_listed_file_the_service_does_not_hold_is_failed_and_the_others_are_declared(
        self, catalog, service, caplog
    ):
        lost = service.keep("a.pdf", b"a")
        service.keep("b.pdf", b"b")
        del service.files[lost.file_id]

        with caplog.at_level(logging.ERROR, logger="agent.oib_sync"):
            result = oib_sync.sync()

        assert result == oib_sync.SyncResult(enqueued=1, ingested_recorded=0, failed=1, total=2)
        assert service.declared_names == ["b.pdf"]
        assert "a.pdf is listed in the base corpus, but the file service holds no bytes for it" in caplog.text

    def test_a_cycle_stores_no_bytes(self, catalog, service, monkeypatch):
        service.keep("a.pdf", b"a")
        stored: list[str] = []
        monkeypatch.setattr("agent.common.file_service.store_file", lambda *a, **k: stored.append(a[1]))

        assert oib_sync.sync().enqueued == 1
        assert stored == []

    def test_an_empty_corpus_is_a_cycle_that_does_nothing(self, catalog, service):
        assert oib_sync.sync() == oib_sync.SyncResult(enqueued=0, ingested_recorded=0, failed=0, total=0)
        assert service.declarations == []

    def test_a_file_service_that_gives_no_answer_fails_the_cycle_and_the_next_one_declares(self, catalog, service):
        service.keep("a.pdf", b"a")
        service.down = True

        with pytest.raises(FileServiceUnreachableError):
            oib_sync.sync()
        service.down = False

        assert oib_sync.sync().enqueued == 1

    def test_the_cycle_logs_what_it_did(self, catalog, service, caplog):
        service.keep("a.pdf", b"a")

        with caplog.at_level(logging.INFO, logger="agent.oib_sync"):
            oib_sync.sync()

        assert "enqueued=1" in caplog.text


class TestUpload:
    def test_an_upload_is_declared_at_once_with_the_admins_doc_class(self, catalog, service):
        assert oib_sync.store_and_request("a.pdf", b"a", "oib_guide") is True

        assert _declared(service, "a.pdf").reading.facts.doc_class == "oib_guide"
        assert oib_sync.sync().enqueued == 0

    def test_other_bytes_under_a_kept_name_are_refused(self, catalog, service):
        oib_sync.store_and_request("a.pdf", b"a")

        with pytest.raises(corpus_store.CorpusFileImmutable):
            oib_sync.store_and_request("a.pdf", b"other bytes")

    def test_the_bytes_are_stored_in_the_file_service_as_a_file_of_the_platform(self, catalog, service):
        oib_sync.store_and_request("a.pdf", b"alpha")

        row = _row("a.pdf")
        stored = service.files[row.file_id]
        assert (row.sha256, row.size_bytes) == (_sha(b"alpha"), 5)
        assert (stored.organization_id, stored.home, stored.content, stored.media) == (
            "platform",
            "base_corpus",
            b"alpha",
            "application/pdf",
        )

    def test_a_file_service_that_is_down_lists_nothing_and_declares_nothing(self, catalog, service):
        service.down = True

        with pytest.raises(FileServiceUnreachableError):
            oib_sync.store_and_request("a.pdf", b"a")
        service.down = False

        assert corpus_store.get_file("a.pdf") is None
        assert service.files == {} and service.declarations == []
        assert oib_sync.store_and_request("a.pdf", b"a") is True

    def test_a_declaration_the_file_service_refuses_leaves_the_file_listed_for_the_next_cycle(self, catalog, service):
        service.refused_names = {"a.pdf"}
        with pytest.raises(FileServiceError):
            oib_sync.store_and_request("a.pdf", b"a")
        service.refused_names = set()

        assert corpus_store.get_file("a.pdf") is not None
        assert oib_sync.sync().enqueued == 1

    @pytest.mark.parametrize("name", ["../a.pdf", "notes.txt", ""])
    def test_a_name_that_is_not_a_plain_pdf_stores_nothing(self, catalog, service, name):
        with pytest.raises(corpus_store.CorpusStoreError):
            oib_sync.store_and_request(name, b"a")

        assert service.files == {} and corpus_store.list_files() == {}


class TestRequestIngestion:
    def test_a_file_that_left_the_corpus_is_a_lookup_error(self, catalog, service):
        with pytest.raises(LookupError):
            oib_sync.request_ingestion("gone.pdf")

    def test_a_file_the_index_was_built_from_is_not_declared(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle()
        oib_sync.sync()

        assert oib_sync.request_ingestion("a.pdf") is False
        assert len(service.declarations) == 1


class TestProgress:
    def test_progress_follows_the_document(self, catalog, service):
        row = service.keep("a.pdf", b"a")
        assert oib_sync.progress_of(row) == oib_sync.JobProgress.NONE
        oib_sync.sync()
        assert oib_sync.progress_of(row) == oib_sync.JobProgress.WAITING
        service.settle()
        assert oib_sync.progress_of(row) == oib_sync.JobProgress.DONE

    def test_a_document_declared_for_other_bytes_says_nothing_about_these(self, catalog, service):
        service.keep("a.pdf", b"v1")
        oib_sync.sync()
        service.settle()

        assert oib_sync.progress_of(service.keep("a.pdf", b"v2")) == oib_sync.JobProgress.NONE


class TestRemoveDocument:
    def test_forgets_the_document_and_the_file_and_deletes_the_points_and_the_row(self, catalog, service):
        row = service.keep("custom.pdf", b"custom")
        oib_sync.sync()

        assert oib_sync.remove_document("custom.pdf") is True

        assert service.forgotten_documents == [oib_sync.document_id("custom.pdf")]
        assert service.forgotten_files == [row.file_id]
        assert catalog.deleted == [(oib_sync.document_id("custom.pdf"), "custom.pdf")]
        assert corpus_store.get_file("custom.pdf") is None
        assert service.files == {}
        assert oib_sync.sync().total == 0

    def test_a_name_only_the_index_knows_is_cleared_too(self, catalog, service):
        catalog.indexed.add("leftover.pdf")

        assert oib_sync.remove_document("leftover.pdf") is True

        assert catalog.deleted == [(oib_sync.document_id("leftover.pdf"), "leftover.pdf")]

    @pytest.mark.parametrize("name", ["nope.pdf", "../oib/shipped.pdf", "notes.txt", ""])
    def test_an_unknown_or_unsafe_name_is_false_and_touches_nothing(self, catalog, service, name):
        assert oib_sync.remove_document(name) is False

        assert catalog.deleted == [] and service.forgotten_documents == [] and service.forgotten_files == []

    def test_a_file_service_that_is_down_keeps_the_file_listed_so_a_retry_finds_it(self, catalog, service):
        service.keep("custom.pdf", b"custom")
        service.down = True

        with pytest.raises(FileServiceUnreachableError):
            oib_sync.remove_document("custom.pdf")

        assert corpus_store.get_file("custom.pdf") is not None
        assert service.files and catalog.deleted == []


class TestMarkForReingest:
    def test_a_finished_file_is_read_again_in_a_new_round(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle()
        oib_sync.sync()
        before = _declared(service, "a.pdf").round

        assert oib_sync.mark_for_reingest("a.pdf") is True
        assert _row("a.pdf").ingested_sha256 is None
        assert oib_sync.request_ingestion("a.pdf") is True

        assert _declared(service, "a.pdf").round == before + 1
        assert _declared(service, "a.pdf").state == "queued"

    def test_a_failed_file_is_tried_again_when_an_admin_asks(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle("failed")
        assert oib_sync.sync().failed == 1

        assert oib_sync.mark_for_reingest("a.pdf") is True
        result = oib_sync.sync()

        assert result.enqueued == 1 and result.failed == 0

    def test_a_mark_that_lands_while_the_file_is_read_has_it_read_again_with_the_mark(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        mark = corpus_store.FileMark(country_id="AT", edition_id="edition:oib-rl-1-2019")
        assert oib_sync.mark_for_reingest("a.pdf", mark) is True
        service.settle()

        result = oib_sync.sync()

        assert (result.ingested_recorded, result.enqueued) == (0, 1)
        assert _declared(service, "a.pdf").reading.facts.country == "AT"
        service.settle()
        assert oib_sync.sync().ingested_recorded == 1
        assert not _row("a.pdf").needs_ingestion(oib_sync.CORPUS_ROUND)

    def test_a_mark_that_lands_while_a_cycle_settles_leaves_the_read_recorded(self, catalog, service):
        service.keep("a.pdf", b"a")
        oib_sync.sync()
        service.settle()
        read_before_the_mark = corpus_store.list_files()
        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="AT"))

        settled = oib_sync.settle(read_before_the_mark)

        assert settled.recorded == 1
        assert not _row("a.pdf").needs_ingestion(oib_sync.CORPUS_ROUND)

    def test_a_reingest_without_a_mark_over_a_file_being_read_keeps_that_reading(self, catalog, service):
        service.keep("a.pdf", b"a")
        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="AT"))
        oib_sync.sync()

        assert oib_sync.mark_for_reingest("a.pdf") is True
        assert oib_sync.request_ingestion("a.pdf") is False

        service.settle()
        assert oib_sync.sync().ingested_recorded == 1
        assert len(service.declarations) == 1

    def test_the_same_mark_again_over_a_file_being_read_keeps_that_reading(self, catalog, service):
        mark = corpus_store.FileMark(country_id="AT", edition_id="at-oib-rl-1-2023", released=True)
        service.keep("a.pdf", b"a")
        assert oib_sync.mark_for_reingest("a.pdf", mark) is True
        oib_sync.request_ingestion("a.pdf")

        assert oib_sync.mark_for_reingest("a.pdf", mark) is True

        service.settle()
        assert oib_sync.sync().ingested_recorded == 1
        assert len(service.declarations) == 1

    def test_marking_waits_for_the_file_lock_a_document_is_declared_under(self, catalog, service):
        service.keep("a.pdf", b"a")
        marked = threading.Event()

        def mark() -> None:
            oib_sync.mark_for_reingest("a.pdf", corpus_store.FileMark(country_id="AT"))
            marked.set()

        with oib_sync._file_lock("a.pdf"):
            thread = threading.Thread(target=mark)
            thread.start()
            assert not marked.wait(0.2)
            assert corpus_store.get_mark("a.pdf") is None
        thread.join(5)
        assert marked.is_set() and corpus_store.get_mark("a.pdf") is not None

    @pytest.mark.parametrize("name", ["ghost.pdf", "../a.pdf", "a.txt"])
    def test_a_name_that_is_not_in_the_corpus_is_false(self, catalog, service, name):
        assert oib_sync.mark_for_reingest(name) is False


def test_a_document_id_is_a_function_of_the_name_alone():
    assert oib_sync.document_id("a.pdf") != oib_sync.document_id("b.pdf")
    assert oib_sync.document_id("a.pdf") == oib_sync.document_id("a.pdf")


class TestLegacyCountryBackfill:
    @pytest.fixture
    def before_the_country(self, monkeypatch, service):
        monkeypatch.setattr(oib_sync, "corpus_catalog", FakeCatalog)
        return service

    def test_the_first_cycle_marks_every_unmarked_file_austrian_declares_it_and_never_runs_again(
        self, before_the_country
    ):
        service = before_the_country
        service.keep("old.pdf", b"alpha")
        corpus_store.set_mark("marked.pdf", corpus_store.FileMark(country_id="DE"))
        oib_sync.request_ingestion("old.pdf")

        assert oib_sync.backfill_legacy_marks() == 1
        assert corpus_store.get_mark("old.pdf") == corpus_store.FileMark(country_id="AT", released=True)
        first, again = service.declarations
        assert again[2].reading.facts.country == "AT" and again[2].reading.facts.released is True
        assert again[2].round == first[2].round, "the mark is placed, never read again"

        service.keep("new.pdf", b"beta")
        assert oib_sync.backfill_legacy_marks() == 0
        assert corpus_store.get_mark("new.pdf") is None

    def test_a_file_not_declared_yet_takes_its_country_with_its_first_declaration(self, before_the_country):
        service = before_the_country
        service.keep("old.pdf", b"alpha")

        assert oib_sync.backfill_legacy_marks() == 1
        assert service.declarations == []

        oib_sync.request_ingestion("old.pdf")
        assert _declared(service, "old.pdf").reading.facts.country == "AT"

    def test_a_declaration_the_service_refuses_leaves_the_mark_for_the_next_one(self, before_the_country, caplog):
        service = before_the_country
        service.keep("old.pdf", b"alpha")
        oib_sync.request_ingestion("old.pdf")
        service.down = True

        with caplog.at_level(logging.WARNING):
            assert oib_sync.backfill_legacy_marks() == 1

        assert corpus_store.get_mark("old.pdf") == corpus_store.FileMark(country_id="AT", released=True)
        assert "reaches the index with its next declaration" in caplog.text


class TestDeclareMark:
    def test_a_mark_reaches_the_declared_document_without_a_new_round(self, catalog, service):
        service.keep("a.pdf", b"alpha")
        oib_sync.sync()
        service.settle()
        round_before = _declared(service, "a.pdf").round
        corpus_store.set_mark("a.pdf", corpus_store.FileMark(country_id="AT", released=False))

        assert oib_sync.declare_mark("a.pdf") is True

        declared = _declared(service, "a.pdf")
        assert (declared.reading.facts.country, declared.reading.facts.released) == ("AT", False)
        assert declared.round == round_before

    def test_a_text_not_declared_yet_is_left_for_its_first_declaration(self, catalog, service):
        service.keep("a.pdf", b"alpha")

        assert oib_sync.declare_mark("a.pdf") is False
        assert oib_sync.declare_mark("unknown.pdf") is False
        assert service.declarations == []
