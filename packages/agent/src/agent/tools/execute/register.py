from __future__ import annotations

import os
from typing import Any

from pydantic import Field
from pydantic import field_validator

from agent.common.agent_tools import load_agent_tools
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionGroupRef
from nat.plugin_api import FunctionInfo
from nat.plugin_api import FunctionRef
from nat.plugin_api import register_function

from ..documents.draft_store import DRAFT_ROOT
from .code_tools import NOT_CALLABLE
from .code_tools import callable_tools
from .run import execute

RUNNER_URL_ENV = "CODE_RUNNER_URL"

EXECUTE_DESCRIPTION = (
    "Runs a JavaScript or TypeScript module you write in a sandbox with no network, and keeps the files it "
    "writes. Use it to calculate exactly, to work over documents and other tools' results, and to make real "
    "files (Word, Excel, PowerPoint, PDF, charts). Read the `execute` skill first: what a run can import and "
    "how data gets in and files get out. `code` is "
    "`export default async function () { … }`; its return value comes back as `value` and must be plain JSON. "
    f"{DRAFT_ROOT} is /workspace/ inside the run; `documents` named here appear read-only under "
    "/workspace/in/ (the report names each path). `data` takes the references other tools name on their "
    "'Data for execute:' line (e.g. [\"r3\"]) and puts each result, exact and with its provenance, read-only at "
    "/workspace/in/<tool>-<ref>.json: compute on that instead of typing figures into the code. "
    f"Files written under /workspace/ are kept in {DRAFT_ROOT}. Errors come back on stderr: fix and run again, "
    "at most three times per file."
)


def tools_sentence(names: list[str]) -> str:
    return (
        f' A run may call {", ".join(names)}: `import tools from "agent-tools"`; `await tools.<name>(args)` '
        "(direct-call args) returns `{ text, data }`, data being what execute(data=[...]) reads "
        "({ result, provenance, rows }) or null; a refusal throws. For fan-out over many items, or chains needing "
        "only the last answer's data, not your judgement; a single look-up is a direct call. A write is only "
        "proposed, so a step needing an earlier write's effect is a direct call next turn. At most 50 calls."
    )


def execute_description(tools: dict[str, Any]) -> str:
    return EXECUTE_DESCRIPTION + (tools_sentence(sorted(tools)) if tools else "")


class ExecuteConfig(FunctionBaseConfig, name="execute"):
    runner_url: str | None = Field(default=None, description="The code runner's base URL; unset reads CODE_RUNNER_URL.")
    tools: list[FunctionRef | FunctionGroupRef] = Field(
        default_factory=list,
        description=(
            "Tools and tool groups a script may call while it runs, by their names in the config. Empty: a run "
            "calls none. execute itself is never callable: a run holds the conversation's run lock."
        ),
    )

    @field_validator("tools")
    @classmethod
    def _not_execute(cls, value: list[FunctionRef | FunctionGroupRef]) -> list[FunctionRef | FunctionGroupRef]:
        refused = sorted({str(name) for name in value} & NOT_CALLABLE)
        if refused:
            raise ValueError(f"a run cannot call {', '.join(refused)}")
        return value


@register_function(config_type=ExecuteConfig)
async def execute_tool(tool_config: ExecuteConfig, builder: Builder):
    runner_url = tool_config.runner_url or os.environ.get(RUNNER_URL_ENV, "")
    tools: dict[str, Any] = {}
    pending = list(tool_config.tools)

    async def load_pending() -> None:
        for ref in list(pending):
            try:
                tools.update(callable_tools(await load_agent_tools(builder, [ref])))
            except ValueError:
                continue
            pending.remove(ref)

    await load_pending()

    async def run_execute(code: str, documents: list[str] | None = None, data: list[str] | None = None) -> str:
        if pending:
            await load_pending()
        return await execute(runner_url, code, documents=documents, data=data, tools=tools)

    yield FunctionInfo.from_fn(run_execute, description=execute_description(tools))
