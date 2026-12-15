from __future__ import annotations

import json
import re
from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Annotated
from typing import Any

from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import WithJsonSchema
from pydantic import create_model

from agent import project_context
from agent.common.tool_call_scope import next_call_key
from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.memory.presenting import bind_memory_judge
from agent.memory.presenting import build_memory_judge
from agent.turn.response import turn_answer_message_id
from nat.plugin_api import Builder
from nat.plugin_api import FunctionGroup
from nat.plugin_api import FunctionGroupBaseConfig
from nat.plugin_api import LLMRef
from nat.plugin_api import register_function_group

from .presenters import presenter_for
from .register import run_call

PINNED_TOOLS_PATH = Path(__file__).with_name("pinned_tools.json")

GROUP_NAME = json.loads(PINNED_TOOLS_PATH.read_text(encoding="utf-8"))["group"]

IDEMPOTENCY_KEY = "idempotencyKey"

DIRECT = "direct"

_IDEMPOTENCY_KEY_PATTERN = re.compile(r"^[\x21-\x7e]{1,255}$")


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
    )


def load_pinned(path: Path = PINNED_TOOLS_PATH) -> tuple[PinnedOperation, ...]:
    entries = json.loads(path.read_text(encoding="utf-8"))["tools"]
    if not isinstance(entries, list):
        raise ValueError(f"{path.name} holds its pinned operations as a list under tools")
    return tuple(_operation(entry) for entry in entries)


PINNED = load_pinned()


def _member(operation: PinnedOperation) -> Member:
    return Member(
        name=operation.tool,
        status="status.action.workspaceCall",
        step="workspace",
        writes_project_state=operation.writes_directly,
        scripts=Scripts.IN_THE_RUN,
        evidence=presenter_for(operation.name).evidence,
    )


declare(
    ToolDeclaration(
        name=GROUP_NAME,
        nat_type="workspace_operations",
        chat=True,
        evidence=NotASource(
            "workspace operations pinned as named tools: each runs one operation through the agent's own MCP door "
            "as the asker; its results are records of the office's own state, like workspace__call's"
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


def idempotency_key() -> str | None:
    conversation_id = project_context.get_conversation_id_from_context()
    answer_id = turn_answer_message_id(conversation_id) if conversation_id else None
    call_key = next_call_key()
    if not answer_id or not call_key:
        return None
    key = f"{answer_id}:{call_key}"
    return key if _IDEMPOTENCY_KEY_PATTERN.match(key) else None


def operation_input(operation: PinnedOperation, value: BaseModel) -> dict[str, Any]:
    call_input = value.model_dump(mode="json", exclude_none=True)
    key = idempotency_key() if operation.writes else None
    return {**call_input, IDEMPOTENCY_KEY: key} if key else call_input


def model_of(tool: str, schema: dict[str, Any]) -> type[BaseModel]:
    return _model_of(tool, json.dumps(schema, sort_keys=True))


@cache
def _model_of(tool: str, written: str) -> type[BaseModel]:
    schema = json.loads(written)
    required = set(schema.get("required") or [])
    fields: dict[str, Any] = {
        key: (Annotated[Any, WithJsonSchema(part)], ...)
        if key in required
        else (Annotated[Any, WithJsonSchema(part)], None)
        for key, part in (schema.get("properties") or {}).items()
    }
    return create_model(tool, __config__=ConfigDict(extra="forbid"), **fields)


def pinned_function(operation: PinnedOperation) -> Callable[[BaseModel], Awaitable[str]]:
    shape = presenter_for(operation.name).schema
    schema = operation.model_schema()
    model = model_of(operation.tool, shape(schema) if shape else schema)

    async def call(value: BaseModel) -> str:
        return await run_call(operation.name, operation_input(operation, value))

    call.__annotations__ = {"value": model, "return": str}
    return call


@register_function_group(config_type=PinnedOperationsConfig)
async def workspace_operations(config: PinnedOperationsConfig, builder: Builder):
    bind_memory_judge(await build_memory_judge(builder, config.memory_judge_llm))
    group = FunctionGroup(config=config)
    for operation in PINNED:
        group.add_function(operation.tool, pinned_function(operation), description=operation.description)
    yield group
