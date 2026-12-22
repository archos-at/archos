#!/usr/bin/env python3

from __future__ import annotations

import json
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
PACKS = ROOT / "configs" / "knowledge-packs"
DATA = ROOT / "apps" / "website" / "src" / "data"

MONTHS = (
    "Januar",
    "Februar",
    "März",
    "April",
    "Mai",
    "Juni",
    "Juli",
    "August",
    "September",
    "Oktober",
    "November",
    "Dezember",
)
TRANSLITERATION = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})
READ_ON = re.compile(r"\bread (\d{4}-\d{2}-\d{2})\b")

Record = dict[str, Any]


def pack_records(folder: Path = PACKS) -> list[Record]:
    packs = [json.loads(path.read_text(encoding="utf-8")) for path in sorted(folder.glob("*.json"))]
    return [record for pack in packs for record in pack.get("records", [])]


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower().translate(TRANSLITERATION)).strip("-")


def issue_month(label: str) -> str:
    month, year = label.split()[-2:]
    return f"{year}-{MONTHS.index(month) + 1:02d}"


def building_class(records: list[Record]) -> Record:
    tables = [r for r in records if r["type"] == "ruleset" and r["values"].get("purpose") == "classification"]
    if len(tables) != 1:
        raise ValueError(f"the calculator page shows one classification table, the packs hold {len(tables)}")
    values = tables[0]["values"]
    payload = values["body"]["payload"]
    return {
        "source": tables[0]["key"],
        "validFrom": values["validFrom"],
        **{part: payload[part] for part in ("inputs", "rows", "otherwise", "examples")},
    }


def _source(relation: Record) -> str | None:
    return next((citation["url"] for citation in relation["citations"] if citation.get("url")), None)


def _row(relation: Record, editions: dict[str, Record]) -> Record:
    edition = editions[relation["to"]["key"]]
    return {
        "guideline": edition["workKey"],
        "edition": issue_month(edition["label"]),
        "validFrom": relation["validFrom"],
        "validTo": relation["validTo"],
        "provision": relation["provision"],
        "url": _source(relation),
    }


def guideline_editions(records: list[Record]) -> Record:
    works = {r["key"]: r for r in records if r["type"] == "work"}
    editions = {r["key"]: r for r in records if r["type"] == "edition"}
    names = {r["id"]: r["name"] for r in records if r["type"] == "territory"}
    relations = [r for r in records if r["type"] == "relation" and r["to"]["key"] in editions]

    def rows(territory: str, kind: str) -> list[Record]:
        found = [
            _row(r, editions)
            for r in relations
            if r["relationType"] == kind and works[r["from"]["key"]]["territoryIds"][0] == territory
        ]
        periods = {(row["guideline"], row["edition"], row["validFrom"]): row for row in found}
        return sorted(periods.values(), key=lambda row: (row["guideline"], row["validFrom"]))

    binding = [r for r in relations if r["relationType"] == "makes_binding"]
    territories = sorted({works[r["from"]["key"]]["territoryIds"][0] for r in binding}, key=lambda t: names[t])
    guidelines = sorted({editions[r["to"]["key"]]["workKey"] for r in binding})
    read = [found for r in binding for c in r["citations"] for found in READ_ON.findall(c.get("note") or "")]
    return {
        "checkedOn": max(read),
        "guidelines": [{"key": key, "title": works[key]["title"]} for key in guidelines],
        "territories": [
            {
                "slug": slug(names[territory]),
                "name": names[territory],
                "bindings": rows(territory, "makes_binding"),
                "deviations": rows(territory, "deviates_from"),
            }
            for territory in territories
        ],
    }


FILES: dict[str, Callable[[list[Record]], Record]] = {
    "building-class.json": building_class,
    "guideline-editions.json": guideline_editions,
}


def render(build: Callable[[list[Record]], Record], records: list[Record]) -> str:
    return json.dumps(build(records), ensure_ascii=False, indent=2) + "\n"


def main() -> None:
    records = pack_records()
    DATA.mkdir(parents=True, exist_ok=True)
    for name, build in FILES.items():
        (DATA / name).write_text(render(build, records), encoding="utf-8")


if __name__ == "__main__":
    main()
