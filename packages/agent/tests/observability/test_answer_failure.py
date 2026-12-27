from __future__ import annotations

import httpx
import pytest

from agent.common.cost_tracking import BudgetExceededError
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.observability import answer_failure


class _Status(Exception):
    def __init__(self, status_code):
        super().__init__(f"status {status_code}")
        self.status_code = status_code


_KEY_SPENT = _Status(403)
_KEY_SPENT.body = {"code": 403, "metadata": {"limit_source": "openrouter_key_limit"}}


def _wrapped(inner):
    try:
        raise RuntimeError("workflow failed") from inner
    except RuntimeError as outer:
        return outer


@pytest.mark.parametrize(
    ("exc", "reason"),
    [
        (_Status(402), "provider_credits"),
        (_wrapped(_Status(402)), "provider_credits"),
        (_wrapped(OrgCredentialUnavailable("no key")), "office_key_unavailable"),
        (_KEY_SPENT, "office_key_limit"),
        (_wrapped(_KEY_SPENT), "office_key_limit"),
        (BudgetExceededError("organization"), "budget"),
        (TimeoutError(), "timeout"),
        (httpx.ReadTimeout("slow"), "timeout"),
        (_Status(500), "provider_error"),
        (ValueError("boom"), "workflow_error"),
    ],
)
def test_reason_for(exc, reason):
    assert answer_failure.reason_for(exc) == reason


def test_reason_for_text():
    assert answer_failure.reason_for_text("Error code: 402 - Insufficient credits") == "provider_credits"
    assert answer_failure.reason_for_text("403 {'limit_source': 'openrouter_key_limit'}") == "office_key_limit"
    assert answer_failure.reason_for_text("403 OrgCredentialUnavailable: no key") == "office_key_unavailable"
    assert answer_failure.reason_for_text("turn_deadline_exceeded: 300s") == "timeout"
    assert answer_failure.reason_for_text(None) == "workflow_error"
