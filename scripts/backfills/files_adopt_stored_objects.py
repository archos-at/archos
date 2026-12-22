# drop after release 2027-W04: moves every object stored before the file service into a file of the service

from __future__ import annotations

import argparse
import json
import logging
import sys
from dataclasses import asdict
from dataclasses import dataclass

from agent import corpus_store
from agent import oib_sync
from agent.common import file_service
from agent.common.bff_http import BffError
from agent.common.bff_http import get_json
from agent.common.bff_http import post_json
from agent.common.files_contract import RefusalCode

logger = logging.getLogger("files_adopt_stored_objects")

BACKFILL = "files-adopt-stored-objects"
ROUTE = "/api/internal/maintenance/adopt-stored-objects"
CORPUS_STORE = "base corpus (oib_corpus_files)"
ROUND_SECONDS = 600.0
COUNT_SECONDS = 60.0
PROBE_SECONDS = 300.0
CORPUS_KEY_PREFIX = "base-corpus/"


@dataclass
class Count:
    store: str
    before: int = 0
    moved: int = 0
    gone: int = 0
    erased: int = 0
    failed: int = 0
    after: int = 0


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-8s %(message)s", stream=sys.stdout)
    parser = argparse.ArgumentParser(
        description="Move every object stored under an old key into a file of the file service."
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="Move. Without it nothing is changed.")
    mode.add_argument(
        "--check", action="store_true", help="A dry run that exits 1 while an object is left under an old key."
    )
    args = parser.parse_args(argv)
    try:
        counts = [*(_rounds() if args.apply else _left()), _corpus(apply=args.apply)]
    except (BffError, file_service.FileServiceError, corpus_store.CorpusStoreError) as exc:
        _emit({"event": "backfill.failed", "backfill": BACKFILL, "reason": str(exc)})
        return 2
    mode_name = "apply" if args.apply else "check" if args.check else "dry-run"
    for count in counts:
        _emit({"event": "backfill.count", "backfill": BACKFILL, "mode": mode_name, **asdict(count)})
    left = any(count.after for count in counts)
    return 1 if left and (args.apply or args.check) else 0


def _stores(body: object) -> list[Count]:
    stores = body.get("stores") if isinstance(body, dict) else None
    if not isinstance(stores, list):
        raise BffError(f"{ROUTE} answered without a stores list")
    return [Count(**{field: store[field] for field in Count.__dataclass_fields__}) for store in stores]


def _left() -> list[Count]:
    counts = _stores(get_json(ROUTE, timeout=COUNT_SECONDS))
    for count in counts:
        if count.before:
            count.gone, count.failed = _probed(count.store)
    return counts


def _probed(store: str) -> tuple[int, int]:
    gone = failed = 0
    after: str | None = None
    while True:
        query = {"store": store, **({"after": after} if after else {})}
        body = get_json(ROUTE, timeout=PROBE_SECONDS, query=query)
        probe = body.get("probe") if isinstance(body, dict) else None
        if not isinstance(probe, dict):
            raise BffError(f"{ROUTE} answered a probe of {store} without a probe")
        gone += int(probe["gone"])
        failed += int(probe["failed"])
        after = probe.get("after")
        if not after:
            return gone, failed


def _rounds() -> list[Count]:
    totals: dict[str, Count] = {}
    while True:
        moved_now = 0
        for count in _stores(post_json(ROUTE, {}, timeout=ROUND_SECONDS)):
            total = totals.setdefault(count.store, Count(count.store, before=count.before))
            total.moved += count.moved
            total.gone += count.gone
            total.erased += count.erased
            total.failed = count.failed
            total.after = count.after
            moved_now += count.moved + count.gone + count.erased
        if moved_now == 0 or not any(total.after for total in totals.values()):
            return list(totals.values())


def _corpus(*, apply: bool) -> Count:
    count = Count(CORPUS_STORE)
    for name, row in corpus_store.list_files().items():
        if _held(row):
            continue
        count.before += 1
        key = f"{CORPUS_KEY_PREFIX}{name}"
        organization = corpus_store.PLATFORM_ORGANIZATION
        if not apply:
            count.after += 1
            count.gone += 0 if file_service.object_waits(organization, key) else 1
            continue
        if file_service.adopt_object(organization, row.file_id, oib_sync.HOME, key, media=oib_sync.MEDIA):
            count.moved += 1
        else:
            count.gone += 1
            count.after += 1
    return count


def _held(row: corpus_store.FileRow) -> bool:
    try:
        file_service.stored_file(corpus_store.PLATFORM_ORGANIZATION, row.file_id, timeout=COUNT_SECONDS)
    except file_service.FileServiceRefusedError as exc:
        if exc.code == RefusalCode.no_such_file:
            return False
        raise
    return True


def _emit(line: dict) -> None:
    print(json.dumps(line, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    sys.exit(main())
