from __future__ import annotations

from uuid import uuid4

import pytest
from langgraph.store.memory import InMemoryStore

from agent.common import action_rows
from agent.common import retrieval_status
from agent.common.data_sources import source_id_for_call
from agent.common.estate_paths import ESTATE_MOUNTS
from agent.common.tool_calls import is_search_call
from agent.common.wire_steps import RetrievalStep
from agent.common.wire_steps import ToolStep
from agent.core.deep.backend import chat_backend

SERVED_ROOTS = sorted(chat_backend(InMemoryStore()).routes)

PERSONS_FILES = frozenset({*ESTATE_MOUNTS, "estate"})


def _reads(root: str) -> list[dict]:
    under = f"{root}project/facts.md"
    return [
        {"name": "read_file", "args": {"file_path": under}},
        {"name": "ls", "args": {"path": root}},
        {"name": "glob", "args": {"pattern": "**/*.md", "path": root}},
        {"name": "grep", "args": {"pattern": "Treppe", "path": root}},
        {"name": "call_operation", "args": {"name": "files-browse", "input": {"how": "read", "path": under}}},
        {
            "name": "call_operation",
            "args": {"name": "files-browse", "input": {"how": "grep", "pattern": "x", "path": root}},
        },
    ]


def test_the_agent_serves_files_of_its_own_beside_the_door() -> None:
    assert "/context/" in SERVED_ROOTS


@pytest.mark.parametrize("root", SERVED_ROOTS)
def test_a_read_of_what_the_agent_serves_itself_is_never_announced_as_a_search(root, emitted) -> None:
    calls = _reads(root)
    assert not [call for call in calls if is_search_call(call)]
    assert not [call for call in calls[:4] if source_id_for_call(call["name"], call["args"]) is not None]

    for index, call in enumerate(calls):
        retrieval_status.emit_retrieval([call], round_index=index)

    assert not [step for step in emitted.steps if isinstance(step, RetrievalStep)]
    assert not [step for step in emitted.steps if str(getattr(step, "key", "")).startswith("status.retrieval.")]


@pytest.mark.parametrize("root", SERVED_ROOTS)
async def test_a_read_of_what_the_agent_serves_itself_is_never_stepped_as_the_persons_files(root, emitted) -> None:
    callback = action_rows.ToolStepCallback()
    for call in _reads(root):
        await callback.on_tool_start({"name": call["name"]}, "", run_id=uuid4(), inputs=call["args"])

    mounts = {step.mount for step in emitted.steps if isinstance(step, ToolStep)}
    assert not mounts & PERSONS_FILES
