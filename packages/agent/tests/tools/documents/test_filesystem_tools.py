from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest
from deepagents.backends import CompositeBackend
from langgraph.store.memory import InMemoryStore

from agent.common import data_sources
from agent.common import tool_calls
from agent.core.deep.backend import _AtTheDoor
from agent.skills import SKILLS_ROOT
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.draft_store import draft_namespace
from agent.tools.documents.filesystem import _DraftRoute
from agent.tools.documents.tools import chat_filesystem

PATH = "/project/Gutachten/Brandschutzkonzept.pdf.md"


@pytest.fixture
def drafts() -> DraftBackend:
    return DraftBackend(store=InMemoryStore(), conversation_id="conv-1")


def _tools(drafts: DraftBackend, skills=None) -> dict:
    routes = {DRAFT_ROOT: _DraftRoute(drafts), **({SKILLS_ROOT: skills} if skills is not None else {})}
    backend = CompositeBackend(default=_AtTheDoor(), routes=routes, artifacts_root="/")
    return {tool.name: tool for tool in chat_filesystem(backend, evict_tokens=20_000).tools}


async def _call(tools: dict, name: str, **args):
    runtime = SimpleNamespace(tool_call_id=f"call-{uuid4().hex[:6]}", state={}, context=None, store=None, config={})
    return await tools[name].coroutine(runtime=runtime, **args)


class TestTheDrafts:
    async def test_write_read_edit_go_through_the_route_with_their_keys_unchanged(self, drafts: DraftBackend) -> None:
        tools = _tools(drafts)
        written = await _call(tools, "write_file", file_path="/drafts/vermerk.md", content="# Vermerk\nalt")
        assert written.status != "error", written.content
        edited = await _call(tools, "edit_file", file_path="/drafts/vermerk.md", old_string="alt", new_string="neu")
        assert edited.status != "error", edited.content
        read = await _call(tools, "read_file", file_path="/drafts/vermerk.md")
        assert read.content.startswith("@@ lines") and "neu" in read.content
        listed = await _call(tools, "ls", path="/drafts/")
        assert "/drafts/vermerk.md" in listed.content
        keys = [item.key for item in await drafts._get_store().asearch(draft_namespace("conv-1"))]
        assert keys == ["/drafts/vermerk.md"]

    async def test_nothing_outside_the_drafts_is_writable(self, drafts: DraftBackend) -> None:
        refused = await _call(_tools(drafts), "write_file", file_path="/project/x.md", content="x")
        assert refused.status == "error" and "permission denied" in refused.content

    async def test_a_drafts_grep_is_the_stock_literal_grep(self, drafts: DraftBackend) -> None:
        tools = _tools(drafts)
        await _call(tools, "write_file", file_path="/drafts/a.md", content="# A\nFluchtweg hier")
        found = await _call(tools, "grep", pattern="Fluchtweg", path="/drafts/")
        assert "/drafts/a.md" in found.content and found.artifact is None


class TestTheRound:
    def test_the_knowledge_toggle_refuses_the_estate_and_keeps_the_drafts(self, monkeypatch) -> None:
        monkeypatch.setattr(data_sources, "get_source_id_for_tool", {"knowledge_search": "knowledge_layer"}.get)
        monkeypatch.setattr(data_sources, "get_source", lambda _id: None)
        off = {"knowledge_layer"}
        assert data_sources.disabled_source_notice("read_file", off, {"file_path": PATH}) is not None
        assert data_sources.disabled_source_notice("read_file", off, {"file_path": "/drafts/a.md"}) is None
        assert data_sources.disabled_source_notice("ls", off, {"path": "/drafts/"}) is None
        assert data_sources.disabled_source_notice("write_file", off, {"file_path": "/drafts/a.md"}) is None

    def test_an_estate_read_is_a_retrieval_round_and_a_draft_read_is_not(self) -> None:
        assert tool_calls.is_retrieval_round([{"name": "read_file", "args": {"file_path": PATH}}])
        assert not tool_calls.is_retrieval_round([{"name": "read_file", "args": {"file_path": "/drafts/a.md"}}])


class TestTheSkillsRoute:
    async def test_a_skill_reads_through_the_stock_tool(self, drafts: DraftBackend) -> None:
        from agent.skills.backend import SkillsBackend
        from agent.skills.models import Skill

        skill = Skill(
            name="fire-safety", description="Brandschutz.", body="# Brandschutz\n\nErst die GK.", origin="org"
        )
        tools = _tools(drafts, SkillsBackend((skill,)))
        read = await _call(tools, "read_file", file_path="/skills/fire-safety/SKILL.md", limit=1000)
        assert read.status != "error", read.content
        assert "Erst die GK." in read.content and read.artifact is None

    def test_a_skill_read_is_no_source_and_no_toggle(self, monkeypatch) -> None:
        monkeypatch.setattr(data_sources, "get_source_id_for_tool", {"knowledge_search": "knowledge_layer"}.get)
        args = {"file_path": "/skills/fire-safety/SKILL.md"}
        assert data_sources.source_id_for_call("read_file", args) is None
        assert data_sources.disabled_source_notice("read_file", {"knowledge_layer"}, args) is None


class TestKnowledgeSearchPath:
    def test_a_path_compiles_to_shelf_folder_and_file(self) -> None:
        from knowledge_layer.search import path_scope

        assert path_scope("/project/Gutachten/", None, None, None) == ("project", "Gutachten", None)
        assert path_scope("/office/", None, None, None) == ("office", None, None)
        assert path_scope("/law/oib/oib-rl_2.pdf.md", None, None, None) == ("base", None, "oib-rl_2.pdf")
        assert path_scope("/project/A/x.pdf.md", None, "B", None) == ("project", "B", "x.pdf")
        assert path_scope("/", "office", None, None) == ("office", None, None)

    @pytest.mark.parametrize("path", ["/drafts/a.md", "project/x", "/nowhere/"])
    def test_a_path_that_names_no_place_is_refused(self, path: str) -> None:
        from knowledge_layer.search import path_scope

        with pytest.raises(ValueError):
            path_scope(path, None, None, None)
