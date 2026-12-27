from __future__ import annotations

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.tools import tool


@tool(description="Run a script in the code runner; it may call the agent's tools.")
def execute(code: str) -> str:
    return f"ran {len(code)} characters"


@tool(description="Look up a project.")
def project_lookup(name: str) -> str:
    return f"project {name}"


async def test_every_bound_tool_reaches_the_model_even_the_execute_deepagents_drops_by_name():
    model = ScriptedChatModel(script=[AIMessage(content="Fertig.")])
    chat = deep_harness(model, [execute, project_lookup])

    await chat.turn("Mach daraus ein PDF.")

    [payload] = model.tool_payloads
    names = [entry["function"]["name"] for entry in payload]
    assert names[-2:] == ["execute", "project_lookup"]


class _Request:
    def __init__(self, tools: list) -> None:
        self.tools = tools

    def override(self, tools: list) -> _Request:
        return _Request(tools)


async def test_a_call_made_tool_free_on_purpose_stays_tool_free():
    from agent.core.deep.middleware.guards import BoundToolsMiddleware

    seen: list[list] = []

    async def answer(request: _Request) -> None:
        seen.append(request.tools)

    await BoundToolsMiddleware((execute, project_lookup)).awrap_model_call(_Request([]), answer)

    assert seen == [[]]
