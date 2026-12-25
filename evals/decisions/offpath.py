#!/usr/bin/env python3

from __future__ import annotations

import os
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))

FIXTURES = ROOT / "tests" / "fixtures" / "decisions"


def eval_feedback_causes() -> bool:
    import asyncio
    from types import SimpleNamespace

    from agent.common import feedback_causes

    rows = yaml.safe_load((FIXTURES / "feedback_causes.yaml").read_text(encoding="utf-8"))
    samples = [SimpleNamespace(question=r["question"], reason=r["reason"], comment=r["comment"]) for r in rows]
    labels = asyncio.run(feedback_causes.label_causes(samples))
    right = sum(1 for row, label in zip(rows, labels) if label == row["cause"])
    for row, label in zip(rows, labels):
        print(f"  want={row['cause']:14s} got={label}")
    print(f"feedback causes: {right}/{len(rows)}")
    return right >= len(rows) - 2


def main() -> int:
    os.environ.setdefault("OPENROUTER_API_KEY", os.environ.get("OPENROUTER_KEY", ""))
    return 0 if eval_feedback_causes() else 1


if __name__ == "__main__":
    sys.exit(main())
