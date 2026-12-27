"""One ``execute`` call as a spec reads it: the report, whether the run failed or not."""

from __future__ import annotations

from typing import Any

from agent.tools.execute.run import execute_reported


async def run_report(runner_url: str, code: str, **kwargs: Any) -> str:
    report, _ = await execute_reported(runner_url, code, **kwargs)
    return report
