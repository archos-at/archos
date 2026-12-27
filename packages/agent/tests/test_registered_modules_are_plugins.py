from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
REGISTERS = re.compile(r"^@register_(?:function|function_group|telemetry_exporter|logging_method)\b", re.M)
LOAD_PLUGINS = """
import importlib.metadata, sys
for plugin in importlib.metadata.entry_points(group="nat.plugins"):
    plugin.load()
print(chr(10).join(str(getattr(module, "__file__", None)) for module in list(sys.modules.values())))
"""


def test_every_module_that_registers_a_tool_is_reached_by_a_plugin():
    registering = {
        path.resolve() for path in ROOT.glob("packages/*/src/**/*.py") if REGISTERS.search(path.read_text("utf-8"))
    }
    loaded = subprocess.run([sys.executable, "-c", LOAD_PLUGINS], capture_output=True, text=True, check=True).stdout
    imported = {Path(line).resolve() for line in loaded.splitlines() if line.endswith(".py")}
    assert registering
    unreached = sorted(str(path.relative_to(ROOT)) for path in registering - imported)
    assert unreached == [], "name it under nat.plugins in its package's pyproject.toml"
