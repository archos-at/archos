from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[5]
RETIRED = re.compile(r"view_knowledge_image|canvas__look|knowledge-image-view")

AGENT_FACING = [
    ROOT / "configs" / "config_oib_openrouter.yml",
    ROOT / "apps" / "workspace" / "bff" / "agent-api" / "backend-operations.ts",
    ROOT / "apps" / "workspace" / "bff" / "agent-api" / "exposure.config.ts",
    ROOT / "apps" / "workspace" / "tests" / "fixtures" / "exposure.json",
    *sorted((ROOT / "packages" / "agent" / "src" / "agent" / "agents").glob("*/prompts/**/*.*")),
]

EXECUTED_STEPS = ROOT / "apps" / "workspace" / "ui" / "features" / "chat" / "lib" / "executed-steps.ts"


@pytest.mark.parametrize("path", AGENT_FACING, ids=lambda path: str(path.relative_to(ROOT)))
def test_no_agent_facing_file_names_a_retired_look(path: Path) -> None:
    hits = [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if RETIRED.search(line)]
    assert hits == [], f"{path.relative_to(ROOT)} names a retired look tool; the tool is `look`: {hits}"


def test_the_step_labels_keep_the_old_name_only_as_one_alias() -> None:
    hits = [line for line in EXECUTED_STEPS.read_text(encoding="utf-8").splitlines() if RETIRED.search(line)]
    assert len(hits) == 1, "executed-steps.ts keeps exactly one retired name, the stored turns' alias"
