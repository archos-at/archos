from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from agent import project_context
from agent.common import cost_tracking
from agent.common import data_sources
from agent.common import model_overrides
from agent.tools.workspace.client import ANSWER_MESSAGE_HEADER

ROOT = Path(__file__).resolve().parents[1]
WS_PROXY = ROOT / "apps" / "workspace" / "bff" / "proxy" / "ws-upgrade-headers.js"

BACKEND_READS = frozenset(
    name.lower()
    for name in (
        project_context.PROJECT_CONTEXT_HEADER,
        project_context.PROJECT_MEMORY_HEADER,
        project_context.ORG_INSTRUCTIONS_HEADER,
        project_context.PROJECT_ID_HEADER,
        project_context.MEMORY_REFLECTION_FEATURE_HEADER,
        project_context.ORGANIZATION_ID_HEADER,
        project_context.USER_ID_HEADER,
        project_context.REQUEST_CONTEXT_ENVELOPE_HEADER,
        project_context.REQUEST_CONTEXT_ENVELOPE_SIG_HEADER,
        project_context.MODEL_OVERRIDES_HEADER,
        project_context.BUDGET_HEADER,
        project_context.DISABLED_SOURCES_HEADER,
        cost_tracking.BUDGET_HEADER,
        cost_tracking.USER_ID_HEADER,
        data_sources.DISABLED_SOURCES_HEADER,
        model_overrides.MODEL_OVERRIDES_HEADER,
        ANSWER_MESSAGE_HEADER,
    )
)


def test_the_websocket_proxy_strips_every_context_header_the_backend_reads():
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    script = "process.stdout.write(JSON.stringify([...require(process.argv[1]).SERVICE_HEADERS]))"
    result = subprocess.run([node, "-e", script, str(WS_PROXY)], capture_output=True, text=True, timeout=30, check=True)

    stripped = set(json.loads(result.stdout))
    assert sorted(BACKEND_READS - stripped) == []
