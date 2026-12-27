from __future__ import annotations

import threading
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest

from agent.common import LLMProvider
from agent.common import request_llm_context
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.common.request_llm_context import RequestLLMContext
from agent.common.request_llm_context import read_request_llm_context

_READERS = (
    "get_model_overrides_from_context",
    "get_reasoning_efforts",
    "get_org_llm_credential_from_context",
    "get_zdr_only_from_context",
)


@pytest.fixture
def threads(monkeypatch):
    seen: dict[str, threading.Thread] = {}
    answers = {
        "get_model_overrides_from_context": {},
        "get_reasoning_efforts": {},
        "get_org_llm_credential_from_context": None,
        "get_zdr_only_from_context": False,
    }

    def recorder(name):
        def read():
            seen[name] = threading.current_thread()
            return answers[name]

        return read

    for name in _READERS:
        monkeypatch.setattr(request_llm_context, name, recorder(name))
    return seen


def _assert_off_the_loop(seen: dict[str, threading.Thread]) -> None:
    assert set(seen) == set(_READERS), "a reader was never called; the fake is not wired in"
    on_the_loop = [name for name, thread in seen.items() if thread is threading.current_thread()]
    assert on_the_loop == [], f"{on_the_loop} ran on the event-loop thread and block every other turn"


def _identity_provider() -> MagicMock:
    provider = MagicMock(spec=LLMProvider)
    provider.with_model_overrides.return_value = provider
    provider.with_reasoning_efforts.return_value = provider
    provider.with_credential.return_value = provider
    provider.with_zdr.return_value = provider
    return provider


class TestTheReader:
    async def test_every_dial_is_read_off_the_loop(self, threads):
        context = await read_request_llm_context()

        _assert_off_the_loop(threads)
        assert context == RequestLLMContext()

    async def test_a_broken_zdr_lookup_fails_closed_and_the_others_open(self, monkeypatch):
        def boom():
            raise RuntimeError("bff down")

        for name in _READERS:
            monkeypatch.setattr(request_llm_context, name, boom)

        context = await read_request_llm_context()

        assert context.zdr_only is True, "a privacy control must not switch itself off"
        assert (context.model_overrides, context.reasoning_efforts, context.credential) == ({}, {}, None)

    async def test_an_unreadable_model_key_refuses_the_turn(self, threads, monkeypatch):
        def down():
            raise OrgCredentialUnavailable("down")

        monkeypatch.setattr(request_llm_context, "get_org_llm_credential_from_context", down)

        with pytest.raises(OrgCredentialUnavailable):
            await read_request_llm_context()

    def test_an_inactive_context_keeps_the_boot_provider(self):
        provider = _identity_provider()
        assert RequestLLMContext().apply(provider) is provider


class TestTurnEffort:
    def test_no_stated_level_leaves_the_platform_efforts(self):
        efforts = {"agent": "medium", "vision": "low"}

        assert request_llm_context.with_turn_effort(efforts, None) is efforts

    def test_the_stated_level_wins_for_the_answering_group_only(self):
        efforts = {"agent": "medium", "vision": "low"}

        merged = request_llm_context.with_turn_effort(efforts, "high")

        assert merged == {"agent": "high", "vision": "low"}
        assert efforts["agent"] == "medium"

    async def test_read_applies_the_turn_level_over_a_failed_lookup(self):
        from agent.common.reasoning_settings import set_turn_reasoning_effort

        set_turn_reasoning_effort("low")
        try:
            with patch.object(request_llm_context, "get_reasoning_efforts", side_effect=RuntimeError("bff down")):
                efforts = await request_llm_context._read_reasoning_efforts()
        finally:
            set_turn_reasoning_effort(None)

        assert efforts == {"agent": "low"}
