from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
REGISTRY = ROOT / "apps" / "workspace" / "backfills"


def _registered() -> list[str]:
    return [
        manifest.parent.name
        for manifest in sorted(REGISTRY.glob("*/backfill.json"))
        if json.loads(manifest.read_text(encoding="utf-8"))["kind"] == "qdrant"
    ]


def test_no_qdrant_backfill_is_registered_without_its_run_against_a_real_qdrant():
    assert _registered() == [], (
        "a registered qdrant backfill needs a test here that runs its dry run, apply and check twice "
        "against a real Qdrant with legacy points, and that its check fails while one is left"
    )
