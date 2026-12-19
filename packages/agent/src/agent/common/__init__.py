from __future__ import annotations

import asyncio
import logging
import os
import sys
from typing import TYPE_CHECKING
from typing import Any

from agent.lazy_exports import lazy_exports

if TYPE_CHECKING:
    from langgraph.checkpoint.base import BaseCheckpointSaver
    from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
    from psycopg_pool import AsyncConnectionPool

_LAZY: dict[str, str] = {
    "BudgetGuardCallback": ".budget_guard",
    "RunBudgetExceededError": ".budget_guard",
    "create_budget_guard_callback": ".budget_guard",
    "VerboseTraceCallback": ".callbacks",
    "get_all_tool_refs": ".data_source_registry",
    "get_source_id_for_tool": ".data_source_registry",
    "DEFAULT_DATA_SOURCES": ".data_sources",
    "DISABLED_SOURCES_HEADER": ".data_sources",
    "all_mapped_tools_filtered_out": ".data_sources",
    "disabled_source_notice": ".data_sources",
    "extract_messages_and_sources": ".data_sources",
    "filter_tools_by_sources": ".data_sources",
    "format_data_source_tools": ".data_sources",
    "get_disabled_sources_from_context": ".data_sources",
    "parse_data_sources": ".data_sources",
    "parse_disabled_sources": ".data_sources",
    "unavailable_source_ids": ".data_sources",
    "redact_db_url": ".db_utils",
    "build_human_prompt": ".human_prompt",
    "extract_user_response": ".human_prompt",
    "extract_json": ".json_utils",
    "OrgLLMCredential": ".llm_credentials",
    "apply_org_credential": ".llm_credentials",
    "get_org_llm_credential_from_context": ".llm_credentials",
    "resolve_org_llm_credential": ".llm_credentials",
    "apply_openrouter_structured_defaults": ".llm_factory",
    "enforce_chat_request_contract": ".llm_factory",
    "get_langchain_llm": ".llm_factory",
    "strict_json_response_format": ".llm_factory",
    "strict_response_format": ".llm_factory",
    "LLMProvider": ".llm_provider",
    "LLMRole": ".llm_provider",
    "CONTINUATION_TURN": ".message_contract",
    "ends_on_model_turn": ".message_contract",
    "normalize_chat_request": ".message_contract",
    "content_to_text": ".message_utils",
    "get_latest_user_query": ".message_utils",
    "MODEL_OVERRIDES_HEADER": ".model_overrides",
    "AgentGroup": ".model_overrides",
    "apply_model_override": ".model_overrides",
    "apply_zdr_routing": ".model_overrides",
    "get_model_overrides_from_context": ".model_overrides",
    "get_zdr_only_from_context": ".model_overrides",
    "is_reasoning_incompatible_error": ".model_overrides",
    "parse_model_overrides": ".model_overrides",
    "sanitize_model_overrides": ".model_overrides",
    "SpanClosingProfilerHandler": ".nat_step_repair",
    "load_prompt": ".prompt_utils",
    "render_prompt_template": ".prompt_utils",
    "get_reasoning_efforts": ".reasoning_settings",
    "format_tool_unavailability_error": ".tool_validation",
    "format_user_facing_tool_error": ".tool_validation",
    "validate_tool_availability": ".tool_validation",
    "AsyncConnectionPool": "psycopg_pool",
    "AsyncPostgresSaver": "langgraph.checkpoint.postgres.aio",
    "AsyncSqliteSaver": "langgraph.checkpoint.sqlite.aio",
    "JsonPlusSerializer": "langgraph.checkpoint.serde.jsonplus",
    "aiosqlite": "aiosqlite",
    "dict_row": "psycopg.rows",
}


__getattr__ = lazy_exports(__name__, _LAZY)


def _lazy(name: str) -> Any:
    return getattr(sys.modules[__name__], name)


logger = logging.getLogger(__name__)

_checkpointers: dict[str, BaseCheckpointSaver] = {}
_postgres_pools: dict[str, AsyncConnectionPool] = {}
_checkpointer_lock = asyncio.Lock()


def _pool_int_env(name: str, default: int) -> int:
    try:
        val = int(os.environ.get(name, ""))
        return val if val > 0 else default
    except TypeError, ValueError:
        return default


__all__ = [
    "DEFAULT_DATA_SOURCES",
    "DISABLED_SOURCES_HEADER",
    "AgentGroup",
    "BudgetGuardCallback",
    "LLMProvider",
    "MODEL_OVERRIDES_HEADER",
    "LLMRole",
    "OrgLLMCredential",
    "RunBudgetExceededError",
    "SpanClosingProfilerHandler",
    "VerboseTraceCallback",
    "all_mapped_tools_filtered_out",
    "disabled_source_notice",
    "CONTINUATION_TURN",
    "content_to_text",
    "create_budget_guard_callback",
    "apply_model_override",
    "apply_zdr_routing",
    "get_zdr_only_from_context",
    "is_reasoning_incompatible_error",
    "apply_org_credential",
    "get_disabled_sources_from_context",
    "get_model_overrides_from_context",
    "get_org_llm_credential_from_context",
    "parse_disabled_sources",
    "resolve_org_llm_credential",
    "parse_model_overrides",
    "redact_db_url",
    "sanitize_model_overrides",
    "get_reasoning_efforts",
    "build_human_prompt",
    "extract_json",
    "extract_user_response",
    "extract_messages_and_sources",
    "filter_tools_by_sources",
    "unavailable_source_ids",
    "format_data_source_tools",
    "format_tool_unavailability_error",
    "format_user_facing_tool_error",
    "get_all_tool_refs",
    "get_checkpoint_pool",
    "get_checkpointer",
    "get_source_id_for_tool",
    "get_latest_user_query",
    "is_postgres_dsn",
    "load_prompt",
    "parse_data_sources",
    "render_prompt_template",
    "validate_tool_availability",
    "apply_openrouter_structured_defaults",
    "ends_on_model_turn",
    "enforce_chat_request_contract",
    "get_langchain_llm",
    "normalize_chat_request",
    "strict_response_format",
    "strict_json_response_format",
]


def is_verbose(config_verbose: bool) -> bool:
    env_verbose = os.getenv("AGENT_VERBOSE", "").lower()
    if env_verbose in ("true", "1", "yes"):
        return True
    if env_verbose in ("false", "0", "no"):
        return False
    return config_verbose


def is_postgres_dsn(value: str) -> bool:
    try:
        from urllib.parse import urlparse

        parsed = urlparse(value)
        return parsed.scheme in ("postgresql", "postgres")
    except ValueError:
        return value.startswith(("postgresql://", "postgres://"))


_FOCUS_REGION_BEFORE_ITS_MODULE = ("agent.common.wire_v2", "FocusRegion")


def _build_checkpointer_serde() -> JsonPlusSerializer:
    from agent.common.focus_element import FocusElement
    from agent.common.focus_passage import FocusPassage
    from agent.common.focus_region import FocusRegion
    from agent.common.wire_v2 import TurnTrigger
    from agent.knowledge.schema import AvailableDocument

    return _lazy("JsonPlusSerializer")(
        allowed_msgpack_modules=[
            AvailableDocument,
            FocusElement,
            FocusPassage,
            FocusRegion,
            _FOCUS_REGION_BEFORE_ITS_MODULE,
            TurnTrigger,
        ],
    )


def get_checkpoint_pool(dsn: str) -> AsyncConnectionPool:
    pool = _postgres_pools.get(dsn)
    if pool is not None:
        return pool
    min_size = _pool_int_env("CHECKPOINT_POOL_MIN_SIZE", 1)
    max_size = max(min_size, _pool_int_env("CHECKPOINT_POOL_MAX_SIZE", 10))
    pool = _lazy("AsyncConnectionPool")(
        conninfo=dsn,
        min_size=min_size,
        max_size=max_size,
        kwargs={"autocommit": True, "row_factory": _lazy("dict_row")},
    )
    _postgres_pools[dsn] = pool
    return pool


async def get_checkpointer(checkpoint_db: str) -> BaseCheckpointSaver:
    checkpointer = _checkpointers.get(checkpoint_db)
    if checkpointer is not None:
        return checkpointer

    async with _checkpointer_lock:
        checkpointer = _checkpointers.get(checkpoint_db)
        if checkpointer is not None:
            return checkpointer

        if is_postgres_dsn(checkpoint_db):
            from agent.common.boot_retry import retry_connection_async
            from agent.knowledge.leader_lock import keyed_lock_async

            saver = _lazy("AsyncPostgresSaver")
            checkpointer = saver(get_checkpoint_pool(checkpoint_db), serde=_build_checkpointer_serde())

            async def _setup() -> None:
                async with keyed_lock_async("langgraph-setup:checkpointer"):
                    await checkpointer.setup()

            await retry_connection_async(_setup, what="checkpointer setup")
            logger.info("Postgres checkpointer initialized via async pool.")
        else:
            conn = await _lazy("aiosqlite").connect(checkpoint_db)
            checkpointer = _lazy("AsyncSqliteSaver")(conn, serde=_build_checkpointer_serde())
            await checkpointer.setup()
            logger.info("SQLite checkpointer initialized: %s", checkpoint_db)

        _checkpointers[checkpoint_db] = checkpointer
        return checkpointer
