from __future__ import annotations

import json
from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from pydantic import Field

from agent.common.status_keys import OPERATION_STATUS_KEYS
from agent.common.tool_calls import LEGAL_DATABASE
from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.knowledge.law_lookup.door import LAW_LOOKUP_OPERATION
from agent.memory.presenting import bind_memory_judge
from agent.memory.presenting import build_memory_judge
from nat.plugin_api import Builder
from nat.plugin_api import FunctionGroup
from nat.plugin_api import FunctionGroupBaseConfig
from nat.plugin_api import LLMRef
from nat.plugin_api import register_function_group

from .client import ModelContent
from .presenters import presenter_for
from .register import IDEMPOTENCY_KEY
from .register import idempotency_key
from .register import run_call
from .tool_model import model_of

PINNED_TOOLS_PATH = Path(__file__).with_name("pinned_tools.json")

GROUP_NAME = json.loads(PINNED_TOOLS_PATH.read_text(encoding="utf-8"))["group"]

DIRECT = "direct"


@dataclass(frozen=True)
class PinnedOperation:
    name: str
    tool: str
    title: str
    description: str
    input_schema: dict[str, Any]
    annotations: dict[str, Any]
    agent_writes: str | None
    feature: str | None
    call: dict[str, Any] | None = None

    def door_call(self, call_input: dict[str, Any]) -> tuple[str, dict[str, Any]]:
        if not self.call:
            return self.name, call_input
        return str(self.call["name"]), {**call_input, **(self.call.get("input") or {})}

    @property
    def writes(self) -> bool:
        return not self.annotations.get("readOnlyHint", False)

    @property
    def writes_directly(self) -> bool:
        return self.writes and self.agent_writes == DIRECT

    def model_schema(self) -> dict[str, Any]:
        properties = {
            key: value for key, value in (self.input_schema.get("properties") or {}).items() if key != IDEMPOTENCY_KEY
        }
        required = [key for key in self.input_schema.get("required") or [] if key != IDEMPOTENCY_KEY]
        schema = {**self.input_schema, "type": "object", "properties": properties}
        if required:
            schema["required"] = required
        else:
            schema.pop("required", None)
        return schema


def _operation(entry: dict[str, Any]) -> PinnedOperation:
    return PinnedOperation(
        name=entry["name"],
        tool=entry["tool"],
        title=entry.get("title") or entry["name"],
        description=entry["description"],
        input_schema=entry.get("inputSchema") or {"type": "object", "properties": {}},
        annotations=entry.get("annotations") or {},
        agent_writes=entry.get("agentWrites"),
        feature=entry.get("feature"),
        call=entry.get("call") if isinstance(entry.get("call"), dict) else None,
    )


def load_pinned(path: Path = PINNED_TOOLS_PATH) -> tuple[PinnedOperation, ...]:
    entries = json.loads(path.read_text(encoding="utf-8"))["tools"]
    if not isinstance(entries, list):
        raise ValueError(f"{path.name} holds its pinned operations as a list under tools")
    return tuple(_operation(entry) for entry in entries)


PINNED = load_pinned()


_WORKSPACE_PHRASING = ("status.action.workspaceCall", "workspace")

_STEPS = {
    "annotation-create": "annotations",
    "bim-model-query": "model",
    "conversation-draft-file": "filing",
    "cross-project-brief": "otherProjects",
    "cross-project-search": "otherProjects",
}

_PHRASED_AS_A_SEARCH = {LAW_LOOKUP_OPERATION: LEGAL_DATABASE}

MEASURE_STEP = "measure"

_MEASURED_IN = {"ifc-measure": "ifc", "dxf-measure": "documents", "drawing-measure": "documents"}

_PHRASED_AS_A_LOOK = {"document-look": ("status.action.look", "drawing")}

_SEARCHED_IN = {"knowledge-search": ("knowledge", "corpus")}


def _member(operation: PinnedOperation) -> Member:
    status: str | None
    status, step = _WORKSPACE_PHRASING
    if operation.name in _PHRASED_AS_A_LOOK:
        status, step = _PHRASED_AS_A_LOOK[operation.name]
    if operation.name in _STEPS:
        status, step = OPERATION_STATUS_KEYS[operation.name], _STEPS[operation.name]
    corpus = _PHRASED_AS_A_SEARCH.get(operation.name)
    if corpus is not None:
        status, step = None, corpus
    searched = _SEARCHED_IN.get(operation.name)
    if searched is not None:
        corpus, step = searched
        status = None
    measured = _MEASURED_IN.get(operation.name)
    if measured is not None:
        status, step, corpus = None, MEASURE_STEP, measured
    return Member(
        name=operation.tool,
        status=status,
        step=step,
        writes_project_state=operation.writes_directly,
        scripts=Scripts.IN_THE_RUN,
        evidence=presenter_for(operation.name).evidence,
        corpus=corpus,
    )


declare(
    ToolDeclaration(
        name=GROUP_NAME,
        nat_type="workspace_operations",
        chat=True,
        evidence=NotASource(
            "workspace operations pinned as named tools: each runs one operation through the agent's own MCP door "
            "as the asker; its results are records of the office's own state, like call_operation's"
        ),
        corpus=None,
        status=None,
        step=None,
        writes_project_state=any(operation.writes_directly for operation in PINNED),
        needs=frozenset({Needs.PERSON}),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.NO_COLLECTION_CONTENT,
            "returns workspace records and proposals, not passages; the BFF catalog owns the restricted-folder gate",
        ),
        members=tuple(_member(operation) for operation in PINNED),
    )
)


class PinnedOperationsConfig(FunctionGroupBaseConfig, name="workspace_operations"):
    memory_judge_llm: LLMRef | None = Field(
        default=None,
        description=(
            "Model that judges whether a memory note written in a turn with restricted folders in scope draws "
            "on a restricted document it did not read (ADR-0087). Resolved like the memory-reflection stage's "
            "model (same agent group, org override, BYOK). Unset: such a note is restricted to every restricted "
            "folder in scope (fail closed)."
        ),
    )


def operation_input(operation: PinnedOperation, value: BaseModel) -> dict[str, Any]:
    call_input = value.model_dump(mode="json", exclude_none=True)
    key = idempotency_key() if operation.writes else None
    return {**call_input, IDEMPOTENCY_KEY: key} if key else call_input


def model_description(operation: PinnedOperation) -> str:
    return presenter_for(operation.name).description or operation.description


def pinned_function(operation: PinnedOperation) -> Callable[[BaseModel], Awaitable[ModelContent]]:
    shape = presenter_for(operation.name).schema
    schema = operation.model_schema()
    model = model_of(operation.tool, shape(schema) if shape else schema)

    async def call(value: BaseModel) -> ModelContent:
        return await run_call(*operation.door_call(operation_input(operation, value)))

    call.__annotations__ = {"value": model, "return": ModelContent}
    return call


@register_function_group(config_type=PinnedOperationsConfig)
async def workspace_operations(config: PinnedOperationsConfig, builder: Builder):
    bind_memory_judge(await build_memory_judge(builder, config.memory_judge_llm))
    group = FunctionGroup(config=config)
    for operation in PINNED:
        group.add_function(operation.tool, pinned_function(operation), description=model_description(operation))
    yield group
