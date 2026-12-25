# drop after release 2027-W02: deletes the payload indexes of fields no passage is filtered by any more

from __future__ import annotations

import argparse
import json
import logging
import sys

from knowledge_layer.vector_store import INDEXED_FIELDS
from knowledge_layer.vector_store import make_client
from qdrant_client import QdrantClient
from qdrant_client.http.exceptions import UnexpectedResponse

logger = logging.getLogger("qdrant_backfill_removed_field_indexes")

BACKFILL = "qdrant-removed-field-indexes"
REMOVED_FIELDS = frozenset(
    {
        "added_at",
        "document_date",
        "dossier_facts",
        "folder_path",
        "image_format",
        "image_index",
        "image_key",
        "pages_not_read",
        "parties",
        "project_id",
        "stored_image_index",
    }
)


def _indexed(client: QdrantClient, collection: str) -> list[str]:
    try:
        schema = client.get_collection(collection).payload_schema or {}
    except UnexpectedResponse as exc:
        if exc.status_code == 404:
            return []
        raise
    return sorted(REMOVED_FIELDS & set(schema))


def _found(client: QdrantClient) -> dict[str, list[str]]:
    names = sorted(entry.name for entry in client.get_collections().collections)
    return {name: fields for name in names if (fields := _indexed(client, name))}


def _total(found: dict[str, list[str]]) -> int:
    return sum(map(len, found.values()))


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-8s %(message)s", stream=sys.stdout)
    parser = argparse.ArgumentParser(description="Delete the payload indexes of removed fields. Payloads are kept.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="Delete the indexes. Without it nothing is changed.")
    mode.add_argument("--check", action="store_true", help="A dry run that exits 1 while an index is left.")
    args = parser.parse_args(argv)
    in_use = sorted(REMOVED_FIELDS & INDEXED_FIELDS)
    if in_use:
        _emit({"event": "backfill.failed", "backfill": BACKFILL, "reason": f"still indexed by the code: {in_use}"})
        return 2
    try:
        client = make_client()
        found = _found(client)
        if args.apply:
            for collection, fields in found.items():
                for field in fields:
                    client.delete_payload_index(collection, field, wait=True)
        left = _found(client) if args.apply else found
    except Exception as exc:  # noqa: BLE001 - an unreachable or refusing Qdrant stops the deploy
        _emit({"event": "backfill.failed", "backfill": BACKFILL, "reason": str(exc)})
        return 2
    _emit(
        {
            "event": "backfill.count",
            "backfill": BACKFILL,
            "mode": "apply" if args.apply else "check" if args.check else "dry-run",
            "before": _total(found),
            "written": _total(found) - _total(left) if args.apply else 0,
            "after": _total(left),
            "indexes": left if args.check else found,
        }
    )
    return 1 if left and (args.apply or args.check) else 0


def _emit(line: dict) -> None:
    print(json.dumps(line, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    sys.exit(main())
