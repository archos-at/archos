from __future__ import annotations

from agent_testing.deep_outer import Person
from agent_testing.deep_outer import call
from agent_testing.deep_outer import outer_agent
from agent_testing.deep_outer import run_turn
from agent_testing.deep_outer import scripted
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.core.ask_user import ASK_USER
from agent.core.ask_user import deep_ask_user_tool


def _round(*calls: dict) -> AIMessage:
    return AIMessage(content="", tool_calls=list(calls))


class TestTheResumedLegKeepsTheTurnsBindings:
    async def test_a_tool_after_the_answer_reads_the_turns_context_vars(self):
        from agent.common.steering import SteerInbox
        from agent.common.steering import bind_steer_inbox
        from agent.common.steering import current_steer_inbox
        from agent.common.steering import unbind_steer_inbox

        seen: list[object] = []

        @tool("probe", description="Read the turn's bindings.")
        def probe() -> str:
            seen.append(current_steer_inbox())
            return "ok"

        ask = call(ASK_USER, "a1", question="Welches Geschoss?", options=["EG", "OG"])
        model = scripted(_round(ask), _round(call("probe", "x1")), AIMessage("Fertig."))
        inbox = SteerInbox()
        token = bind_steer_inbox(inbox)
        try:
            await run_turn(outer_agent(model, [probe, deep_ask_user_tool]), "Frage?", person=Person("EG"))
        finally:
            unbind_steer_inbox(token)

        assert seen == [inbox]
