from __future__ import annotations

import os
from pathlib import Path

from sqlalchemy import delete

from agent import corpus_store


class FakeBucket:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.uploads: list[str] = []
        self.deletes: list[str] = []
        self.downloads: list[str] = []
        self.refuse_uploads = False

    def request_upload_url(self, name: str) -> tuple[str, str]:
        if self.refuse_uploads:
            raise corpus_store.CorpusStoreError(f"upload-url request for {name} was refused (HTTP 503)")
        self.uploads.append(name)
        return f"https://upload.invalid/{name}", f"base-corpus/{name}"

    def put_object(self, upload_url: str, data: bytes) -> None:
        self.objects[f"base-corpus/{upload_url.rsplit('/', 1)[1]}"] = data

    def delete_object(self, name: str) -> None:
        self.deletes.append(name)
        self.objects.pop(f"base-corpus/{name}", None)

    def download_object(self, storage_key: str, out) -> None:
        self.downloads.append(storage_key)
        if storage_key not in self.objects:
            raise corpus_store.CorpusStoreError(f"download of {storage_key} failed: NoSuchKey")
        out.write(self.objects[storage_key])


def install(monkeypatch, tmp_path: Path) -> FakeBucket:
    bucket = FakeBucket()
    monkeypatch.setenv("SUMMARY_DB", os.environ.get("TEST_CORPUS_DB") or f"sqlite:///{tmp_path / 'corpus.db'}")
    monkeypatch.setenv(corpus_store.CACHE_DIR_ENV, str(tmp_path / "cache"))
    monkeypatch.setattr(corpus_store, "_request_upload_url", bucket.request_upload_url)
    monkeypatch.setattr(corpus_store, "_put_object", bucket.put_object)
    monkeypatch.setattr(corpus_store, "_delete_object", bucket.delete_object)
    monkeypatch.setattr(corpus_store, "_download_object", bucket.download_object)
    with corpus_store._transaction() as conn:
        conn.execute(delete(corpus_store._files))
    return bucket
