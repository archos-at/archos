from __future__ import annotations

import httpx
import openai
import pytest
from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain.agents.middleware import model_retry
from langchain_core.messages import AIMessage

RAW = "Provider returned error user_id org_123"


class _RateLimited(ScriptedChatModel):
    async def _agenerate(self, messages, stop=None, run_manager=None, **kwargs):
        if self.script:
            return self._reply(list(messages), kwargs)
        self.requests.append(list(messages))
        request = httpx.Request("POST", "https://models.example.test")
        raise openai.RateLimitError(RAW, response=httpx.Response(429, request=request), body=None)


async def test_a_provider_that_stays_down_ends_the_turn_as_an_error_and_shows_no_internals(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def at_once(_delay: float) -> None:
        return None

    monkeypatch.setattr(model_retry.asyncio, "sleep", at_once)
    model = _RateLimited(script=[])
    harness = deep_harness(model)

    down = await harness.turn("Wie lang darf der Fluchtweg sein?")
    assert len(model.requests) == 3
    assert down.state.routing_decision == "error"
    assert RAW not in down.result.text

    model.script = [AIMessage(content="ok")]
    await harness.turn("Und jetzt?")
    assert not any(RAW in str(message.content) for message in model.requests[-1])
