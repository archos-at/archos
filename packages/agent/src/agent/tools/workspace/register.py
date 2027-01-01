from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import Awaitable
from collections.abc import Callable
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from pydantic import Field

from agent import project_context
from agent.common.action_outcome import ActionOutcome
from agent.common.action_rows import ActionRow
from agent.common.data_sources import refused_door_call
from agent.common.merged_routes import as_merged_call
from agent.common.merged_routes import as_route_call
from agent.common.merged_routes import merged_call
from agent.common.merged_routes import only_reads
from agent.common.merged_routes import route_of
from agent.common.merged_routes import starts_model
from agent.common.tool_call_scope import next_call_key
from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Needs
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.tool_facts import noted_facts
from agent.common.wire_action import OPERATION_MAX_CHARS
from agent.common.wire_action import ActionFailure
from agent.memory.presenting import bind_memory_judge
from agent.memory.presenting import build_memory_judge
from agent.observability.langfuse_trace_attributes import add_trace_tag
from agent.observability.retrieval_trace import emit_step_span
from agent.turn.response import answer_a_tool_works_for
from nat.plugin_api import Builder
from nat.plugin_api import FunctionGroup
from nat.plugin_api import FunctionGroupBaseConfig
from nat.plugin_api import LLMRef
from nat.plugin_api import register_function_group

from ..door_records import COUNTS_KEY
from ..execute.tool_data import keep_fetched_file
from .client import CALL_OPERATION
from .client import ModelContent
from .client import ToolResult
from .client import WorkspaceError
from .client import ask_as_program
from .client import call_tool_result
from .connector_calls import asked_connector
from .door_facts import RATE_LIMIT_STATUS
from .door_facts import note_door_answer
from .door_facts import open_model_of
from .door_facts import rate_limited
from .door_facts import refusal_failure
from .door_facts import refused_look_failure
from .open_model_rows import row_words
from .page_sources import sent_with_sources
from .pages import asked_page
from .presenters import PresenterRefusal
from .presenters import has_presenter
from .presenters import presenter_for
from .tool_model import model_of

logger = logging.getLogger(__name__)

FEATURE_TAG = "feature:workspace-mcp"

SERVER_TOOLS = {
    "search": "search-operations",
    "describe": "describe-operation",
    "call": CALL_OPERATION,
    "report_missing": "report-missing-operation",
}

MODEL_TOOLS = ("search", "call")

SEARCH_TOOL = SERVER_TOOLS["search"].replace("-", "_")
CALL_TOOL = SERVER_TOOLS["call"].replace("-", "_")

DOOR_STEPS = {"describe-operation": "describe", "report-missing-operation": "report_missing"}

RATE_LIMITED = "Error: rate limited; nothing was changed. Call again in the next round, not in this one."

_NO_ENVELOPE = (
    "Error: this run carries no signed request context, so you cannot read or do anything in the "
    "workspace on a person's behalf. Do not retry."
)

PRESENTER_KEY_PREFIX = "_"

META_TOOLS_PATH = Path(__file__).with_name("meta_tools.json")


def _local_names(text: str) -> str:
    for step in MODEL_TOOLS:
        text = re.sub(
            rf"(?<![\w-]){re.escape(SERVER_TOOLS[step])}(?![\w-])", SERVER_TOOLS[step].replace("-", "_"), text
        )
    return text


def _local_schema(schema: Any) -> Any:
    if isinstance(schema, dict):
        return {
            key: _local_names(value) if key == "description" and isinstance(value, str) else _local_schema(value)
            for key, value in schema.items()
        }
    if isinstance(schema, list):
        return [_local_schema(value) for value in schema]
    return schema


_SERVER_TOOL_TEXTS = json.loads(META_TOOLS_PATH.read_text(encoding="utf-8"))["tools"]

_DOOR_STEP_FIELDS = {
    step: tuple(_SERVER_TOOL_TEXTS[tool]["inputSchema"]["properties"]) for tool, step in DOOR_STEPS.items()
}


def _meta_tools() -> dict[str, dict[str, Any]]:
    return {step: _SERVER_TOOL_TEXTS[SERVER_TOOLS[step]] for step in MODEL_TOOLS}


DESCRIPTIONS = {step: _local_names(tool["description"]) for step, tool in _meta_tools().items()}

SCHEMAS = {step: _local_schema(tool["inputSchema"]) for step, tool in _meta_tools().items()}


declare(
    ToolDeclaration(
        name="workspace",
        nat_type="workspace_tools",
        chat=True,
        evidence=NotASource(
            "the agent's own MCP server: finds and runs workspace operations as the asker, a write comes "
            "back as a proposal; its results are records of the office's own state, not passages a reader "
            "cites. They ground sentences through their own channel (common/workspace_records, ADR-0125), "
            "never the registry"
        ),
        corpus=None,
        status=None,
        step=None,
        writes_project_state=False,
        needs=frozenset({Needs.PERSON}),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.NO_COLLECTION_CONTENT,
            "returns workspace records and proposals, not passages; the BFF catalog owns the restricted-folder gate",
        ),
        members=(
            Member(name=SEARCH_TOOL, status=None, step=None, writes_project_state=False, scripts=Scripts.IN_THE_RUN),
            Member(
                name=CALL_TOOL,
                status="status.action.workspaceCall",
                step="workspace",
                writes_project_state=False,
                scripts=Scripts.IN_THE_RUN,
            ),
        ),
    )
)


class WorkspaceConfig(FunctionGroupBaseConfig, name="workspace_tools"):
    memory_judge_llm: LLMRef | None = Field(
        default=None,
        description=(
            "Model that judges whether a memory note written in a turn with restricted folders in scope draws "
            "on a restricted document it did not read (ADR-0087). Resolved like the memory-reflection stage's "
            "model (same agent group, org override, BYOK). Unset: such a note is restricted to every restricted "
            "folder in scope (fail closed)."
        ),
    )
    withheld_operations: list[str] = Field(
        default_factory=list,
        description=(
            "Operations this agent does not run through its door, such as a files-eval arm that measures reading "
            "without the knowledge search. A call to one is refused with a plain notice; nothing reaches the door."
        ),
    )


_withheld: frozenset[str] = frozenset()


def withheld_notice(name: str) -> str | None:
    if name.strip() not in _withheld:
        return None
    return f"Not executed: {name.strip()} is not offered to you here. Answer with the operations you have."


def _answer_message_id() -> str | None:
    conversation_id = project_context.get_conversation_id_from_context()
    return answer_a_tool_works_for(conversation_id) if conversation_id else None


def sent_arguments(arguments: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in arguments.items() if not key.startswith(PRESENTER_KEY_PREFIX)}


def _observe(step: str, request: dict[str, Any], outcome: dict[str, Any]) -> None:
    add_trace_tag(FEATURE_TAG)
    emit_step_span(f"workspace.{step}", request, outcome)


def _operation_called(arguments: dict[str, Any]) -> tuple[str, Any]:
    return str(arguments.get("name") or "").strip(), arguments.get("input")


def _may_have_written(error: WorkspaceError, step: str, arguments: dict[str, Any]) -> bool:
    if step != "call" or not error.outcome_unknown:
        return False
    return not only_reads(*_operation_called(arguments))


def _unreached(error: WorkspaceError, step: str, arguments: dict[str, Any]) -> str:
    if error.status == 429:
        return RATE_LIMITED
    if _may_have_written(error, step, arguments):
        return (
            f"Error reaching the workspace: {error}. The change may have been made: read the current state before "
            "you say whether it worked, and do not repeat the call."
        )
    if error.outcome_unknown and step == "call" and starts_model(*_operation_called(arguments)):
        return (
            f"Error reaching the workspace: {error}. Nothing was changed. Do not repeat the call: it starts a model "
            "the office pays for, and that may still be running."
        )
    if error.outcome_unknown:
        return f"Error reaching the workspace: {error}. Nothing was changed. You may try once more."
    return f"Error reaching the workspace: {error}. Nothing was changed, and calling again will not help."


def failure_of(error: WorkspaceError, step: str, arguments: dict[str, Any]) -> ActionFailure:
    if error.status == RATE_LIMIT_STATUS:
        return "busy"
    return "unclear" if _may_have_written(error, step, arguments) else "unreachable"


async def run_workspace(step: str, arguments: dict[str, Any], outcome: ActionOutcome | None = None) -> ModelContent:
    outcome = outcome if outcome is not None else ActionOutcome()
    noted_facts().from_door = True
    envelope = project_context.get_signed_envelope_from_context()
    if envelope is None:
        outcome.failed = True
        _observe(step, {"tool": SERVER_TOOLS[step]}, {"refused": "no_envelope"})
        return _NO_ENVELOPE
    routed = step == "call" and has_presenter(as_route_call(arguments)["name"])
    if routed:
        arguments = as_route_call(arguments)
    presenter = presenter_for(str(arguments.get("name") or "")) if step == "call" else None
    if presenter is not None:
        try:
            arguments = await presenter.prepare(arguments)
        except PresenterRefusal as refused:
            outcome.failed = True
            outcome.failure = refused.failure
            _observe(step, {"tool": SERVER_TOOLS[step], "operation": arguments.get("name")}, {"refused": "prepare"})
            return refused.message
    answer_message_id = _answer_message_id()

    def send(asked: dict[str, Any]) -> ToolResult:
        sent = as_merged_call(sent_arguments(asked)) if routed else sent_arguments(asked)
        return call_tool_result(SERVER_TOOLS[step], sent, envelope, answer_message_id=answer_message_id)

    try:
        result = await asyncio.to_thread(sent_with_sources, send, arguments)
    except WorkspaceError as exc:
        outcome.failed = True
        outcome.failure = failure_of(exc, step, arguments)
        _observe(step, {"tool": SERVER_TOOLS[step]}, {"error": str(exc), "status": exc.status})
        return _unreached(exc, step, arguments)
    text = result.text
    outcome.failed = result.is_error
    outcome.failure = refusal_failure(result) if step == "call" else refused_look_failure(result)
    outcome.open_model = open_model_of(result)
    observed: dict[str, Any] = {"chars": len(text)}
    if rate_limited(result):
        _observe(step, {"tool": SERVER_TOOLS[step], "operation": arguments.get("name")}, {"status": 429})
        return RATE_LIMITED
    note_door_answer(result)
    if presenter is not None:
        text = await presenter.present(result, arguments, observed)
        if isinstance(observed.get("hits"), int):
            outcome.hits = observed["hits"]
        if observed.get("settled") in ("ok", "empty", "error"):
            outcome.settled = observed.pop("settled")
        outcome.proposed = "proposed" in observed
        if isinstance(observed.get("placed"), dict):
            outcome.placed = observed.pop("placed")
        for key, value in (observed.pop(COUNTS_KEY, None) or {}).items():
            setattr(outcome, key, value)
    if step == "call" and result.attached and not result.is_error:
        text = "\n".join([await keep_fetched_file(file.name, file.data) for file in result.attached])
        observed["files"] = len(result.attached)
    if result.images:
        observed["images"] = len(result.images)
    _observe(step, {"tool": SERVER_TOOLS[step], "operation": arguments.get("name")}, observed)
    return result.model_content(text)


async def read_operation(name: str, input: dict[str, Any]) -> dict[str, Any] | None:  # noqa: A002 - the server's own argument name
    try:
        result = await read_operation_result(name, input)
    except WorkspaceError:
        return None
    return result.structured if result is not None else None


def read_operation_blocking(name: str, input: dict[str, Any]) -> ToolResult | None:  # noqa: A002 - the server's own argument name
    envelope = project_context.get_signed_envelope_from_context()
    if envelope is None:
        _observe("call", {"tool": SERVER_TOOLS["call"], "operation": name}, {"refused": "no_envelope"})
        return None
    try:
        result = ask_as_program(name, input, envelope, answer_message_id=_answer_message_id())
    except WorkspaceError as exc:
        _observe("call", {"tool": SERVER_TOOLS["call"], "operation": name}, {"error": str(exc), "status": exc.status})
        raise
    _observe(
        "call",
        {"tool": SERVER_TOOLS["call"], "operation": name},
        {
            "chars": len(result.text),
            "structured": result.structured is not None,
            "attached": len(result.attached),
            **({"status": result.problem.get("status")} if result.problem else {}),
        },
    )
    return result


async def read_operation_result(name: str, input: dict[str, Any]) -> ToolResult | None:  # noqa: A002 - the server's own argument name
    return await asyncio.to_thread(read_operation_blocking, name, input)


async def _run_beside_the_call(step: str, arguments: dict[str, Any], subject: str) -> ModelContent:
    outcome = ActionOutcome()
    answer = await run_workspace(step, arguments, outcome)
    if outcome.failed:
        outcome.settle(ActionRow("workspace", target=subject), operation=subject)
    return answer


async def run_search(query: str, domain: str = "", limit: int = 10) -> ModelContent:
    arguments: dict[str, Any] = {"query": query, "limit": limit}
    if (domain or "").strip():
        arguments["domain"] = domain.strip()
    return await _run_beside_the_call("search", arguments, SERVER_TOOLS["search"])


def door_step_arguments(step: str, given: dict[str, Any]) -> dict[str, Any]:
    body = given.get("body") if isinstance(given.get("body"), dict) else {}
    flat = {**body, **{key: value for key, value in given.items() if key != "body"}}
    return {key: flat[key] for key in _DOOR_STEP_FIELDS[step] if flat.get(key) not in (None, "")}


IDEMPOTENCY_KEY = "idempotencyKey"

_IDEMPOTENCY_KEY_PATTERN = re.compile(r"^[\x21-\x7e]{1,255}$")


def idempotency_key() -> str | None:
    conversation_id = project_context.get_conversation_id_from_context()
    answer_id = answer_a_tool_works_for(conversation_id) if conversation_id else None
    call_key = next_call_key()
    if not answer_id or not call_key:
        return None
    key = f"{answer_id}:{call_key}"
    return key if _IDEMPOTENCY_KEY_PATTERN.match(key) else None


def operation_named(name: str) -> str:
    return merged_call(name.strip(), {})[0][:OPERATION_MAX_CHARS]


async def run_call(name: str, input: dict[str, Any] | None = None) -> ModelContent:  # noqa: A002 - the server's own argument name
    step = DOOR_STEPS.get(name.strip())
    if step is not None:
        arguments = door_step_arguments(step, input or {})
        return await _run_beside_the_call(step, arguments, operation_named(str(arguments.get("name") or name)))
    outcome = ActionOutcome()
    own_row = presenter_for(name).row
    route = route_of(name, input)
    row = (
        own_row(input or {})
        if own_row
        else ActionRow(
            "workspace",
            target=route,
            **{
                **row_words(route, input or {}),
                **asked_connector(name, input).on_the_row(),
                **asked_page(name, input).on_the_row(),
            },
        )
    )
    operation = operation_named(name)
    refused = withheld_notice(name) or refused_door_call(name, input)
    if refused is not None:
        _observe("call", {"tool": SERVER_TOOLS["call"], "operation": name}, {"refused": "source_off"})
        row.finish("error", operation=operation)
        return refused
    try:
        result = await run_workspace("call", {"name": name, "input": input or {}}, outcome)
    except BaseException:
        row.finish("error", operation=operation)
        raise
    outcome.settle(row, operation=operation)
    return result


async def call_operation(name: str, input: dict[str, Any] | None = None) -> ModelContent:  # noqa: A002 - the server's own argument name
    given = dict(input or {})
    if name.strip().replace("_", "-") == CALL_OPERATION and isinstance(given.get("name"), str):
        return await call_operation(given["name"], given.get("input"))
    key = given.get(IDEMPOTENCY_KEY) or idempotency_key()
    return await run_call(name, {**given, IDEMPOTENCY_KEY: key} if key else given)


def model_function(
    step: str, name: str, run: Callable[..., Awaitable[ModelContent]]
) -> Callable[[BaseModel], Awaitable[ModelContent]]:
    model = model_of(name, SCHEMAS[step])

    async def call(value: BaseModel) -> ModelContent:
        return await run(**value.model_dump(mode="json", exclude_none=True))

    call.__annotations__ = {"value": model, "return": ModelContent}
    return call


@register_function_group(config_type=WorkspaceConfig)
async def workspace_tools(config: WorkspaceConfig, builder: Builder):
    global _withheld
    _withheld = frozenset(name.strip() for name in config.withheld_operations)
    bind_memory_judge(await build_memory_judge(builder, config.memory_judge_llm))
    group = FunctionGroup(config=config)
    for step, name, fn in (("search", SEARCH_TOOL, run_search), ("call", CALL_TOOL, call_operation)):
        group.add_function(name, model_function(step, name, fn), description=DESCRIPTIONS[step])
    yield group
