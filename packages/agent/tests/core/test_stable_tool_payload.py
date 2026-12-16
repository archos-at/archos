from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

from langchain_core.tools import tool
from langchain_core.utils.function_calling import convert_to_openai_tool

from agent.common import tool_scope
from agent.common import turn_file_kinds
from agent.core.deep.middleware.guards import OUT_OF_SCOPE
from agent.core.deep.middleware.guards import refusal_for
from agent.core.register import ResearchAgentConfig
from agent.core.register import _load_tools
from agent.tools.execute.description import execute_description
from tests.provider_doubles import NAT_LLM_CONFIG
from tests.provider_doubles import nat_langchain_client


@tool(description="Search the OIB knowledge corpus.")
def knowledge_search(query: str) -> str:
    return query


@tool(description="Query the project's IFC model.")
def bim_model_query(question: str) -> str:
    return question


@tool(description="Measure the project's DXF drawing.")
def dxf_measure(question: str) -> str:
    return question


@tool(description=execute_description([dxf_measure, bim_model_query]))
def execute(code: str) -> str:
    return code


NAMES = ["knowledge_search", "bim_model_query", "execute", "dxf_measure"]
TOOLS = {
    "knowledge_search": knowledge_search,
    "bim_model_query": bim_model_query,
    "execute": execute,
    "dxf_measure": dxf_measure,
}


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


def _refusals(monkeypatch, project, kinds) -> dict[str, str]:
    monkeypatch.setattr(tool_scope, "get_project_id_from_context", lambda: project)
    turn_file_kinds.set_stated(kinds)
    try:
        return tool_scope.scope_refusals(list(TOOLS.values()))
    finally:
        turn_file_kinds.set_stated(None)


class TestWhatATurnMayNotRunIsRefusedAtCallTime:
    def test_with_its_reason(self, monkeypatch):
        assert _refusals(monkeypatch, None, None) == {"bim_model_query": tool_scope.NO_PROJECT}
        assert _refusals(monkeypatch, "p-1", frozenset({"dxf"})) == {
            "bim_model_query": tool_scope.NO_FILE_OF_KIND["ifc"]
        }


class TestADoorCallOfTheModelQueryIsScopedLikeTheNamedToolWas:
    DOOR = SimpleNamespace(name="call_operation")

    @staticmethod
    def _call(operation: str) -> dict:
        return {"name": "call_operation", "args": {"name": operation, "input": {}}}

    def test_outside_a_project_or_without_an_ifc_model_it_is_refused_with_the_same_reason(self, monkeypatch):
        monkeypatch.setattr(tool_scope, "get_project_id_from_context", lambda: None)
        assert tool_scope.scope_refusals([self.DOOR])["bim_model_query"] == tool_scope.NO_PROJECT

        monkeypatch.setattr(tool_scope, "get_project_id_from_context", lambda: "p-1")
        turn_file_kinds.set_stated(frozenset({"dxf"}))
        try:
            assert tool_scope.scope_refusals([self.DOOR])["bim_model_query"] == tool_scope.NO_FILE_OF_KIND["ifc"]
        finally:
            turn_file_kinds.set_stated(None)

    def test_in_a_project_with_an_ifc_model_it_passes_and_the_door_itself_is_never_refused(self, monkeypatch):
        monkeypatch.setattr(tool_scope, "get_project_id_from_context", lambda: "p-1")
        turn_file_kinds.set_stated(frozenset({"ifc"}))
        try:
            assert "bim_model_query" not in tool_scope.scope_refusals([self.DOOR])
            assert tool_scope.tools_in_scope([self.DOOR]) == [self.DOOR]
        finally:
            turn_file_kinds.set_stated(None)

    def test_the_guard_refuses_the_door_call_of_that_operation_and_lets_another_through(self, monkeypatch):
        monkeypatch.setattr(tool_scope, "get_project_id_from_context", lambda: None)
        refused = tool_scope.scope_refusals([self.DOOR])
        refusal = refusal_for(SimpleNamespace(extras={OUT_OF_SCOPE: refused}))

        assert refusal(self._call("bim-model-query")) == tool_scope.NO_PROJECT
        assert refusal(self._call("project-get")) is None
