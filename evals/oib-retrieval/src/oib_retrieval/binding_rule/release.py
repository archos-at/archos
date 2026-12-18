from __future__ import annotations

import functools
import gzip
import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext

RELEASES = Path(__file__).resolve().parents[5] / "apps" / "workspace" / "config" / "knowledge-releases"
COUNTRY = "AT"


@dataclass(frozen=True)
class LawText:
    file_name: str
    edition: str
    doc_class: str


def _edition_id(key: str) -> str:
    return f"edition:{key}"


@functools.cache
def _bundle() -> tuple[dict[str, Any], dict[str, Any]]:
    manifest = json.loads((RELEASES / "manifest.json").read_text(encoding="utf-8"))
    entry = next(bundle for bundle in manifest["bundles"] if bundle["countryId"] == COUNTRY)
    with gzip.open(RELEASES / entry["file"]) as packed:
        return entry, json.load(packed)


def law_texts() -> list[LawText]:
    entry, release = _bundle()
    return [
        LawText(record["corpusFile"], record["editionKey"], entry["texts"][record["corpusFile"]]["docClass"])
        for record in release["records"]
        if record["type"] == "manifestation" and record["corpusFile"] in entry["texts"]
    ]


def _in_force(record: dict[str, Any], on: str) -> bool:
    return (record["validFrom"] or on) <= on < (record["validTo"] or "9999")


def binding_editions(territory: str, on: date) -> frozenset[str]:
    records = _bundle()[1]["records"]
    here = {record["key"] for record in records if record["type"] == "work" and territory in record["territoryIds"]}
    return frozenset(
        record["to"]["key"]
        for record in records
        if record["type"] == "relation"
        and record["relationType"] == "makes_binding"
        and record["from"]["key"] in here
        and _in_force(record, on.isoformat())
    )


def _works_interpreted() -> dict[str, str]:
    return {
        record["from"]["key"]: record["to"]["key"]
        for record in _bundle()[1]["records"]
        if record["type"] == "relation" and record["relationType"] == "interprets"
    }


def _editions() -> dict[str, dict[str, Any]]:
    return {record["key"]: record for record in _bundle()[1]["records"] if record["type"] == "edition"}


def _current_edition(work: str, issued: str) -> str | None:
    earlier = [
        edition for edition in _editions().values() if edition["workKey"] == work and edition["issuedOn"] <= issued
    ]
    return max(earlier, key=lambda edition: edition["issuedOn"])["key"] if earlier else None


def edition_roles(territory: str, on: date) -> dict[str, str]:
    binding = binding_editions(territory, on)
    interpreted = _works_interpreted()
    roles = dict.fromkeys(binding, "binding")
    for key, edition in _editions().items():
        work = interpreted.get(edition["workKey"])
        if work is None:
            roles.setdefault(key, "information")
        elif _current_edition(work, edition["issuedOn"]) in binding:
            roles[key] = "interpretation"
    return roles


def site_context(territory: str, on: date) -> KnowledgeContext:
    works = {key: edition["workKey"] for key, edition in _editions().items()}
    uses = tuple(
        EditionUse(work_id=f"work:{works[key]}", edition_id=_edition_id(key), role=role, via="territory")
        for key, role in sorted(edition_roles(territory, on).items())
    )
    return KnowledgeContext(gate="core", site_country=COUNTRY, retrieval_countries=frozenset({COUNTRY}), uses=uses)


def release_mark(text: LawText) -> dict[str, Any]:
    return {
        "country_id": COUNTRY,
        "knowledge_edition_id": _edition_id(text.edition),
        "licence_class": "public_open",
        "released": True,
    }


def unedited_mark() -> dict[str, Any]:
    return {"country_id": COUNTRY, "licence_class": "public_open", "released": True}
