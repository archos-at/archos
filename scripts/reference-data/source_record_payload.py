from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from public_sources.source import Source
from public_sources.source import get_source

ROOT = Path(__file__).resolve().parents[2]

PAYLOADS: tuple[tuple[str, str, Path], ...] = (
    ("at-ris", "at-ris-ogd", ROOT / "configs" / "knowledge-packs" / "at-sources.json"),
)

_STEPS = (
    "Source records to propose through the platform door (ADR-0174), generated from the repository record by "
    "scripts/reference-data/source_record_payload.py; edit the record, not this file. One change request for the "
    "country: 1) platform-knowledge-citation-capture of each citation URL below, 2) records-propose with the records, "
    "each citation replaced by its capture and a quote from it, 3) platform-knowledge-source-test, 4) validate, "
    "submit, review, publish. Until a record with a lookup block is released for the country, a lookup reads the "
    "repository record and says so in its log."
)


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60].rstrip("-")


def _response(directory: Path, name: str) -> dict[str, str]:
    path = directory / "fixtures" / name
    content_type = "application/json" if path.suffix == ".json" else "text/html; charset=utf-8"
    return {"contentType": content_type, "body": path.read_text(encoding="utf-8")}


def door_record(source: Source, key: str) -> dict[str, object]:
    record: dict[str, object] = {
        "type": "source",
        "key": key,
        "title": source.title,
        "territoryId": source.territory,
        "protocol": source.protocol,
        "format": source.format,
        "hosts": list(source.hosts),
        **({"copyHosts": list(source.copy_hosts)} if source.copy_hosts else {}),
        "dataFlow": source.data_flow,
        **(
            {"identifiers": {scheme: rule.model_dump() for scheme, rule in source.identifiers.items()}}
            if source.identifiers
            else {}
        ),
        "terms": {
            "url": source.terms.url,
            "licence": source.terms.licence,
            "attribution": source.terms.attribution,
            "checked": source.terms.checked.isoformat(),
        },
        "monitor": {
            "kind": source.monitor.kind,
            "intervalHours": source.monitor.interval_hours,
            **({"probe": source.monitor.probe.model_dump()} if source.monitor.probe else {}),
        },
        "access": source.access,
        "engine": source.engine,
        "fixtures": [
            {
                "name": _slug(fixture.name),
                "operation": fixture.operation,
                "args": fixture.args,
                "responses": {url: _response(source.directory, name) for url, name in fixture.responses.items()},
                "expect": fixture.expect,
            }
            for fixture in source.fixtures
        ],
        "citations": [
            {"url": source.terms.url, "note": "the publisher's terms of use; capture it and quote the licence"}
        ],
    }
    if source.lookup is not None:
        record["lookup"] = source.lookup.model_dump(mode="json", exclude_defaults=True)
    return record


def payload(source_id: str, key: str) -> str:
    source = get_source(source_id)
    body = {"$comment": _STEPS, "countryId": source.territory[:2], "records": [door_record(source, key)]}
    return json.dumps(body, ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="A repository source record as the change-request payload an operator's agent proposes "
        "through the platform door."
    )
    parser.add_argument("--check", action="store_true", help="fail when a committed payload is stale")
    args = parser.parse_args(argv)
    stale = []
    for source_id, key, target in PAYLOADS:
        text = payload(source_id, key)
        if args.check:
            if not target.exists() or target.read_text(encoding="utf-8") != text:
                stale.append(str(target.relative_to(ROOT)))
            continue
        target.write_text(text, encoding="utf-8")
    if stale:
        print(
            f"stale: {', '.join(stale)}; run .venv/bin/python scripts/reference-data/source_record_payload.py",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
