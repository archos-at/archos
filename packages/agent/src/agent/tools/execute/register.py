from __future__ import annotations

import os

from pydantic import Field

from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

from .description import execute_description
from .run import execute_or_raise
from .turn_scope import bound_to_code

RUNNER_URL_ENV = "CODE_RUNNER_URL"


declare(
    ToolDeclaration(
        name="execute",
        nat_type="execute",
        chat=True,
        evidence=NotASource(
            "runs code the answer wrote; its values and files are the answer's own work, never evidence. A passage a "
            "tool the program calls returns is registered as that tool's, in the grounding middleware, not as execute's"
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


@register_function(config_type=ExecuteConfig)
async def execute_tool(tool_config: ExecuteConfig, builder: Builder):
    runner_url = tool_config.runner_url or os.environ.get(RUNNER_URL_ENV, "")

    async def run_execute(code: str, documents: list[str] | None = None, data: list[str] | None = None) -> str:
        return await execute_or_raise(runner_url, code, documents=documents, data=data, tools=bound_to_code())

    yield FunctionInfo.from_fn(run_execute, description=execute_description([]))
