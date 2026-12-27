from __future__ import annotations

import gzip
import json
import os
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[3]
RELEASES = ROOT / "apps" / "workspace" / "config" / "knowledge-releases"
PATIENCE_SECONDS = 1800
PAUSE_SECONDS = 5


def released_texts(releases: Path = RELEASES) -> dict[str, dict[str, str]]:
    manifest = json.loads((releases / "manifest.json").read_text(encoding="utf-8"))
    marks: dict[str, dict[str, str]] = {}
    for entry in manifest["bundles"]:
        bundle = json.loads(gzip.decompress((releases / entry["file"]).read_bytes()))
        for record in bundle["records"]:
            if record["type"] == "manifestation" and record.get("corpusFile") in entry["texts"]:
                marks[record["corpusFile"]] = {
                    "country_id": entry["countryId"],
                    "edition_id": f"edition:{record['editionKey']}",
                }
    return marks


def index_as_released(backend: str, marks: dict[str, dict[str, str]]) -> None:
    waiting = dict(marks)
    deadline = time.monotonic() + PATIENCE_SECONDS
    headers = {"X-Internal-Token": os.environ["INTERNAL_API_TOKEN"]}
    with httpx.Client(base_url=backend, headers=headers, timeout=120, trust_env=False) as client:
        while waiting and time.monotonic() < deadline:
            time.sleep(PAUSE_SECONDS)
            answer = client.post("/v1/admin/oib/reingest", json={"file_names": sorted(waiting), "marks": waiting})
            for name in answer.raise_for_status().json()["queued"]:
                waiting.pop(name, None)
    if waiting:
        raise SystemExit(f"{len(waiting)} released texts never reached the corpus: {', '.join(sorted(waiting))}")


if __name__ == "__main__":
    index_as_released(f"http://127.0.0.1:{os.environ['LOCAL_STACK_API_PORT']}", released_texts())
