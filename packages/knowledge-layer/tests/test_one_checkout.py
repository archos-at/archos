from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import agent


def _import_with(agent_src: Path) -> subprocess.CompletedProcess:
    env = {**os.environ, "PYTHONPATH": str(agent_src)}
    command = [sys.executable, "-c", "import knowledge_layer"]
    return subprocess.run(command, check=False, cwd=agent_src, env=env, capture_output=True, text=True, timeout=60)


def test_the_agent_of_another_checkout_is_refused_with_the_way_out(tmp_path):
    source = tmp_path / "packages" / "agent" / "src"
    (source / "agent").mkdir(parents=True)
    (tmp_path / "uv.lock").touch()
    for name in ("__init__.py", "lazy_exports.py"):
        shutil.copy(Path(agent.__file__).parent / name, source / "agent" / name)

    refused = _import_with(source)

    assert refused.returncode != 0
    assert "mix two checkouts" in refused.stderr and "uv sync --group dev" in refused.stderr


def test_the_agent_of_the_same_checkout_is_read():
    read = _import_with(Path(agent.__file__).resolve().parents[1])

    assert read.returncode == 0, read.stderr
