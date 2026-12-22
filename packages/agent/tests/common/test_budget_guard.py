from __future__ import annotations

import threading

import pytest
from langchain_core.callbacks.manager import handle_event
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.outputs import LLMResult

from agent.common.budget_guard import BudgetGuardCallback
from agent.common.budget_guard import RunBudgetExceededError
from agent.common.budget_guard import _BudgetTracker
from agent.common.budget_guard import _extract_completion_tokens
from agent.common.budget_guard import create_budget_guard_callback


def _result_with_usage_metadata(output_tokens: int) -> LLMResult:
    message = AIMessage(
        content="answer",
        usage_metadata={"input_tokens": 10, "output_tokens": output_tokens, "total_tokens": 10 + output_tokens},
    )
    return LLMResult(generations=[[ChatGeneration(message=message)]])


def _result_with_token_usage_metadata(completion_tokens: int) -> LLMResult:
    message = AIMessage(
        content="answer",
        response_metadata={"token_usage": {"prompt_tokens": 5, "completion_tokens": completion_tokens}},
    )
    return LLMResult(generations=[[ChatGeneration(message=message)]])


class TestCreateBudgetGuardCallback:
    @pytest.mark.parametrize("value", [None, "", "   ", "0", "-5", "not-a-number"])
    def test_no_usable_ceiling_means_no_guard(self, monkeypatch, value):
        monkeypatch.delenv("MAX_RUN_COMPLETION_TOKENS", raising=False)
        if value is not None:
            monkeypatch.setenv("MAX_RUN_COMPLETION_TOKENS", value)
        assert create_budget_guard_callback() is None

    def test_the_env_ceiling_is_the_one_enforced(self, monkeypatch):
        monkeypatch.setenv("MAX_RUN_COMPLETION_TOKENS", "  1000  ")
        callback = create_budget_guard_callback()
        assert callback is not None
        callback.on_llm_end(_result_with_usage_metadata(1000))
        callback.on_llm_start(serialized={}, prompts=["at the ceiling"])
        callback.on_llm_end(_result_with_usage_metadata(1))
        with pytest.raises(RunBudgetExceededError) as exceeded:
            callback.on_llm_start(serialized={}, prompts=["past it"])
        assert (exceeded.value.used, exceeded.value.ceiling) == (1001, 1000)


class TestExtractCompletionTokens:
    def test_prefers_usage_metadata(self):
        assert _extract_completion_tokens(_result_with_usage_metadata(123)) == 123

    def test_falls_back_to_token_usage(self):
        assert _extract_completion_tokens(_result_with_token_usage_metadata(77)) == 77

    def test_malformed_response_never_raises(self):
        assert _extract_completion_tokens(object()) == 0


class TestBudgetTracker:
    def test_exact_ceiling_does_not_exceed(self):
        tracker = _BudgetTracker(ceiling=1000)
        tracker.add_completion_tokens(1000)
        tracker.check()  # must not raise

    def test_concurrent_accumulation_is_thread_safe(self):
        tracker = _BudgetTracker(ceiling=10**9)  # effectively disabled ceiling, just testing accumulation
        workers = 6
        adds_per_worker = 2000
        tokens_per_add = 7

        def _worker():
            for _ in range(adds_per_worker):
                tracker.add_completion_tokens(tokens_per_add)

        threads = [threading.Thread(target=_worker) for _ in range(workers)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        assert tracker.completion_tokens == workers * adds_per_worker * tokens_per_add


class TestBudgetGuardCallback:
    def test_on_chat_model_start_also_checks_ceiling(self):
        callback = BudgetGuardCallback(_BudgetTracker(ceiling=100))
        callback.on_llm_end(_result_with_usage_metadata(500))
        with pytest.raises(RunBudgetExceededError):
            callback.on_chat_model_start(serialized={}, messages=[[]])

    def test_shared_tracker_across_copies_enforces_job_wide_ceiling(self):
        tracker = _BudgetTracker(ceiling=100)
        orchestrator_cb = BudgetGuardCallback(tracker)
        worker_cb = BudgetGuardCallback(tracker)  # shares the same tracker, as create_budget_guard_callback's

        orchestrator_cb.on_llm_end(_result_with_usage_metadata(60))
        worker_cb.on_llm_end(_result_with_usage_metadata(60))

        assert tracker.completion_tokens == 120
        with pytest.raises(RunBudgetExceededError):
            worker_cb.on_llm_start(serialized={}, prompts=["over budget"])
        with pytest.raises(RunBudgetExceededError):
            orchestrator_cb.on_llm_start(serialized={}, prompts=["also over budget"])


class TestBudgetGuardCallbackPropagatesThroughLangChain:
    def test_handle_event_reraises_budget_exceeded(self):
        callback = BudgetGuardCallback(_BudgetTracker(ceiling=10))
        callback.on_llm_end(_result_with_usage_metadata(50))

        with pytest.raises(RunBudgetExceededError):
            handle_event([callback], "on_llm_start", None, {}, ["prompt"])
