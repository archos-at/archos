from __future__ import annotations

import pytest
from agent_testing.deep_prompt import turn_context
from agent_testing.deep_prompt import wire_text
from langchain_core.messages import BaseMessage

from agent.common.message_utils import content_to_text
from agent.common.prompt_caching import MAX_BLOCK_BREAKPOINTS
from agent.common.prompt_caching import TooManyBreakpointsError
from agent.common.prompt_caching import cached_context_message
from agent.common.prompt_caching import check_breakpoint_budget
from agent.common.prompt_caching import count_block_breakpoints
from agent.common.prompt_caching import prompt_cache_extra_body
from agent.core.deep.memory import HEAD_TAG
from agent.core.deep.memory import PERSONAL_MEMORY_KEY

PROFILE = "PROJECT_CONTEXT v1\n\nconfirmed:\n- name=Wohnbau\n" + ("- Inventar-Zeile\n" * 600)
PLAN = {"file_name": "Bebauungsplan_7.pdf", "shelf": "project", "tags": ["Bebauungsplan"]}


def _context(turn: int):
    context = turn_context(
        project_context=PROFILE,
        org_instructions="Kurz antworten.",
        user_info={"name": "Anna Weber"},
        focus_file_name=f"Plan {turn}.pdf",
        workspace_block="Arbeitsstand " * 150,
        available_documents=[PLAN] if turn >= 3 else [],
        in_flight_documents=[PLAN["file_name"]] if turn == 3 else None,
    )
    context.extras[PERSONAL_MEMORY_KEY] = "PERSONAL_MEMORY v1\n- mag Tabellen" + ("\n- duzt" if turn >= 2 else "")
    return context


async def _play(stack, turns: int) -> list[list[list[BaseMessage]]]:
    return [await stack.turn(_context(turn), f"Frage {turn}: Abstand zur Grundgrenze?") for turn in range(1, turns + 1)]


async def test_each_turn_extends_the_last_request_byte_for_byte_across_a_memory_write_and_an_upload(stack):
    played = await _play(stack, 4)
    for before, after in zip(played, played[1:], strict=False):
        last, first = wire_text(before[-1]), wire_text(after[0])
        assert first.startswith(last)
    updates = [m for m in played[-1][0][1:] if HEAD_TAG in m.additional_kwargs]
    assert len(updates) == 3
    assert "duzt" in content_to_text(updates[1].content)
    assert "Bebauungsplan_7.pdf" in content_to_text(updates[2].content)


async def test_the_cache_key_holds_and_the_breakpoints_are_static_and_head(stack):
    played = await _play(stack, 3)
    requests = [request for turn in played for request in turn]
    keys = {
        prompt_cache_extra_body(request, {}, organization_id="org-1", model="anthropic/claude-sonnet-4.6")[
            "prompt_cache_key"
        ]
        for request in requests
    }
    assert len(keys) == 1
    for request in requests:
        assert count_block_breakpoints(request) == 2
        assert "cache_control" in request[0].content[0]
        assert content_to_text(request[1].content).startswith("<conversation_context>")
        check_breakpoint_budget(request)


def test_a_fifth_breakpoint_is_refused_before_it_reaches_a_provider():
    request = [cached_context_message(str(i)) for i in range(MAX_BLOCK_BREAKPOINTS + 1)]
    with pytest.raises(TooManyBreakpointsError):
        check_breakpoint_budget(request)
