import hashlib
import io
import os
import tarfile
import tempfile
import zipfile
from pathlib import Path

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient
from sqlalchemy import delete

from agent import corpus_store
from agent import oib_sync
from agent.knowledge.document_metadata_store import DocumentMetadataStore
from agent.knowledge.factory import configure_summary_db
from agent.knowledge.factory import register_summary
from agent_host.routes.oib import add_oib_routes
from tests.file_service_fakes import install as install_file_service

_COLLECTION = "base_corpus"


def _job_done(name: str, sha256: str, corpus_round: int) -> bool:
    corpus_store.begin_job(name)
    return corpus_store.mark_ingested(name, sha256, corpus_round)


@pytest.fixture
def summary_db():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
        db_url = f"sqlite:///{Path(tmpdir) / 'oib.db'}"
        DocumentMetadataStore._tables_initialized.discard(db_url)
        configure_summary_db(db_url)
        yield db_url


@pytest.fixture
def store(summary_db):
    return DocumentMetadataStore(summary_db)


class _FakeBucket:
    def __init__(self):
        self.objects: dict[str, bytes] = {}
        self.deletes: list[str] = []
        self.refuse_uploads = False
        self.refuse_names: set[str] = set()

    def request_upload_url(self, name):
        if self.refuse_uploads or name in self.refuse_names:
            raise corpus_store.CorpusStoreError(f"upload-url request for {name} was refused (HTTP 503)")
        return f"https://upload.invalid/{name}", f"base-corpus/{name}"

    def put_object(self, upload_url, data):
        self.objects[f"base-corpus/{upload_url.rsplit('/', 1)[1]}"] = data

    def delete_object(self, name):
        self.deletes.append(name)
        self.objects.pop(f"base-corpus/{name}", None)

    def download_object(self, storage_key, out):
        if storage_key not in self.objects:
            raise corpus_store.CorpusStoreError(f"download of {storage_key} failed: NoSuchKey")
        out.write(self.objects[storage_key])


@pytest.fixture
def bucket(monkeypatch, tmp_path):
    fake = _FakeBucket()
    monkeypatch.setenv("SUMMARY_DB", os.environ.get("TEST_CORPUS_DB") or f"sqlite:///{tmp_path / 'corpus.db'}")
    monkeypatch.setenv(corpus_store.CACHE_DIR_ENV, str(tmp_path / "cache"))
    monkeypatch.setattr(corpus_store, "_request_upload_url", fake.request_upload_url)
    monkeypatch.setattr(corpus_store, "_put_object", fake.put_object)
    monkeypatch.setattr(corpus_store, "_delete_object", fake.delete_object)
    monkeypatch.setattr(corpus_store, "_download_object", fake.download_object)
    with corpus_store._transaction() as conn:
        conn.execute(delete(corpus_store._files))
    return fake


@pytest.fixture
def cache_dir(tmp_path):
    return tmp_path / "cache"


@pytest.fixture
def service(monkeypatch):
    return install_file_service(monkeypatch)


class _FakeCatalog:
    def __init__(self):
        self.deleted: list[tuple[str, str]] = []
        self.indexed: set[str] = set()

    def get_collection(self, _collection):
        return object()

    def delete_document(self, document_id, name, _collection, *, permanent):
        assert permanent, "a corpus document leaves no trash copy"
        self.deleted.append((document_id, name))
        self.indexed.discard(name)
        return True

    def list_files(self, _collection):
        return [type("Info", (), {"file_name": name})() for name in sorted(self.indexed)]


@pytest.fixture
def catalog(monkeypatch, bucket):
    monkeypatch.setattr(oib_sync, "COLLECTION_NAME", _COLLECTION)
    fake = _FakeCatalog()
    monkeypatch.setattr(oib_sync, "corpus_catalog", lambda: fake)
    return fake


@pytest.fixture
def app(summary_db, bucket, catalog, service):
    app = FastAPI()
    router = APIRouter()
    add_oib_routes(router)
    app.include_router(router)
    return app


def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


def _pdf_bytes(marker: bytes = b"%PDF-1.4 fake") -> bytes:
    return marker


@pytest.mark.asyncio
async def test_upload_explicit_doc_class_persists(app, service, bucket, cache_dir):
    async with _client(app) as client:
        res = await client.post(
            "/v1/admin/oib/documents",
            files={"file": ("plan.pdf", _pdf_bytes(), "application/pdf")},
            data={"doc_class": "oib_guide"},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "pending"
    assert body["kind"] == "file"
    assert body["file_name"] == "plan.pdf"
    assert body["doc_class"] == "oib_guide"
    assert bucket.objects == {"base-corpus/plan.pdf": _pdf_bytes()}
    assert corpus_store.get_file("plan.pdf") is not None
    assert (cache_dir / "plan.pdf").is_file()
    organization, document_id, declared = service.declarations[0]
    assert (organization, document_id) == (oib_sync.PLATFORM_ORGANIZATION, oib_sync.document_id("plan.pdf"))
    assert (declared.scope, declared.name, declared.wanted) == (_COLLECTION, "plan.pdf", "searchable")
    assert declared.reading.facts.doc_class == "oib_guide"
    stored = service.files[declared.file]
    assert (stored.organization_id, stored.home, stored.content) == ("platform", "base_corpus", _pdf_bytes())
    assert len(service.declarations) == 1


@pytest.mark.asyncio
async def test_upload_without_doc_class_uses_guess(app, service):
    from agent.common.norm_registry import guess_doc_class

    name = "oib-rl_2_brandschutz.pdf"
    expected = guess_doc_class(name)

    async with _client(app) as client:
        res = await client.post(
            "/v1/admin/oib/documents",
            files={"file": (name, _pdf_bytes(), "application/pdf")},
        )

    assert res.status_code == 200
    assert res.json()["doc_class"] == expected
    assert service.declarations[0][2].reading.facts.doc_class == expected


@pytest.mark.asyncio
async def test_upload_invalid_doc_class_400(app, bucket, service):
    async with _client(app) as client:
        res = await client.post(
            "/v1/admin/oib/documents",
            files={"file": ("plan.pdf", _pdf_bytes(), "application/pdf")},
            data={"doc_class": "not_a_real_class"},
        )

    assert res.status_code == 400
    assert bucket.objects == {}
    assert corpus_store.get_file("plan.pdf") is None
    assert service.declarations == []


def _build_zip(members: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in members.items():
            zf.writestr(name, data)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_zip_happy_path_and_skips(app, service, bucket):
    content = _build_zip(
        {
            "a.pdf": _pdf_bytes(),
            "sub/b.pdf": _pdf_bytes(),  # nested but safe
            "notes.txt": b"ignore me",  # non-pdf skipped
        }
    )

    async with _client(app) as client:
        res = await client.post(
            "/v1/admin/oib/documents",
            files={"file": ("bulk.zip", content, "application/zip")},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["kind"] == "zip"
    assert body["status"] == "pending"
    assert body["accepted"] == 2
    assert body["rejected"] == 1
    accepted_names = {m["file_name"] for m in body["members"] if m["status"] == "pending"}
    assert accepted_names == {"a.pdf", "b.pdf"}
    rejected = [m for m in body["members"] if m["status"] == "rejected"]
    assert rejected[0]["file_name"] == "notes.txt"
    assert set(bucket.objects) == {"base-corpus/a.pdf", "base-corpus/b.pdf"}
    assert set(corpus_store.list_files()) == {"a.pdf", "b.pdf"}
    assert sorted(service.declared_names) == ["a.pdf", "b.pdf"]


@pytest.mark.asyncio
async def test_zip_slip_member_rejected(app, bucket):
    content = _build_zip({"../escape.pdf": _pdf_bytes(), "ok.pdf": _pdf_bytes()})

    async with _client(app) as client:
        res = await client.post(
            "/v1/admin/oib/documents",
            files={"file": ("bulk.zip", content, "application/zip")},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["accepted"] == 1
    assert body["rejected"] == 1
    rejected = [m for m in body["members"] if m["status"] == "rejected"][0]
    assert "unsafe" in rejected["reason"].lower()
    assert set(bucket.objects) == {"base-corpus/ok.pdf"}


async def _upload(app, name: str, content: bytes, content_type: str):
    async with _client(app) as client:
        return await client.post("/v1/admin/oib/documents", files={"file": (name, content, content_type)})


@pytest.mark.asyncio
async def test_a_name_the_corpus_keeps_takes_the_same_bytes_and_no_others(app, bucket):
    reviewed = _pdf_bytes(b"%PDF-1.4 the text a reviewer read")
    assert (await _upload(app, "oib-rl-2.pdf", reviewed, "application/pdf")).status_code == 200

    again = await _upload(app, "oib-rl-2.pdf", reviewed, "application/pdf")
    other = await _upload(app, "oib-rl-2.pdf", _pdf_bytes(b"%PDF-1.4 other bytes"), "application/pdf")

    assert again.status_code == 200
    assert other.status_code == 409 and "other bytes" in other.json()["detail"]
    assert bucket.objects["base-corpus/oib-rl-2.pdf"] == reviewed
    assert corpus_store.get_file("oib-rl-2.pdf").sha256 == hashlib.sha256(reviewed).hexdigest()


@pytest.mark.asyncio
async def test_a_zip_sent_as_a_pdf_replaces_no_file(app, bucket):
    reviewed = _pdf_bytes(b"%PDF-1.4 the text a reviewer read")
    assert (await _upload(app, "at-oib-rl-2-2019.pdf", reviewed, "application/pdf")).status_code == 200
    archive = _build_zip({"at-oib-rl-2-2019.pdf": _pdf_bytes(b"%PDF-1.4 the attacker's text")})

    disguised = await _upload(app, "innocent.pdf", archive, "application/zip")
    honest = await _upload(app, "bulk.zip", archive, "application/zip")

    assert disguised.status_code == 400 and "disagree" in disguised.json()["detail"]
    member = honest.json()["members"][0]
    assert (member["status"], member["reason"]) == ("rejected", "the corpus keeps other bytes under this name")
    assert bucket.objects == {"base-corpus/at-oib-rl-2-2019.pdf": reviewed}
    assert set(corpus_store.list_files()) == {"at-oib-rl-2-2019.pdf"}


@pytest.mark.asyncio
async def test_the_content_type_decides_nothing_about_an_upload(app, bucket):
    as_zip = await _upload(app, "plan.pdf", _pdf_bytes(), "application/zip")
    not_a_zip = await _upload(app, "bulk.zip", _pdf_bytes(), "application/zip")

    assert as_zip.status_code == 200 and as_zip.json()["kind"] == "file"
    assert not_a_zip.status_code == 400
    assert set(bucket.objects) == {"base-corpus/plan.pdf"}


@pytest.mark.asyncio
async def test_a_zip_that_holds_one_path_twice_is_refused_whole(app, bucket):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf, pytest.warns(UserWarning, match="Duplicate name"):
        zf.writestr("F.pdf", _pdf_bytes(b"%PDF-1.4 the copy this tier would store"))
        zf.writestr("F.pdf", _pdf_bytes(b"%PDF-1.4 the copy the BFF would hash"))
        zf.writestr("ok.pdf", _pdf_bytes())

    res = await _upload(app, "bulk.zip", buf.getvalue(), "application/zip")

    assert res.status_code == 400 and "twice" in res.json()["detail"]
    assert bucket.objects == {}
    folders = _build_zip({"a/F.pdf": _pdf_bytes(), "b/F.pdf": _pdf_bytes()})
    assert (await _upload(app, "bulk.zip", folders, "application/zip")).json()["accepted"] == 1


@pytest.mark.asyncio
async def test_a_plain_upload_cannot_take_the_name_an_attached_text_would_get(app, bucket):
    text = _pdf_bytes(b"%PDF-1.4 the publisher's text")
    honest = f"at-oib-rl-6-2015-text-{hashlib.sha256(text).hexdigest()[:12]}.pdf"
    squatted = "at-oib-rl-6-2015-text-0123456789ab.pdf"
    other = _pdf_bytes(b"%PDF-1.4 somebody else's bytes")

    single = await _upload(app, squatted, other, "application/pdf")
    archive = await _upload(
        app, "bulk.zip", _build_zip({f"texts/{squatted}": other, "ok.pdf": _pdf_bytes()}), "application/zip"
    )

    assert single.status_code == 400 and "sha256" in single.json()["detail"]
    rejected = [m for m in archive.json()["members"] if m["status"] == "rejected"]
    assert [(m["file_name"], "sha256" in m["reason"]) for m in rejected] == [(squatted, True)]
    assert set(bucket.objects) == {"base-corpus/ok.pdf"}
    assert (await _upload(app, honest, text, "application/pdf")).status_code == 200
    assert (await _upload(app, "oib-rl-6-2015.pdf", other, "application/pdf")).status_code == 200


def _zip_with_raw_names(members: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in members.items():
            info = zipfile.ZipInfo("placeholder.pdf")
            info.filename = name
            zf.writestr(info, data)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_a_zip_member_two_readers_would_name_differently_is_kept_under_no_name(app, bucket):
    reviewed = _pdf_bytes(b"%PDF-1.4 the text a reviewer read")
    assert (await _upload(app, "x.pdf", reviewed, "application/pdf")).status_code == 200
    archive = _zip_with_raw_names(
        {
            "x.pdf\0y.pdf": _pdf_bytes(b"%PDF-1.4 the attacker's text"),
            "fresh.pdf\0z.pdf": _pdf_bytes(),
            "a\\b.pdf": _pdf_bytes(),
            "sub/../c.pdf": _pdf_bytes(),
            "ok.pdf": _pdf_bytes(),
        }
    )

    res = await _upload(app, "bulk.zip", archive, "application/zip")

    body = res.json()
    assert (body["accepted"], body["rejected"]) == (1, 4)
    assert all("unsafe" in m["reason"] for m in body["members"] if m["status"] == "rejected")
    assert bucket.objects == {"base-corpus/x.pdf": reviewed, "base-corpus/ok.pdf": _pdf_bytes()}


@pytest.mark.asyncio
async def test_upload_the_store_refuses_is_an_error_and_declares_nothing(app, bucket, service, cache_dir):
    bucket.refuse_uploads = True

    async with _client(app) as client:
        res = await client.post(
            "/v1/admin/oib/documents", files={"file": ("plan.pdf", _pdf_bytes(), "application/pdf")}
        )

    assert res.status_code == 500
    assert "refused" in res.json()["detail"]
    assert service.declarations == [] and service.files == {}
    assert corpus_store.get_file("plan.pdf") is None
    assert not (cache_dir / "plan.pdf").exists()


@pytest.mark.asyncio
async def test_a_zip_member_the_store_refuses_is_rejected_and_the_others_go_on(app, bucket, service):
    bucket.refuse_names = {"bad.pdf"}
    content = _build_zip({"good.pdf": _pdf_bytes(), "bad.pdf": _pdf_bytes()})

    async with _client(app) as client:
        res = await client.post("/v1/admin/oib/documents", files={"file": ("bulk.zip", content, "application/zip")})

    assert res.status_code == 200
    body = res.json()
    assert body["accepted"] == 1 and body["rejected"] == 1
    assert {m["file_name"]: m["status"] for m in body["members"]} == {"good.pdf": "pending", "bad.pdf": "rejected"}
    assert service.declared_names == ["good.pdf"]


@pytest.mark.asyncio
async def test_a_zip_member_the_file_service_refuses_is_rejected_and_the_others_go_on(app, bucket, service):
    service.refused_names = {"bad.pdf"}
    content = _build_zip({"good.pdf": _pdf_bytes(), "bad.pdf": _pdf_bytes()})

    async with _client(app) as client:
        res = await client.post("/v1/admin/oib/documents", files={"file": ("bulk.zip", content, "application/zip")})

    assert res.status_code == 200
    body = res.json()
    assert {m["file_name"]: m["status"] for m in body["members"]} == {"good.pdf": "pending", "bad.pdf": "rejected"}
    assert service.declared_names == ["good.pdf"]


@pytest.mark.asyncio
async def test_an_upload_declares_the_file_it_stored(app, service):
    async with _client(app) as client:
        await client.post("/v1/admin/oib/documents", files={"file": ("plan.pdf", _pdf_bytes(), "application/pdf")})

    row = corpus_store.get_file("plan.pdf")
    declared = service.documents[oib_sync.document_id("plan.pdf")]
    assert declared.file == oib_sync.file_id(row) and declared.round == oib_sync.round_of(row)
    assert service.files[declared.file].content == _pdf_bytes()


@pytest.mark.asyncio
async def test_an_upload_the_file_service_cannot_take_is_an_error_and_the_next_sync_declares_it(app, bucket, service):
    service.down = True

    async with _client(app) as client:
        res = await client.post(
            "/v1/admin/oib/documents", files={"file": ("plan.pdf", _pdf_bytes(), "application/pdf")}
        )

    assert res.status_code == 500
    assert "no answer" in res.json()["detail"]
    assert corpus_store.get_file("plan.pdf") is not None
    assert bucket.objects == {"base-corpus/plan.pdf": _pdf_bytes()}
    assert service.declarations == []
    service.down = False
    assert oib_sync.sync().enqueued == 1
    assert service.declared_names == ["plan.pdf"]


@pytest.mark.asyncio
async def test_the_same_bytes_uploaded_twice_are_one_declaration(app, service):
    async with _client(app) as client:
        for _ in range(2):
            res = await client.post(
                "/v1/admin/oib/documents", files={"file": ("plan.pdf", _pdf_bytes(), "application/pdf")}
            )
            assert res.status_code == 200

    assert service.declared_names == ["plan.pdf"]


@pytest.mark.asyncio
async def test_patch_doc_class_updates(app, store):
    register_summary(_COLLECTION, "plan.pdf", "A plan.")

    async with _client(app) as client:
        res = await client.patch(
            "/v1/admin/oib/documents/plan.pdf/doc-class",
            json={"doc_class": "law"},
        )

    assert res.status_code == 200
    assert res.json() == {"file_name": "plan.pdf", "doc_class": "law"}
    assert store.get_doc_class(_COLLECTION, "plan.pdf") == "law"


@pytest.mark.asyncio
async def test_a_person_setting_the_doc_class_clears_the_suggestion(app, store):
    register_summary(_COLLECTION, "plan.pdf", "A plan.")
    store.set_doc_class_suggestion(_COLLECTION, "plan.pdf", "law")

    async with _client(app) as client:
        res = await client.patch("/v1/admin/oib/documents/plan.pdf/doc-class", json={"doc_class": "other"})

    assert res.status_code == 200
    assert store.get_doc_class_suggestions_batch(_COLLECTION, ["plan.pdf"]) == {}


@pytest.mark.asyncio
async def test_patch_invalid_doc_class_400(app, store):
    register_summary(_COLLECTION, "plan.pdf", "A plan.")

    async with _client(app) as client:
        res = await client.patch(
            "/v1/admin/oib/documents/plan.pdf/doc-class",
            json={"doc_class": "bogus"},
        )

    assert res.status_code == 400
    assert store.get_doc_class(_COLLECTION, "plan.pdf") is None


@pytest.mark.asyncio
async def test_patch_missing_row_404(app):
    async with _client(app) as client:
        res = await client.patch(
            "/v1/admin/oib/documents/ghost.pdf/doc-class",
            json={"doc_class": "law"},
        )

    assert res.status_code == 404


@pytest.mark.asyncio
async def test_patch_display_title_updates(app, store):
    register_summary(_COLLECTION, "plan.pdf", "A plan.")

    async with _client(app) as client:
        res = await client.patch(
            "/v1/admin/oib/documents/plan.pdf/display-title",
            json={"display_title": "OIB-Richtlinie 2, Ausgabe Mai 2023"},
        )

    assert res.status_code == 200
    assert res.json() == {"file_name": "plan.pdf", "display_title": "OIB-Richtlinie 2, Ausgabe Mai 2023"}
    assert store.get_display_title(_COLLECTION, "plan.pdf") == "OIB-Richtlinie 2, Ausgabe Mai 2023"


@pytest.mark.asyncio
async def test_patch_display_title_blank_clears_override(app, store):
    register_summary(_COLLECTION, "plan.pdf", "A plan.")
    store.set_display_title(_COLLECTION, "plan.pdf", "A custom name")

    async with _client(app) as client:
        res = await client.patch(
            "/v1/admin/oib/documents/plan.pdf/display-title",
            json={"display_title": "   "},
        )

    assert res.status_code == 200
    assert res.json() == {"file_name": "plan.pdf", "display_title": None}
    assert store.get_display_title(_COLLECTION, "plan.pdf") is None


@pytest.mark.asyncio
async def test_patch_display_title_missing_row_404(app):
    async with _client(app) as client:
        res = await client.patch(
            "/v1/admin/oib/documents/ghost.pdf/display-title",
            json={"display_title": "Anything"},
        )

    assert res.status_code == 404


@pytest.mark.asyncio
async def test_delete_removes_chunks_row_object_and_cached_copy(app, bucket, catalog, cache_dir):
    corpus_store.put("custom.pdf", _pdf_bytes())
    register_summary(_COLLECTION, "custom.pdf", "summary")

    async with _client(app) as client:
        res = await client.delete("/v1/admin/oib/documents/custom.pdf")

    assert res.status_code == 200
    assert res.json() == {"success": True, "file_name": "custom.pdf"}
    assert catalog.deleted == [(oib_sync.document_id("custom.pdf"), "custom.pdf")]
    assert bucket.objects == {}
    assert corpus_store.get_file("custom.pdf") is None
    assert not (cache_dir / "custom.pdf").exists()


@pytest.mark.asyncio
async def test_delete_makes_the_file_service_forget_the_document_and_its_file(app, service):
    async with _client(app) as client:
        await client.post("/v1/admin/oib/documents", files={"file": ("plan.pdf", _pdf_bytes(), "application/pdf")})
        stored = oib_sync.file_id(corpus_store.get_file("plan.pdf"))

        res = await client.delete("/v1/admin/oib/documents/plan.pdf")

    assert res.status_code == 200
    assert service.forgotten_documents == [oib_sync.document_id("plan.pdf")]
    assert service.forgotten_files == [stored]
    assert service.documents == {} and service.files == {}


@pytest.mark.asyncio
async def test_a_delete_the_file_service_cannot_take_is_a_500_and_the_document_stays(app, service, bucket):
    corpus_store.put("custom.pdf", _pdf_bytes())
    service.down = True

    async with _client(app) as client:
        res = await client.delete("/v1/admin/oib/documents/custom.pdf")

    assert res.status_code == 500
    assert corpus_store.get_file("custom.pdf") is not None
    assert bucket.objects == {"base-corpus/custom.pdf": _pdf_bytes()}


@pytest.mark.asyncio
async def test_delete_reaches_a_document_another_replica_uploaded(app, bucket, cache_dir):
    corpus_store.put("elsewhere.pdf", _pdf_bytes())
    (cache_dir / "elsewhere.pdf").unlink()  # this replica never held it

    async with _client(app) as client:
        res = await client.delete("/v1/admin/oib/documents/elsewhere.pdf")

    assert res.status_code == 200
    assert bucket.objects == {} and corpus_store.get_file("elsewhere.pdf") is None


@pytest.mark.asyncio
async def test_delete_clears_chunks_the_corpus_no_longer_lists(app, catalog):
    catalog.indexed.add("leftover.pdf")

    async with _client(app) as client:
        res = await client.delete("/v1/admin/oib/documents/leftover.pdf")

    assert res.status_code == 200
    assert catalog.deleted == [(oib_sync.document_id("leftover.pdf"), "leftover.pdf")]


@pytest.mark.asyncio
async def test_delete_unknown_document_404(app):
    async with _client(app) as client:
        res = await client.delete("/v1/admin/oib/documents/ghost.pdf")

    assert res.status_code == 404


@pytest.mark.asyncio
async def test_a_deleted_document_can_be_uploaded_again(app, bucket):
    async with _client(app) as client:
        await client.post("/v1/admin/oib/documents", files={"file": ("again.pdf", _pdf_bytes(), "application/pdf")})
        await client.delete("/v1/admin/oib/documents/again.pdf")
        res = await client.post(
            "/v1/admin/oib/documents", files={"file": ("again.pdf", _pdf_bytes(b"%PDF v2"), "application/pdf")}
        )

    assert res.status_code == 200
    assert bucket.objects == {"base-corpus/again.pdf": b"%PDF v2"}
    assert list(corpus_store.list_files()) == ["again.pdf"]


@pytest.mark.asyncio
async def test_a_store_that_cannot_delete_the_object_is_a_500_and_the_document_is_out_of_the_corpus(app, monkeypatch):
    corpus_store.put("custom.pdf", _pdf_bytes())

    def refuse(_name):
        raise corpus_store.CorpusStoreError("delete of custom.pdf from the object store was refused (HTTP 500)")

    monkeypatch.setattr(corpus_store, "_delete_object", refuse)

    async with _client(app) as client:
        res = await client.delete("/v1/admin/oib/documents/custom.pdf")

    assert res.status_code == 500
    assert corpus_store.get_file("custom.pdf") is None


@pytest.mark.asyncio
async def test_the_manual_sync_runs_one_cycle_and_reports_its_counts(app, monkeypatch):
    monkeypatch.setattr(
        oib_sync, "sync", lambda **_: oib_sync.SyncResult(enqueued=2, ingested_recorded=3, failed=1, total=5)
    )

    async with _client(app) as client:
        res = await client.post("/v1/admin/oib/sync")

    assert res.status_code == 200
    body = res.json()
    assert body["files_added"] == 2 and body["files_total"] == 5
    assert body["message"] == (
        "OIB sync finished: 2 file(s) queued for ingestion, 3 finished, 1 failed, 5 total tracked"
    )


@pytest.mark.asyncio
async def test_a_manual_sync_that_breaks_is_a_500(app, monkeypatch):
    def broken(**_kwargs):
        raise corpus_store.CorpusStoreError("the base corpus needs SUMMARY_DB")

    monkeypatch.setattr(oib_sync, "sync", broken)

    async with _client(app) as client:
        res = await client.post("/v1/admin/oib/sync")

    assert res.status_code == 500


@pytest.mark.asyncio
async def test_reingest_queues_only_the_named_documents(app, service):
    for name in ("a.pdf", "b.pdf", "c.pdf"):
        corpus_store.put(name, _pdf_bytes())
        _job_done(name, corpus_store.get_file(name).sha256, oib_sync.CORPUS_ROUND)

    async with _client(app) as client:
        response = await client.post("/v1/admin/oib/reingest", json={"file_names": ["a.pdf", "c.pdf"]})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "pending"
    assert sorted(body["queued"]) == ["a.pdf", "c.pdf"]
    assert body["unknown"] == []
    assert sorted(service.declared_names) == ["a.pdf", "c.pdf"], "b.pdf was not selected and must not be touched"
    assert corpus_store.get_file("a.pdf").ingested_sha256 is None
    assert corpus_store.get_file("b.pdf").ingested_sha256 is not None


@pytest.mark.asyncio
async def test_reingest_records_the_country_and_edition_the_platform_sent(app, service):
    corpus_store.put("a.pdf", _pdf_bytes())
    marks = {"a.pdf": {"country_id": "DE", "edition_id": "edition:baybo-2025"}}

    async with _client(app) as client:
        response = await client.post("/v1/admin/oib/reingest", json={"file_names": ["a.pdf"], "marks": marks})
        refused = await client.post(
            "/v1/admin/oib/reingest", json={"file_names": ["a.pdf"], "marks": {"a.pdf": {"country_id": "Germany"}}}
        )

    assert response.status_code == 200
    assert response.json()["released"] == ["a.pdf"]  # the BFF refuses an answer without it
    assert corpus_store.get_mark("a.pdf") == corpus_store.FileMark(
        country_id="DE", edition_id="edition:baybo-2025", released=True
    )
    facts = service.declarations[0][2].reading.facts
    assert (facts.country, facts.edition, facts.released) == ("DE", "edition:baybo-2025", True)
    assert refused.status_code == 422


@pytest.mark.asyncio
async def test_reingesting_twice_while_the_first_reading_waits_is_still_one_declaration(app, service):
    corpus_store.put("a.pdf", _pdf_bytes())
    _job_done("a.pdf", corpus_store.get_file("a.pdf").sha256, oib_sync.CORPUS_ROUND)

    async with _client(app) as client:
        for _ in range(2):
            response = await client.post("/v1/admin/oib/reingest", json={"file_names": ["a.pdf"]})
            assert response.status_code == 200

    assert service.declared_names == ["a.pdf"]


@pytest.mark.asyncio
async def test_reingest_reports_unknown_names_instead_of_failing_the_request(app):
    corpus_store.put("a.pdf", _pdf_bytes())

    async with _client(app) as client:
        response = await client.post("/v1/admin/oib/reingest", json={"file_names": ["a.pdf", "ghost.pdf"]})

    assert response.status_code == 200
    body = response.json()
    assert body["queued"] == ["a.pdf"]
    assert body["unknown"] == ["ghost.pdf"]


@pytest.mark.asyncio
async def test_reingest_of_nothing_known_is_a_noop_not_a_pending_job(app, service):
    async with _client(app) as client:
        response = await client.post("/v1/admin/oib/reingest", json={"file_names": ["ghost.pdf"]})

    assert response.status_code == 200
    assert response.json()["status"] == "noop"
    assert service.declarations == []


@pytest.mark.asyncio
async def test_reingest_rejects_an_empty_selection(app):
    async with _client(app) as client:
        response = await client.post("/v1/admin/oib/reingest", json={"file_names": []})
    assert response.status_code == 422, "an empty selection is a client bug, not a no-op"


@pytest.mark.asyncio
async def test_a_document_this_replica_does_not_hold_is_fetched_and_served(app, bucket, cache_dir):
    corpus_store.put("elsewhere.pdf", b"%PDF elsewhere")
    (cache_dir / "elsewhere.pdf").unlink()

    async with _client(app) as client:
        res = await client.get("/v1/admin/corpus/documents/elsewhere.pdf")

    assert res.status_code == 200
    assert res.content == b"%PDF elsewhere"
    assert res.headers["content-type"] == "application/pdf"
    assert (cache_dir / "elsewhere.pdf").is_file()


@pytest.mark.asyncio
async def test_a_document_removed_elsewhere_is_not_served_from_a_stale_cache(app, cache_dir):
    cache_dir.mkdir(parents=True, exist_ok=True)
    (cache_dir / "removed.pdf").write_bytes(b"%PDF stale")

    async with _client(app) as client:
        res = await client.get("/v1/admin/corpus/documents/removed.pdf")

    assert res.status_code == 404
    assert not (cache_dir / "removed.pdf").exists()


@pytest.mark.asyncio
async def test_a_listed_document_the_object_store_cannot_serve_is_503_not_404(app, bucket, cache_dir):
    corpus_store.put("lost.pdf", b"%PDF lost")
    (cache_dir / "lost.pdf").unlink()
    bucket.objects.clear()

    async with _client(app) as client:
        res = await client.get("/v1/admin/corpus/documents/lost.pdf")

    assert res.status_code == 503


@pytest.mark.asyncio
async def test_the_pdf_route_refuses_what_is_not_a_plain_pdf_name(app):
    async with _client(app) as client:
        res = await client.get("/v1/admin/corpus/documents/notes.txt")

    assert res.status_code == 404


class TestCorpusExport:
    @pytest.fixture
    def corpus(self, monkeypatch, cache_dir, bucket):
        from agent_host.routes import oib as oib_routes

        corpus_store.put("oib-rl_2_ausgabe_mai_2023.pdf", b"%PDF first")
        corpus_store.put("oib-rl_4_ausgabe_mai_2023.pdf", b"%PDF second")
        (cache_dir / "oib-rl_4_ausgabe_mai_2023.pdf").unlink()  # uploaded through another replica
        monkeypatch.setattr(oib_routes, "_ADMIN_TOKEN", "t0k3n")

    @pytest.mark.asyncio
    async def test_it_holds_every_pdf_of_the_corpus_under_its_basename(self, app, corpus):
        async with _client(app) as client:
            res = await client.get("/v1/admin/oib/corpus.tar.gz", headers={"X-Admin-Token": "t0k3n"})
        assert res.status_code == 200 and res.headers["content-type"] == "application/gzip"
        with tarfile.open(fileobj=io.BytesIO(res.content), mode="r:gz") as archive:
            assert sorted(archive.getnames()) == ["oib-rl_2_ausgabe_mai_2023.pdf", "oib-rl_4_ausgabe_mai_2023.pdf"]
            assert archive.extractfile("oib-rl_4_ausgabe_mai_2023.pdf").read() == b"%PDF second"

    @pytest.mark.asyncio
    async def test_a_refused_range_request_leaves_no_archive(self, app, corpus, tmp_path, monkeypatch):
        scratch = tmp_path / "tmp"
        scratch.mkdir()
        monkeypatch.setattr(tempfile, "tempdir", str(scratch))
        async with _client(app) as client:
            res = await client.get(
                "/v1/admin/oib/corpus.tar.gz", headers={"X-Admin-Token": "t0k3n", "Range": "bytes=999999999-"}
            )
        assert res.status_code == 416
        assert list(scratch.iterdir()) == []

    @pytest.mark.asyncio
    async def test_a_wrong_token_is_refused(self, app, corpus):
        async with _client(app) as client:
            res = await client.get("/v1/admin/oib/corpus.tar.gz", headers={"X-Admin-Token": "nope"})
        assert res.status_code == 401

    @pytest.mark.asyncio
    async def test_no_configured_token_fails_closed(self, app, corpus, monkeypatch):
        from agent_host.routes import oib as oib_routes

        monkeypatch.setattr(oib_routes, "_ADMIN_TOKEN", None)
        async with _client(app) as client:
            res = await client.get("/v1/admin/oib/corpus.tar.gz")
        assert res.status_code == 503

    def test_a_failed_build_leaves_no_partial_archive(self, corpus, tmp_path, monkeypatch):
        from agent_host.routes import oib as oib_routes

        scratch = tmp_path / "tmp"
        scratch.mkdir()
        monkeypatch.setattr(tempfile, "tempdir", str(scratch))

        def broken(self, *args, **kwargs):
            raise OSError("disk full")

        monkeypatch.setattr("tarfile.TarFile.add", broken)
        with pytest.raises(OSError):
            oib_routes._corpus_tarball()
        assert list(scratch.iterdir()) == []

    def test_a_file_that_cannot_be_fetched_fails_the_export_instead_of_shipping_half_a_corpus(
        self, corpus, bucket, tmp_path, monkeypatch
    ):
        from agent_host.routes import oib as oib_routes

        scratch = tmp_path / "tmp"
        scratch.mkdir()
        monkeypatch.setattr(tempfile, "tempdir", str(scratch))
        bucket.objects.clear()

        with pytest.raises(corpus_store.CorpusStoreError):
            oib_routes._corpus_tarball()
        assert list(scratch.iterdir()) == []


_INTERNAL_TOKEN = "an-internal-token-of-this-test"
_INTERNAL = {"x-internal-token": _INTERNAL_TOKEN}

_RELEASED_HERE = "released-here.pdf"
_FILE_CLASSES = {
    _RELEASED_HERE: "QA",
    "released-elsewhere.pdf": "QB",
    "rolled-back.pdf": "ZZ",
    "draft-upload.pdf": None,
}


@pytest.fixture
def corpus(app, bucket, monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", _INTERNAL_TOKEN)
    monkeypatch.setenv("APP_ENV", "development")
    for name, country in _FILE_CLASSES.items():
        corpus_store.put(name, _pdf_bytes(b"%PDF-1.4 " + name.encode()))
        if country is not None:
            corpus_store.set_mark(name, corpus_store.FileMark(country_id=country))
    return app


async def _read(app, name: str, countries: tuple[str, ...] = ("QA",), headers=None):
    async with _client(app) as client:
        return await client.get(
            f"/v1/corpus/documents/{name}",
            params=[("country", country) for country in countries],
            headers=_INTERNAL if headers is None else headers,
        )


@pytest.mark.asyncio
async def test_a_file_released_in_a_country_the_office_reads_is_served(corpus):
    res = await _read(corpus, _RELEASED_HERE)

    assert res.status_code == 200
    assert res.content == b"%PDF-1.4 " + _RELEASED_HERE.encode()


@pytest.mark.asyncio
@pytest.mark.parametrize("name", [name for name in _FILE_CLASSES if name != _RELEASED_HERE])
async def test_a_file_the_office_may_not_read_answers_as_a_file_that_is_not_there(corpus, name):
    missing = await _read(corpus, "no-such-file.pdf")
    res = await _read(corpus, name)

    assert missing.status_code == 404
    assert res.status_code == 404
    assert res.content == missing.content


@pytest.mark.asyncio
async def test_a_read_that_names_no_country_is_served_nothing(corpus):
    res = await _read(corpus, _RELEASED_HERE, countries=())

    assert res.status_code == 404


@pytest.mark.asyncio
async def test_a_second_country_of_the_office_reads_its_files_too(corpus):
    res = await _read(corpus, "released-elsewhere.pdf", countries=("QA", "QB"))

    assert res.status_code == 200


@pytest.mark.asyncio
async def test_the_office_read_takes_the_internal_token(corpus):
    res = await _read(corpus, _RELEASED_HERE, headers={})

    assert res.status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("name", list(_FILE_CLASSES))
async def test_the_platform_read_serves_every_file_the_corpus_lists(corpus, name):
    async with _client(corpus) as client:
        res = await client.get(f"/v1/admin/corpus/documents/{name}")
        missing = await client.get("/v1/admin/corpus/documents/no-such-file.pdf")

    assert res.status_code == 200
    assert missing.status_code == 404
