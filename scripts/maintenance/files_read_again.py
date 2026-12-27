from __future__ import annotations

import argparse
import json
import re
import sys
import uuid
from collections import Counter

from agent.common.bff_http import BffError
from agent.common.bff_http import request_json

ROUTE = "/api/internal/maintenance/read-again"
DOCUMENTS_AT_ONCE = 100
CALL_SECONDS = 300.0
SEPARATORS = re.compile(r"[\s,]+")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Read named documents again in any office, past a failure a fix since cured. "
            "A held (quarantined) document is checked again by the screening of today, never released."
        )
    )
    parser.add_argument(
        "documents",
        nargs="*",
        help="Document ids. Without any, they are read from stdin, one per line or comma separated.",
    )
    parser.add_argument(
        "--apply", action="store_true", help="Declare them to be read again. Without it nothing is changed."
    )
    args = parser.parse_args(argv)
    named = args.documents or SEPARATORS.split(sys.stdin.read())
    ids = list(dict.fromkeys(name for name in named if name))
    malformed = [name for name in ids if not _is_uuid(name)]
    if not ids or malformed:
        _emit(
            {
                "event": "read_again.refused",
                "reason": "no document id" if not ids else "not a document id",
                "named": malformed,
            }
        )
        return 2
    mode = "apply" if args.apply else "check"
    outcomes: Counter[str] = Counter()
    try:
        for start in range(0, len(ids), DOCUMENTS_AT_ONCE):
            for answer in _asked(ids[start : start + DOCUMENTS_AT_ONCE], apply=args.apply):
                outcomes[answer["outcome"]] += 1
                _emit({"event": "read_again.document", "mode": mode, **answer})
    except BffError as exc:
        _emit({"event": "read_again.failed", "mode": mode, "reason": str(exc), **outcomes})
        return 2
    _emit({"event": "read_again.done", "mode": mode, "named": len(ids), **outcomes})
    return 1 if outcomes["skipped"] or outcomes["not_found"] else 0


def _is_uuid(name: str) -> bool:
    try:
        uuid.UUID(name)
    except ValueError:
        return False
    return len(name) == 36


def _asked(ids: list[str], *, apply: bool) -> list[dict]:
    query = None if apply else {"check": "1"}
    body = request_json("POST", ROUTE, timeout=CALL_SECONDS, body={"documents": ids}, query=query)
    documents = body.get("documents") if isinstance(body, dict) else None
    if not isinstance(documents, list) or body.get("applied") is not apply:
        raise BffError(f"{ROUTE} answered without the documents of a {'declaration' if apply else 'check'}")
    return documents


def _emit(line: dict) -> None:
    print(json.dumps(line, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    sys.exit(main())
