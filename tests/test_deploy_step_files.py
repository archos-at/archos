from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ci"))

import deploy_step_files  # noqa: E402

STEPS = """    steps:
      - name: Old
        run: ./scripts/old.sh "$TAG"
      - name: New
        run: |
          {guard}
          node scripts/new.mjs
"""


def test_a_step_that_calls_a_script_the_base_lacks_is_named():
    there = {"deploy/pulumi/scripts/old.sh"}

    assert deploy_step_files.unguarded(STEPS.format(guard="set -eu"), there) == ["scripts/new.mjs"]
    assert deploy_step_files.unguarded(STEPS.format(guard="[ -x scripts/new.mjs ] || exit 0"), there) == []


def test_every_script_the_deploy_calls_is_seen_and_there():
    workflow = (ROOT / deploy_step_files.WORKFLOW).read_text(encoding="utf-8")
    calls = set(deploy_step_files.CALL.findall(workflow))

    assert {"scripts/resolve-image-refs.sh", "deploy/pulumi/scripts/posthog-annotate.sh"} <= calls
    assert all((ROOT / call).exists() or (ROOT / "deploy/pulumi" / call).exists() for call in calls)
