from __future__ import annotations

import datetime as dt
import gzip
import io
import json
import re
from typing import Any

import pypdfium2
from law import RELEASES
from seed import App
from seed import Office
from seed import room_numbers
from seed import snag_plan

ESCAPE_ROUTE = re.compile(r"\n5\.1\.1 Von jeder Stelle jedes Raumes.*?(\d+) m Gehweglänge", re.DOTALL)
PAGE = 50
STYRIA = "AT-6"
SALZBURG = "AT-5"


def law_records(country: str = "at") -> tuple[list[dict[str, Any]], dict[str, Any]]:
    manifest = json.loads((RELEASES / "manifest.json").read_text(encoding="utf-8"))
    entry = next(bundle for bundle in manifest["bundles"] if bundle["countryId"].lower() == country)
    return json.loads(gzip.decompress((RELEASES / entry["file"]).read_bytes()))["records"], entry["texts"]


def binding_edition(records: list[dict[str, Any]], guideline: str, territory: str, day: str) -> dict[str, Any]:
    works = {record["key"] for record in records if record["type"] == "work" and territory in record["territoryIds"]}
    editions = {
        record["key"]: record for record in records if record["type"] == "edition" and record["workKey"] == guideline
    }
    binding = [
        record
        for record in records
        if record["type"] == "relation"
        and record["relationType"] == "makes_binding"
        and record["from"]["key"] in works
        and record["to"]["key"] in editions
        and (record["validFrom"] or "") <= day < (record["validTo"] or "9999")
    ]
    if len(binding) != 1:
        raise SystemExit(f"{guideline} in {territory}: {len(binding)} binding editions on {day}")
    return {
        "edition": editions[binding[0]["to"]["key"]],
        "provision": binding[0]["provision"],
        "since": binding[0]["validFrom"],
    }


def corpus_file(records: list[dict[str, Any]], texts: dict[str, Any], edition: str) -> str:
    return next(
        record["corpusFile"]
        for record in records
        if record["type"] == "manifestation" and record["editionKey"] == edition and record.get("corpusFile") in texts
    )


def escape_metres(pdf: bytes) -> int:
    document = pypdfium2.PdfDocument(io.BytesIO(pdf))
    text = "\n".join(page.get_textpage().get_text_range() for page in document)
    found = ESCAPE_ROUTE.search(text)
    if not found:
        raise SystemExit("Punkt 5.1.1 is not in the released text")
    return int(found.group(1))


def law_facts(app: App, day: str) -> dict[str, Any]:
    records, texts = law_records()
    fire = binding_edition(records, "oib-rl-2", STYRIA, day)
    energy = binding_edition(records, "oib-rl-6", SALZBURG, day)
    source = app.http.get(
        f"/api/knowledge-base/documents/{corpus_file(records, texts, fire['edition']['key'])}", follow_redirects=True
    )
    return {
        "escape_metres": escape_metres(source.raise_for_status().content),
        "rl2_graz_label": fire["edition"]["label"],
        "rl2_graz_provision": fire["provision"],
        "rl6_salzburg_label": energy["edition"]["label"],
        "rl6_salzburg_provision": energy["provision"],
        "rl6_salzburg_since": energy["since"],
    }


def planned_facts(office: Office) -> dict[str, Any]:
    snags = snag_plan(office["snags"])
    counted = {
        "bert_open": sum(snag["to"] == "bert" and not snag["resolved"] for snag in snags),
        "bert_resolved": sum(snag["to"] == "bert" and snag["resolved"] for snag in snags),
        "anna_open": sum(snag["to"] == "anna" and not snag["resolved"] for snag in snags),
    }
    sheets = office["room_sheets"]
    foundation = [
        index
        for index, page in enumerate(office["documents"]["soil_report"]["pages"], 1)
        if "Gründung" in page["title"]
    ]
    return {
        **counted,
        "room_total": len(room_numbers(sheets)),
        "room_missing": ", ".join(map(str, sheets["missing"])),
        "soil_page": foundation[0],
    }


def inbox(app: App) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    cursor = None
    while True:
        page = app.get("/api/inbox", limit=PAGE, cursor=cursor)
        items += page["items"]
        cursor = page.get("nextCursor")
        if not cursor:
            return items


def all_facts(app: App, office: Office) -> dict[str, Any]:
    day = dt.date.today().isoformat()
    return {**law_facts(app, day), **planned_facts(office), "inbox_total": len(inbox(app))}
