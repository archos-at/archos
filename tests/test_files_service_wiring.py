"""The file service's settings and test targets, held against what starts and runs them."""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SERVICE = ROOT / "apps/files/service"
CONFIG = (SERVICE / "src/config.rs").read_text(encoding="utf-8").split("#[cfg(test)]")[0]
REQUIRED = sorted(set(re.findall(r'needed\("([A-Z0-9_]+)"', CONFIG)))


def _compose_service(name: str) -> str:
    compose = (ROOT / "deploy/compose/docker-compose.yaml").read_text(encoding="utf-8")
    return re.split(r"\n  (?=[a-z][\w-]*:\n)", compose.split(f"\n  {name}:\n", 1)[1], maxsplit=1)[0]


def test_every_required_setting_reaches_the_pod_and_the_compose_service():
    program = "".join(
        (ROOT / "deploy/pulumi/src/app" / name).read_text(encoding="utf-8") for name in ("files.ts", "model-keys.ts")
    )
    compose = _compose_service("files")
    assert REQUIRED
    assert [name for name in REQUIRED if name not in program] == [], "add it to filesEnv in deploy/pulumi"
    assert [name for name in REQUIRED if name not in compose] == [], "add it to the files service in Compose"


def test_every_test_target_has_a_name_a_task_selects():
    tests = SERVICE / "tests"
    targets = [path.stem for path in tests.glob("*.rs")] + [path.parent.name for path in tests.glob("*/main.rs")]
    assert targets
    assert [name for name in targets if not name.startswith(("flow", "proof"))] == [], "no task or CI job runs it"
