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
    "VerboseTraceCallback": ".callbacks",
    "get_all_tool_refs": ".data_source_registry",
    "get_source_id_for_tool": ".data_source_registry",
    "filter_tools_by_sources": ".data_sources",
    "get_disabled_sources_from_context": ".data_sources",
    "parse_data_sources": ".data_sources",
    "apply_org_credential": ".llm_credentials",
    "get_org_llm_credential_from_context": ".llm_credentials",
    "resolve_org_llm_credential": ".llm_credentials",
    "get_langchain_llm": ".llm_factory",
    "LLMProvider": ".llm_provider",
    "content_to_text": ".message_utils",
    "AgentGroup": ".model_overrides",
    "apply_model_override": ".model_overrides",
    "apply_zdr_routing": ".model_overrides",
    "get_model_overrides_from_context": ".model_overrides",
    "sanitize_model_overrides": ".model_overrides",
    "load_prompt": ".prompt_utils",
    "render_prompt_template": ".prompt_utils",
    "get_reasoning_efforts": ".reasoning_settings",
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
    "AgentGroup",
    "LLMProvider",
    "VerboseTraceCallback",
    "content_to_text",
    "apply_model_override",
    "apply_zdr_routing",
    "apply_org_credential",
    "get_disabled_sources_from_context",
    "get_model_overrides_from_context",
    "resolve_org_llm_credential",
    "sanitize_model_overrides",
    "get_reasoning_efforts",
    "filter_tools_by_sources",
    "get_all_tool_refs",
    "get_checkpoint_pool",
    "get_checkpointer",
    "get_source_id_for_tool",
    "is_postgres_dsn",
    "load_prompt",
    "parse_data_sources",
    "render_prompt_template",
    "validate_tool_availability",
    "get_langchain_llm",
    "get_org_llm_credential_from_context",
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
