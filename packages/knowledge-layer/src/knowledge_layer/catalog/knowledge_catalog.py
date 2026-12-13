from __future__ import annotations

import os
from typing import Any

from agent.common.model_overrides import AgentGroup
from agent.common.model_overrides import follow_group
from agent.knowledge.base import BaseIngestor
from agent.knowledge.base import TTLCleanupMixin
from agent.knowledge.factory import register_ingestor
from knowledge_layer.env import env_float
from knowledge_layer.env import env_int

from .collection_catalog import CollectionCatalog

COLLECTION_TTL_HOURS = env_float("COLLECTION_TTL_HOURS", 24.0)
TTL_CLEANUP_INTERVAL_SECONDS = env_int("TTL_CLEANUP_INTERVAL_SECONDS", 3600)


@register_ingestor("llamaindex")
class KnowledgeCatalog(CollectionCatalog, TTLCleanupMixin, BaseIngestor):
    DEFAULT_EMBED_MODEL = os.environ.get("EMBED_MODEL", "openai/text-embedding-3-large")

    backend_name = "llamaindex"

    def __init__(self, config: dict[str, Any] | None = None):
        super().__init__(config)
        self.embed_model_name = self.config.get("embed_model", self.DEFAULT_EMBED_MODEL)
        self.summary_llm = self.config.get("summary_llm")
        self._start_ttl_cleanup_task(COLLECTION_TTL_HOURS, TTL_CLEANUP_INTERVAL_SECONDS)

    @property
    def summary_llm(self) -> Any:
        return follow_group(self._summary_llm, AgentGroup.SMALL)

    @summary_llm.setter
    def summary_llm(self, llm: Any) -> None:
        self._summary_llm = llm
