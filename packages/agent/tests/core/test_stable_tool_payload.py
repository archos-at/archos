from __future__ import annotations

import json
from unittest.mock import AsyncMock
from unittest.mock import MagicMock
from unittest.mock import patch

from langchain_core.messages import HumanMessage
from langchain_core.tools import tool
from langchain_core.utils.function_calling import convert_to_openai_tool

import agent.core.register as register_module
from agent.core import turn_tools
from agent.core.models import ResearchAgentState
from agent.core.register import ResearchAgentConfig
from agent.core.register import _load_tools
from agent.core.register import research_agent
from agent.tools.execute.description import execute_description
from agent.tools.execute.turn_scope import offer_to_code
from tests.provider_doubles import NAT_LLM_CONFIG
from tests.provider_doubles import nat_langchain_client


@tool(description="Search the OIB knowledge corpus.")
def knowledge_search(query: str) -> str:
    return query


@tool(description="Query the project's IFC model.")
def ifc_query(question: str) -> str:
    return question


@tool(description="Measure the project's DXF drawing.")
def dxf_measure(question: str) -> str:
    return question


@tool(description=execute_description(["dxf_measure", "ifc_query"]))
def execute(code: str) -> str:
    return code


NAMES = ["knowledge_search", "ifc_query", "execute", "dxf_measure"]
TOOLS = {"knowledge_search": knowledge_search, "ifc_query": ifc_query, "execute": execute, "dxf_measure": dxf_measure}


class _Builder:
    def __init__(self, order: list[str]):
        self.order = order

    async def get_tools(self, tool_names, wrapper_type):
        return [TOOLS[name] for name in self.order if name in tool_names]

    async def get_llm(self, ref, wrapper_type):
        return nat_langchain_client(MagicMock())

    def get_llm_config(self, ref):
        return NAT_LLM_CONFIG


def _payload(tools) -> str:
    return json.dumps([convert_to_openai_tool(t) for t in tools], ensure_ascii=False)


class TestTheToolOrderIsTheNameOrder:
    async def test_whatever_order_the_builder_hands_them_in(self):
        """NAT's function groups iterate a set, so the order the builder returns differs per hash seed."""
        config = ResearchAgentConfig(llm="research_llm", tools=NAMES, skills_enabled=False)
        one = await _load_tools(config, _Builder(NAMES))
        other = await _load_tools(config, _Builder(list(reversed(NAMES))))

        assert [t.name for t in one] == sorted(NAMES)
        assert _payload(one) == _payload(other)


async def _bound_in_two_turns(monkeypatch, scopes) -> list:
    agent = MagicMock()
    agent.run = AsyncMock(side_effect=lambda state, turn=None: state)
    offer_to_code(["dxf_measure", "ifc_query"])
    turns = []
    with (
        patch.object(register_module, "ChatAgent", return_value=agent),
        patch.object(register_module, "get_organization_id_from_context", return_value="org-1"),
    ):
        gen = research_agent.__wrapped__(
            ResearchAgentConfig(llm="research_llm", tools=NAMES, skills_enabled=False, turn_decisions=False),
            _Builder(NAMES),
        )
        info = await gen.__anext__()
        for project, kinds in scopes:
            monkeypatch.setattr(turn_tools, "get_project_id_from_context", lambda project=project: project)
            turn_tools.set_project_models(kinds)
            try:
                await info.single_fn(ResearchAgentState(messages=[HumanMessage(content="Wie hoch ist das Haus?")]))
            finally:
                turn_tools.set_project_models(None)
            turns.append(agent.run.await_args.kwargs["turn"])
        await gen.aclose()
    offer_to_code([])
    return turns


class TestEveryTurnBindsTheSameTools:
    async def test_two_turns_with_different_scopes_send_byte_identical_tools(self, monkeypatch):
        outside, with_ifc = await _bound_in_two_turns(monkeypatch, [(None, None), ("p-1", frozenset({"ifc"}))])

        assert _payload(outside.tools) == _payload(with_ifc.tools)
        assert [t.name for t in outside.tools] == sorted(NAMES)

    async def test_the_execute_description_does_not_follow_the_scope(self, monkeypatch):
        outside, with_dxf = await _bound_in_two_turns(monkeypatch, [(None, None), ("p-1", frozenset({"dxf"}))])

        described = [next(t for t in turn.tools if t.name == "execute").description for turn in (outside, with_dxf)]
        assert described[0] == described[1]
        assert "dxf_measure" in described[0] and "ifc_query" in described[0]

    async def test_what_the_turn_may_not_run_is_refused_at_call_time_with_its_reason(self, monkeypatch):
        outside, with_dxf = await _bound_in_two_turns(monkeypatch, [(None, None), ("p-1", frozenset({"dxf"}))])

        assert outside.out_of_scope == {"ifc_query": turn_tools.NO_PROJECT}
        assert with_dxf.out_of_scope == {"ifc_query": turn_tools.NO_FILE_OF_KIND["ifc"]}
