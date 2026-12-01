from __future__ import annotations

import os

from pydantic import Field

from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import register_function

from .description import execute_description
from .run import execute_or_raise
from .turn_scope import bound_to_code

RUNNER_URL_ENV = "CODE_RUNNER_URL"


class ExecuteConfig(FunctionBaseConfig, name="execute"):
    runner_url: str | None = Field(default=None, description="The code runner's base URL; unset reads CODE_RUNNER_URL.")


@register_function(config_type=ExecuteConfig)
async def execute_tool(tool_config: ExecuteConfig, builder: Builder):
    runner_url = tool_config.runner_url or os.environ.get(RUNNER_URL_ENV, "")

    async def run_execute(code: str, documents: list[str] | None = None, data: list[str] | None = None) -> str:
        return await execute_or_raise(runner_url, code, documents=documents, data=data, tools=bound_to_code())

    yield FunctionInfo.from_fn(run_execute, description=execute_description([]))
