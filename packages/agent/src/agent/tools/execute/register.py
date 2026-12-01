from __future__ import annotations

import os
from typing import Any

from pydantic import Field
from pydantic import field_validator

from agent.common.agent_tools import load_agent_tools
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.tool_declaration import script_tool_refs
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionGroupRef
from nat.plugin_api import FunctionInfo
from nat.plugin_api import FunctionRef
from nat.plugin_api import register_function

from .code_tools import NOT_CALLABLE
from .code_tools import callable_tools
from .description import execute_description
from .run import execute
from .turn_scope import offer_to_code

RUNNER_URL_ENV = "CODE_RUNNER_URL"


declare(
    ToolDeclaration(
        name="execute",
        nat_type="execute",
        chat=True,
        evidence=NotASource(
            "runs code the answer wrote; its values and files are the answer's own work, never evidence"
        ),
        corpus=None,
        status="status.action.codeRun",
        step=None,
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.NOT_CALLABLE,
        restricted=Restricted(
            RestrictedKind.REPORTS,
            "packages/agent/tests/tools/execute/test_execute.py::test_a_named_document_reports_its_collection",
        ),
    )
)


class ExecuteConfig(FunctionBaseConfig, name="execute"):
    runner_url: str | None = Field(default=None, description="The code runner's base URL; unset reads CODE_RUNNER_URL.")
    tools: list[FunctionRef | FunctionGroupRef] = Field(
        default_factory=script_tool_refs,
        description=(
            "Tools and tool groups a script may call while it runs, by their names in the config. Unset: every "
            "tool whose declaration lets a script call it (`ToolDeclaration.scripts`). execute itself is never "
            "callable: a run holds the conversation's run lock."
        ),
    )
    exclude_tools: list[str] = Field(
        default_factory=list,
        description="Tools of a listed group a script may not call, by their full name (workspace__report_missing).",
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
                tools.update(callable_tools(await load_agent_tools(builder, [ref]), tool_config.exclude_tools))
            except ValueError:
                continue
            if ref in pending:
                pending.remove(ref)

    await load_pending()
    offer_to_code(tools)

    async def run_execute(code: str, documents: list[str] | None = None, data: list[str] | None = None) -> str:
        if pending:
            await load_pending()
            offer_to_code(tools)
        return await execute(runner_url, code, documents=documents, data=data, tools=tools)

    yield FunctionInfo.from_fn(run_execute, description=execute_description(sorted(tools)))
