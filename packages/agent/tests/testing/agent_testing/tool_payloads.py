from __future__ import annotations

import json
import os
from pathlib import Path

from agent_testing.measured_child import measured_once
from agent_testing.measured_child import run_python

ROOT = Path(__file__).resolve().parents[5]

BUILD_ALL = r"""
import asyncio, json, os
from pathlib import Path
os.environ.setdefault("OPENROUTER_API_KEY", "schema-generation-only")
from nat.builder.workflow_builder import WorkflowBuilder
from nat.data_models.component_ref import FunctionGroupRef, FunctionRef
from nat.data_models.config import Config
from nat.runtime.loader import PluginTypes, discover_and_register_plugins
from nat.utils.io.yaml_tools import yaml_load

discover_and_register_plugins(PluginTypes.ALL)
raw = yaml_load(Path("configs/config_oib_openrouter.yml"))


def refs_of(config):
    found = set()
    for value in vars(config).values():
        for item in value if isinstance(value, list) else [value]:
            if isinstance(item, (FunctionRef, FunctionGroupRef)):
                found.add(str(item))
    return found


def in_dependency_order(functions, groups):
    built, order = set(groups), []
    while len(order) < len(functions):
        ready = [n for n in functions if n not in built and refs_of(functions[n]) & set(functions) <= built]
        if not ready:
            raise RuntimeError("a cycle among function references")
        order += ready
        built |= set(ready)
    return order


async def main():
    out = {}
    cfg = Config(
        llms=raw.get("llms", {}),
        embedders=raw.get("embedders", {}),
        functions=raw["functions"],
        function_groups=raw.get("function_groups", {}),
    )
    async with WorkflowBuilder() as builder:
        for name, c in cfg.llms.items():
            await builder.add_llm(name, c)
        for name, c in cfg.embedders.items():
            await builder.add_embedder(name, c)
        for name, c in cfg.function_groups.items():
            group = await builder.add_function_group(name, c)
            for key, fn in (await group.get_all_functions()).items():
                out[key] = [fn.description, fn.input_schema.model_json_schema()]
        for name in in_dependency_order(cfg.functions, set(cfg.function_groups)):
            fn = await builder.add_function(name, cfg.functions[name])
            out[name] = [fn.description, fn.input_schema.model_json_schema()]
    print("@@" + json.dumps(out))


asyncio.run(main())
"""


@measured_once
def built_tools() -> dict[str, tuple[str, dict]]:
    src = ROOT / "packages" / "agent" / "src"
    env = {**os.environ, "PYTHONPATH": f"{src}{os.pathsep}{ROOT}"}
    done = run_python(["-c", BUILD_ALL], cwd=ROOT, env=env, capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stderr[-3000:]
    line = next(row for row in done.stdout.splitlines() if row.startswith("@@"))
    return {name: (description or "", schema) for name, (description, schema) in json.loads(line[2:]).items()}
