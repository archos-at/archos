from __future__ import annotations

import os
from typing import Any

from agent.common.model_overrides import AgentGroup
from agent.common.model_overrides import follow_group
from agent.knowledge.base import BaseIngestor
from agent.knowledge.factory import register_ingestor

from .collection_catalog import CollectionCatalog


@register_ingestor("llamaindex")
class KnowledgeCatalog(CollectionCatalog, BaseIngestor):
    DEFAULT_EMBED_MODEL = os.environ.get("EMBED_MODEL", "openai/text-embedding-3-large")

    backend_name = "llamaindex"

    def __init__(self, config: dict[str, Any] | None = None):
        super().__init__(config)
        self.embed_model_name = self.config.get("embed_model", self.DEFAULT_EMBED_MODEL)
        self.summary_llm = self.config.get("summary_llm")

    @property
    def summary_llm(self) -> Any:
        return follow_group(self._summary_llm, AgentGroup.SMALL)

    @summary_llm.setter
    def summary_llm(self, llm: Any) -> None:
        self._summary_llm = llm
