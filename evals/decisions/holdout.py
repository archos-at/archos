#!/usr/bin/env python3

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

from agent.common.decisions import choice  # noqa: E402
from agent.common.decisions import decide_many  # noqa: E402

H = ROOT / "tests" / "fixtures" / "decisions" / "holdout"


def load(name):
    return yaml.safe_load((H / name).read_text(encoding="utf-8"))


async def causes():
    from agent.common import feedback_causes as fc

    rows = load("feedback_causes.yaml")
    labels_state = [
        fc._state(SimpleNamespace(question=r["question"], reason=r["reason"], comment=r["comment"])) for r in rows
    ]
    ds = await decide_many(
        labels_state,
        {
            "cause": choice(
                fc.CAUSE_QUESTION,
                fc.CAUSES,
            )
        },
        slot="h",
        timeout=15,
    )
    right = wrong = unlabelled = 0
    bad = []
    for r, d in zip(rows, ds):
        c, dist = d.choice("cause")
        if dist.get(c, 0) < fc.CAUSE_THRESHOLD:
            unlabelled += 1
            bad.append(("unlabelled", r["cause"], c, round(dist.get(c, 0), 2)))
        elif c == r["cause"]:
            right += 1
        else:
            wrong += 1
            bad.append(("wrong", r["cause"], c, round(dist.get(c, 0), 2)))
    return {"rows": len(rows), "right": right, "wrong": wrong, "unlabelled": unlabelled, "details": bad}


def causes_hold(result) -> bool:
    return result["right"] >= 18 and result["wrong"] <= 2


async def main() -> int:
    result = await causes()
    held = causes_hold(result)
    print(f"causes: {'ok' if held else 'BELOW FLOOR'}")
    print(json.dumps(result, ensure_ascii=False, default=str))
    return 0 if held else 1


if __name__ == "__main__":
    os.environ.setdefault("OPENROUTER_API_KEY", os.environ.get("OPENROUTER_KEY", ""))
    sys.exit(asyncio.run(main()))
