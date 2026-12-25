import logging
from collections.abc import Mapping

from langchain_core.language_models import BaseChatModel

from agent.common.model_overrides import AgentGroup
from agent.common.model_overrides import override_model
from agent.common.model_overrides import override_reasoning_effort

logger = logging.getLogger(__name__)


class LLMProvider:
    def __init__(self) -> None:
        self._llm: BaseChatModel | None = None
        self._group: AgentGroup | None = None

    def set_default(self, llm: BaseChatModel, group: AgentGroup | None = None) -> None:
        self._llm = llm
        self._group = group

    def get(self) -> BaseChatModel:
        if self._llm is None:
            raise ValueError("No LLM configured. Call set_default() first.")
        return self._llm

    def _with(self, llm: BaseChatModel) -> LLMProvider:
        derived = LLMProvider()
        derived.set_default(llm, self._group)
        return derived

    def with_model_overrides(self, overrides: Mapping[str, str]) -> LLMProvider:
        model_id = overrides.get(self._group.value) if self._group is not None else None
        if self._llm is None or not model_id:
            return self

        logger.info("Applying model overrides: %s", {self._group.value: model_id})
        return self._with(override_model(self._llm, model_id))

    def with_reasoning_efforts(self, efforts: Mapping[str, str]) -> LLMProvider:
        effort = efforts.get(self._group.value) if self._group is not None else None
        if self._llm is None or not effort:
            return self

        logger.info("Reasoning effort active: %s", {self._group.value: effort})
        return self._with(override_reasoning_effort(self._llm, effort))

    def with_zdr(self, zdr_only: bool) -> LLMProvider:
        if self._llm is None or not zdr_only:
            return self

        from agent.common.model_overrides import apply_zdr_routing

        return self._with(apply_zdr_routing(self._llm))

    def with_credential(self, credential) -> LLMProvider:
        if self._llm is None or credential is None:
            return self

        from agent.common.llm_credentials import apply_org_credential

        return self._with(apply_org_credential(self._llm, credential))
