from __future__ import annotations

import argparse
import concurrent.futures as cf
import hashlib
import json
import logging
import os
import shutil
import sys
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from oib_retrieval import corpus

logger = logging.getLogger(__name__)

BASE_COLLECTION = "base_corpus"
PROJECT_COLLECTION = "proj_search_eval"
DEFAULT_HOME = Path(os.environ.get("SEARCH_EVAL_HOME", Path.home() / ".cache" / "archos-search-eval"))


@dataclass(frozen=True)
class CorpusFile:
    file: str
    sha256: str
    url: str | None
    shelf: str
    dev_chunks: int | None = None
    doc_class: str | None = None
    kind: str | None = None
    mark: dict[str, Any] | None = None
    display_title: str | None = None


def manifest_path() -> Path:
    return corpus.package_root() / "fixtures" / "search_eval" / "corpus.json"


def load_manifest(path: Path | None = None) -> list[CorpusFile]:
    payload = json.loads((path or manifest_path()).read_text(encoding="utf-8"))
    files = [
        CorpusFile(
            file=row["file"],
            sha256=row["sha256"],
            url=row.get("url"),
            shelf="base",
            dev_chunks=row.get("dev_chunks"),
            doc_class=row.get("doc_class"),
            mark=row.get("mark"),
            display_title=row.get("display_title"),
        )
        for row in payload["base"]
    ]
    files += [
        CorpusFile(file=row["file"], sha256=row["sha256"], url=row["url"], shelf="project", kind=row.get("kind"))
        for row in payload["project"]
    ]
    return files


def shelf_dir(home: Path, shelf: str) -> Path:
    return home / "files" / shelf


def environment(home: Path) -> dict[str, str]:
    return {
        "QDRANT_URL": os.environ.get("SEARCH_EVAL_QDRANT_URL", "http://127.0.0.1:56333"),
        "SUMMARY_DB": f"sqlite+aiosqlite:///{home / 'summaries.db'}",
    }


def apply_environment(home: Path) -> None:
    for key, value in environment(home).items():
        os.environ[key] = value
    os.environ.setdefault("VOCABULARY_PATH", str(corpus.repo_root() / "configs" / "norms" / "at" / "vocabulary.yml"))
    if not os.environ.get("OPENROUTER_API_KEY") and os.environ.get("OPENROUTER_KEY"):
        os.environ["OPENROUTER_API_KEY"] = os.environ["OPENROUTER_KEY"]


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch(home: Path, files: list[CorpusFile]) -> list[str]:
    problems: list[str] = []
    for item in files:
        target = shelf_dir(home, item.shelf) / item.file
        if target.exists() and sha256_of(target) == item.sha256:
            continue
        if item.url is None:
            problems.append(f"{item.file}: no public URL; left out")
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(item.url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=120) as response, target.open("wb") as out:
            shutil.copyfileobj(response, out)
        if sha256_of(target) != item.sha256:
            target.unlink()
            problems.append(f"{item.file}: {item.url} no longer serves the indexed bytes")
    return problems


def _local_corpus(directory: Path, names: set[str]) -> int:
    from agent import corpus_store

    prefix = "base-corpus/"

    def request_upload_url(name: str) -> tuple[str, str]:
        return name, prefix + name

    def put_object(name: str, data: bytes) -> None:
        if sha256_of(directory / name) != hashlib.sha256(data).hexdigest():
            raise corpus_store.CorpusStoreError(f"{name} in {directory} is not the file being stored")

    def delete_object(name: str) -> None:
        raise corpus_store.CorpusStoreError(f"the search eval never deletes from {directory}")

    def download_object(storage_key: str, out) -> None:
        with (directory / storage_key.removeprefix(prefix)).open("rb") as source:
            shutil.copyfileobj(source, out)

    corpus_store._request_upload_url = request_upload_url
    corpus_store._put_object = put_object
    corpus_store._delete_object = delete_object
    corpus_store._download_object = download_object
    stored = 0
    for name in sorted(names):
        path = directory / name
        if path.exists():
            corpus_store.put(name, path.read_bytes())
            stored += 1
    return stored


def ingest_base(home: Path, files: list[CorpusFile], workers: int) -> dict[str, Any]:
    from agent import corpus_store
    from agent import oib_sync

    names = {item.file for item in files if item.shelf == "base"}
    stored = _local_corpus(shelf_dir(home, "base"), names)
    pool = cf.ThreadPoolExecutor(workers, thread_name_prefix="ingest-base")
    futures: list[cf.Future] = []

    def enqueue(prepared) -> bool:
        futures.append(pool.submit(oib_sync._get_oib_ingestor().run_prepared, prepared))
        return True

    marks = {item.file: corpus_store.FileMark(**item.mark) for item in files if item.shelf == "base" and item.mark}
    remarked = 0
    for name, row in corpus_store.list_files().items():
        mark = marks.get(name)
        if mark is not None and corpus_store.get_mark(name) != mark:
            remarked += oib_sync.mark_for_reingest(name, mark)
        elif oib_sync.progress_of(row) == oib_sync.JobProgress.FAILED:
            oib_sync.mark_for_reingest(name)
    first = oib_sync.sync(enqueue=enqueue)
    failures = [str(f.exception()) for f in cf.as_completed(futures) if f.exception() is not None]
    settled = oib_sync.sync(enqueue=enqueue)
    return {
        "stored": stored,
        "remarked": remarked,
        "first": str(first),
        "settled": str(settled),
        "job_errors": failures,
        "described": describe_base(files),
    }


def describe_base(files: list[CorpusFile]) -> int:
    from agent.knowledge.factory import set_document_display_title
    from agent.knowledge.factory import set_document_doc_class

    changed = 0
    for item in files:
        if item.shelf != "base":
            continue
        if item.doc_class:
            changed += bool(set_document_doc_class(BASE_COLLECTION, item.file, item.doc_class))
        if item.display_title:
            changed += bool(set_document_display_title(BASE_COLLECTION, item.file, item.display_title))
    return changed


def ingest_project(home: Path, files: list[CorpusFile], workers: int) -> dict[str, Any]:
    from knowledge_layer.ingest import LlamaIndexIngestor  # noqa: F401 - registers the backend

    from agent.knowledge.factory import get_ingestor
    from agent.knowledge.schema import FileStatus

    ingestor = get_ingestor("llamaindex")
    if ingestor.get_collection(PROJECT_COLLECTION) is None:
        ingestor.create_collection(PROJECT_COLLECTION, description="Search eval project shelf")
    indexed = {
        info.file_name
        for info in ingestor.list_files(PROJECT_COLLECTION)
        if info.status == FileStatus.SUCCESS and info.chunk_count
    }
    todo = [item for item in files if item.shelf == "project" and item.file not in indexed]
    directory = shelf_dir(home, "project")

    def run(item: CorpusFile) -> None:
        prepared = ingestor.prepare_job(
            [str(directory / item.file)],
            PROJECT_COLLECTION,
            {"cleanup_files": False, "original_filenames": [item.file]},
        )
        ingestor.run_prepared(prepared)

    with cf.ThreadPoolExecutor(workers, thread_name_prefix="ingest-project") as pool:
        errors = [str(f.exception()) for f in [pool.submit(run, item) for item in todo] if f.exception()]
    return {"queued": len(todo), "job_errors": errors}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the search eval's fixed index with the Python pipeline")
    parser.add_argument("--home", type=Path, default=DEFAULT_HOME)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--fetch", action="store_true", help="download the manifest's PDFs, checked by sha256")
    parser.add_argument("--shelf", choices=["base", "project", "all"], default="all")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(threadName)s %(name)s %(message)s")
    for noisy in ("httpx", "httpcore", "urllib3", "agent.common.cost_tracking"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    home = args.home.resolve()
    home.mkdir(parents=True, exist_ok=True)
    apply_environment(home)
    files = load_manifest()
    if args.fetch:
        for problem in fetch(home, files):
            print("fetch:", problem, file=sys.stderr)
    started = time.monotonic()
    report: dict[str, Any] = {"home": str(home), **environment(home)}
    if args.shelf in ("base", "all"):
        report["base"] = ingest_base(home, files, args.workers)
    if args.shelf in ("project", "all"):
        report["project"] = ingest_project(home, files, args.workers)
    report["seconds"] = round(time.monotonic() - started, 1)
    print(json.dumps(report, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
