from __future__ import annotations

from agent_testing.deep_chat import in_turn
from agent_testing.deep_chat import turn_context
from langgraph.store.memory import InMemoryStore

from agent.core.deep.backend import DRAFTS_KEY
from agent.core.deep.backend import NO_CONVERSATION
from agent.core.deep.backend import NO_SKILLS
from agent.core.deep.backend import chat_backend
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.head import PARTS
from agent.core.deep.head import PERSONAL_MEMORY_KEY
from agent.core.deep.head import SKILLS_KEY
from agent.skills import SkillRuntime
from agent.skills import parse_skill_md
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.filesystem import NO_DRAFTS
from agent.tools.documents.scratch import delete_conversation_scratch
from agent.tools.documents.scratch import read_scratch

SKILL = "---\nname: brandschutz\ndescription: Prüft den Brandschutz.\n---\n\n# Brandschutz\n\nSchritt eins.\n"


ME_FILE = PARTS["me.memory"].path


def _turn(store: InMemoryStore, conversation_id: str | None, *, skills=None, memory: str = "") -> ChatTurnContext:
    drafts = DraftBackend(store=store, conversation_id=conversation_id) if conversation_id else None
    extras = {DRAFTS_KEY: drafts, SKILLS_KEY: skills, PERSONAL_MEMORY_KEY: memory}
    return turn_context(conversation_id, **extras)


async def test_a_draft_of_conversation_a_is_never_visible_in_b():
    store = InMemoryStore()
    backend = chat_backend(store)
    a, b = _turn(store, "conv-a"), _turn(store, "conv-b")
    assert (await in_turn(a, lambda: backend.awrite("/drafts/befund.md", "# Befund\n\nA."))).error is None
    assert (await in_turn(a, lambda: backend.aread("/drafts/befund.md"))).file_data is not None
    assert (await in_turn(b, lambda: backend.aread("/drafts/befund.md"))).error
    listed = await in_turn(b, lambda: backend.als("/drafts/"))
    assert not [entry for entry in listed.entries or [] if "befund" in entry["path"]]


async def test_offloaded_results_and_history_stay_in_their_conversation_and_go_with_it():
    store = InMemoryStore()
    backend = chat_backend(store)
    a, b = _turn(store, "conv-a"), _turn(store, "conv-b")
    assert (await in_turn(a, lambda: backend.awrite("/large_tool_results/call-1", '{"rows": 3}'))).error is None
    assert (await in_turn(a, lambda: backend.awrite("/conversation_history/session.md", "earlier"))).error is None
    assert (await in_turn(b, lambda: backend.aread("/large_tool_results/call-1"))).error
    assert await read_scratch(store, "conv-a", "/large_tool_results/call-1") == b'{"rows": 3}'
    assert await read_scratch(store, "conv-b", "/large_tool_results/call-1") is None

    assert await delete_conversation_scratch(store, "conv-a") == 2
    assert await read_scratch(store, "conv-a", "/large_tool_results/call-1") is None


async def test_skills_of_one_turn_are_not_offered_to_another():
    store = InMemoryStore()
    backend = chat_backend(store)
    runtime = SkillRuntime([parse_skill_md(SKILL)])
    path = "/skills/brandschutz/SKILL.md"
    read = await in_turn(_turn(store, "conv-a", skills=runtime), lambda: backend.aread(path))
    assert read.error is None and "Schritt eins" in str(read.file_data)
    assert (await in_turn(_turn(store, "conv-b"), lambda: backend.aread(path))).error == NO_SKILLS


async def test_memory_is_read_from_the_turn_and_never_written(monkeypatch):
    monkeypatch.setattr("agent.core.deep.head.turn_personal_memory", lambda: None)
    store = InMemoryStore()
    backend = chat_backend(store)
    a = _turn(store, "conv-a", memory="Ich arbeite in Wien.")
    assert "Wien" in str((await in_turn(a, lambda: backend.aread(ME_FILE))).file_data)
    assert (await in_turn(a, lambda: backend.awrite(ME_FILE, "überschrieben"))).error
    assert (await in_turn(_turn(store, "conv-b"), lambda: backend.aread(ME_FILE))).error
    listed = await in_turn(a, lambda: backend.als("/context/me/"))
    assert [entry["path"] for entry in listed.entries] == ["/context/me/memory.md"]
    found = await in_turn(a, lambda: backend.agrep("Wien", path="/context/"))
    assert [match["path"] for match in found.matches] == ["/context/me/memory.md"]
    named = await in_turn(a, lambda: backend.aglob("**/*.md", path="/context/"))
    assert "/context/me/memory.md" in [match["path"] for match in named.matches]


async def test_a_turn_without_a_conversation_has_no_drafts_and_no_scratch():
    store = InMemoryStore()
    backend = chat_backend(store)
    nobody = _turn(store, None)
    assert (await in_turn(nobody, lambda: backend.awrite("/drafts/x.md", "# x"))).error == NO_DRAFTS
    assert (await in_turn(nobody, lambda: backend.awrite("/large_tool_results/c", "{}"))).error == NO_CONVERSATION


async def test_outside_a_turn_every_route_refuses():
    backend = chat_backend(InMemoryStore())
    assert (await backend.aread("/drafts/x.md")).error == NO_DRAFTS
    assert (await backend.aread("/large_tool_results/c")).error == NO_CONVERSATION
