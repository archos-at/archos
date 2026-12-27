from __future__ import annotations

from agent.auth.request_identity import get_current_user
from agent.auth.request_identity import headless_turn_requested
from agent.auth.request_identity import user_context


def test_a_bound_caller_is_read_back_and_unbound_after():
    with user_context({"type": "internal", "headless": True}):
        assert headless_turn_requested() is True
    assert headless_turn_requested() is False


def test_the_api_tier_reads_the_same_context_the_agent_tier_does():
    from agent_host.auth import get_current_user as api_get_current_user
    from agent_host.auth.middleware import user_context as middleware_user_context

    with middleware_user_context({"type": "jwt", "sub": "user-1"}):
        assert get_current_user() == {"type": "jwt", "sub": "user-1"}
        assert api_get_current_user() == {"type": "jwt", "sub": "user-1"}
