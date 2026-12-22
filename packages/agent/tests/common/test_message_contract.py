from __future__ import annotations

import pytest
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage

from agent.common.llm_factory import enforce_chat_request_contract
from agent.common.message_contract import CONTINUATION_TURN
from agent.common.message_contract import ends_on_model_turn
from agent.common.message_contract import normalize_chat_request


class TestNormalizeChatRequest:
    def test_appends_a_continuation_when_the_request_ends_on_an_assistant_turn(self):
        messages = [HumanMessage(content="Brauche ich einen Aufzug?"), AIMessage(content="Ja, vermutlich.")]

        result = normalize_chat_request(messages)

        assert not ends_on_model_turn(result)
        assert result[-1].content == CONTINUATION_TURN
        assert result[:2] == messages

    def test_unanswered_tool_calls_are_left_to_fail_loudly(self):
        messages = [
            HumanMessage(content="q"),
            AIMessage(content="", tool_calls=[{"name": "search", "args": {}, "id": "1"}]),
        ]

        assert normalize_chat_request(messages) == messages


class TestContractEnforcementAtTheLLMChokepoint:
    @pytest.mark.asyncio
    async def test_ainvoke_is_protected(self, strict_provider_llm):
        llm = strict_provider_llm(["done"])

        result = await llm.ainvoke([HumanMessage(content="q"), AIMessage(content="a")])

        assert result.content == "done"
        assert llm.received[-1][-1].content == CONTINUATION_TURN

    def test_sync_invoke_is_protected(self, strict_provider_llm):
        llm = strict_provider_llm(["done"])

        assert llm.invoke([HumanMessage(content="q"), AIMessage(content="a")]).content == "done"

    @pytest.mark.asyncio
    async def test_tool_bound_calls_are_protected(self, strict_provider_llm):
        llm = strict_provider_llm(["done"])

        bound = llm.bind_tools([])
        result = await bound.ainvoke([HumanMessage(content="q"), AIMessage(content="a")])

        assert result.content == "done"

    @pytest.mark.asyncio
    async def test_streaming_is_protected(self, strict_provider_llm):
        llm = strict_provider_llm(["streamed"])

        chunks = [chunk async for chunk in llm.astream([HumanMessage(content="q"), AIMessage(content="a")])]

        assert "".join(chunk.content for chunk in chunks) == "streamed"

    @pytest.mark.asyncio
    async def test_per_request_model_copies_carry_the_contract(self, strict_provider_llm):
        llm = strict_provider_llm(["done"])

        copied = llm.model_copy()
        result = await copied.ainvoke([HumanMessage(content="q"), AIMessage(content="a")])

        assert result.content == "done"

    def test_enforcement_does_not_advertise_streaming_a_model_lacks(self):
        from langchain_core.language_models import BaseChatModel
        from langchain_core.outputs import ChatGeneration
        from langchain_core.outputs import ChatResult

        class NonStreamingModel(BaseChatModel):
            @property
            def _llm_type(self) -> str:
                return "non-streaming"

            def _generate(self, messages, stop=None, run_manager=None, **kwargs):
                return ChatResult(generations=[ChatGeneration(message=AIMessage(content="ok"))])

        model = enforce_chat_request_contract(NonStreamingModel())

        assert type(model)._stream is BaseChatModel._stream
        assert type(model)._astream is BaseChatModel._astream
