#!/usr/bin/env python3
"""deploy_step_files.py BASE: workflow_run pairs develop's newest steps with an older commit's tree."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ".github/workflows/deploy.yml"
CALL = re.compile(r"(?<![\w/.-])(?:\./)?((?:deploy/pulumi/)?(?:scripts|ci)/[\w./-]+\.(?:sh|py|mjs|ts))")
STEP = re.compile(r"^      - ", re.MULTILINE)


def unguarded(workflow: str, there: set[str]) -> list[str]:
    missing = []
    for step in STEP.split(workflow):
        for path in CALL.findall(step):
            known = path in there or f"deploy/pulumi/{path}" in there
            if not known and not re.search(rf"\[ -[xfe] (?:\./)?{re.escape(path)} \]", step):
                missing.append(path)
    return sorted(set(missing))


def main(argv: list[str]) -> int:
    tree = subprocess.run(
        ["git", "ls-tree", "-r", "--name-only", argv[0]], cwd=ROOT, check=True, capture_output=True, text=True
    ).stdout.splitlines()
    missing = unguarded((ROOT / WORKFLOW).read_text(encoding="utf-8"), set(tree))
    for path in missing:
        print(
            f"::error file={WORKFLOW}::{path} is new here, and the next deploy may check out a commit without it. "
            f'Start the step with `[ -x {path} ] || {{ echo "::notice::not in this commit yet"; exit 0; }}`.'
        )
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
