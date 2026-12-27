"""Facts two languages or two tools both rely on in the workspace app."""

from __future__ import annotations

import json
import re
from pathlib import Path

from agent.knowledge.schema import FileStatus

WORKSPACE = Path(__file__).resolve().parents[1] / "apps/workspace"


def test_the_workspace_reads_every_file_status_the_backend_writes():
    schema = (WORKSPACE / "ui/adapters/api/documents-schemas.ts").read_text(encoding="utf-8")
    declared = re.search(r"type DocumentFileStatus = ([^\n]+)", schema)
    assert declared
    assert set(re.findall(r"'(\w+)'", declared[1])) == {status.value for status in FileStatus}


def test_no_script_forces_bun_on_a_tool_that_spawns_node():
    scripts = json.loads((WORKSPACE / "package.json").read_text(encoding="utf-8"))["scripts"]
    assert [name for name, command in scripts.items() if re.search(r"--bun\b", command)] == []
