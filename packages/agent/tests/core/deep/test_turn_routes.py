from __future__ import annotations

from langgraph.store.memory import InMemoryStore

from agent.common import LLMProvider
from agent.core.deep.backend import NO_CONVERSATION
from agent.core.deep.backend import NO_SKILLS
from agent.core.deep.backend import ChatBackend
from agent.core.deep.runtime import DeepTurn
from agent.core.deep.runtime import bound_deep_turn
from agent.skills import SkillRuntime
from agent.skills import parse_skill_md
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.filesystem import NO_DRAFTS
from agent.tools.documents.scratch import delete_conversation_scratch
from agent.tools.documents.scratch import read_scratch

SKILL = "---\nname: brandschutz\ndescription: Prüft den Brandschutz.\n---\n\n# Brandschutz\n\nSchritt eins.\n"


def _turn(store: InMemoryStore, conversation_id: str | None, *, skills=None, memory=None) -> DeepTurn:
    drafts = DraftBackend(store=store, conversation_id=conversation_id) if conversation_id else None
    return DeepTurn(
        conversation_id=conversation_id, provider=LLMProvider(), drafts=drafts, skills=skills, memory_files=memory or {}
    )


async def test_a_draft_of_conversation_a_is_never_visible_in_b():
    store = InMemoryStore()
    backend = ChatBackend(store=store)
    with bound_deep_turn(_turn(store, "conv-a")):
        assert (await backend.awrite("/drafts/befund.md", "# Befund\n\nA.")).error is None
        assert (await backend.aread("/drafts/befund.md")).file_data is not None
    with bound_deep_turn(_turn(store, "conv-b")):
        assert (await backend.aread("/drafts/befund.md")).error
        listed = await backend.als("/drafts/")
        assert not [entry for entry in listed.entries or [] if "befund" in entry["path"]]


async def test_offloaded_results_and_history_stay_in_their_conversation_and_go_with_it():
    store = InMemoryStore()
    backend = ChatBackend(store=store)
    with bound_deep_turn(_turn(store, "conv-a")):
        assert (await backend.awrite("/large_tool_results/call-1", '{"rows": 3}')).error is None
        assert (await backend.awrite("/conversation_history/session.md", "earlier")).error is None
    with bound_deep_turn(_turn(store, "conv-b")):
        assert (await backend.aread("/large_tool_results/call-1")).error
    assert await read_scratch(store, "conv-a", "/large_tool_results/call-1") == b'{"rows": 3}'
    assert await read_scratch(store, "conv-b", "/large_tool_results/call-1") is None

    assert await delete_conversation_scratch(store, "conv-a") == 2
    assert await read_scratch(store, "conv-a", "/large_tool_results/call-1") is None


async def test_skills_of_one_turn_are_not_offered_to_another():
    store = InMemoryStore()
    backend = ChatBackend(store=store)
    runtime = SkillRuntime.office([parse_skill_md(SKILL)])
    with bound_deep_turn(_turn(store, "conv-a", skills=runtime)):
        read = await backend.aread("/skills/office/brandschutz/SKILL.md")
        assert read.error is None and "Schritt eins" in str(read.file_data)
    with bound_deep_turn(_turn(store, "conv-b")):
        assert (await backend.aread("/skills/office/brandschutz/SKILL.md")).error == NO_SKILLS


async def test_memory_is_read_from_the_turn_and_never_written():
    store = InMemoryStore()
    backend = ChatBackend(store=store)
    with bound_deep_turn(_turn(store, "conv-a", memory={"me.md": "Ich arbeite in Wien."})):
        assert "Wien" in str((await backend.aread("/memory/me.md")).file_data)
        assert (await backend.awrite("/memory/me.md", "überschrieben")).error
    with bound_deep_turn(_turn(store, "conv-b")):
        assert (await backend.aread("/memory/me.md")).error


async def test_a_turn_without_a_conversation_has_no_drafts_and_no_scratch():
    store = InMemoryStore()
    backend = ChatBackend(store=store)
    with bound_deep_turn(_turn(store, None)):
        assert (await backend.awrite("/drafts/x.md", "# x")).error == NO_DRAFTS
        assert (await backend.awrite("/large_tool_results/c", "{}")).error == NO_CONVERSATION
