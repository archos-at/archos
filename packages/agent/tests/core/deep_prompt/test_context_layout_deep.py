from __future__ import annotations

from datetime import datetime

import pytest
from agent_testing.deep_prompt import TOOL_NAMES
from agent_testing.deep_prompt import turn_context
from langchain_core.messages import HumanMessage

from agent.common.message_utils import content_to_text
from agent.core.deep import memory as deep_memory
from agent.core.deep.memory import HEAD_TAG
from agent.core.deep.memory import head_messages
from agent.core.deep.middleware import prompt as deep_prompt
from agent.core.deep.middleware.prompt import OFFICE_KEY
from agent.core.deep.middleware.prompt import render_turn_note
from agent.core.deep.middleware.prompt import turn_messages
from agent.core.deep.middleware.prompt import with_static_block

DROPPED = {
    "skills_block": "the catalog rides the conversation head (/skills/ section), once per conversation",
    "card_shapes_block": "decide.turn is gone; the card index is in the static prompt",
    "already_read_block": "the history is append-only and says what was read",
    "drafting_enabled": "write_file is always bound and refuses without a conversation",
    "reference_projects": "project_lookup ranks the office's projects itself",
    "deep_research_enabled": "the deep-research subagent's gate answers a disallowed call",
    "confined": "the deep-research gate and the confined tools refuse; nothing to tell in advance",
    "available_documents": "ls and glob list the files; a listing is a tool call, not a prompt block",
    "document_inventory": "as available_documents",
}
PROFILE = "PROJECT_CONTEXT v1\n\nconfirmed:\n- name=Wohnbau"


class _Day(datetime):
    day = 1

    @classmethod
    def now(cls, tz=None):
        return datetime(2026, 10, cls.day, 9, 30)


@pytest.fixture(autouse=True)
def _clock(monkeypatch):
    monkeypatch.setattr(deep_prompt, "datetime", _Day)
    monkeypatch.setattr(deep_memory, "turn_personal_memory", lambda: "PERSONAL_MEMORY v1\n- mag kurze Antworten")


def _context(notes: list[str], **turn):
    memory = "PROJECT_MEMORY v1\n" + "\n".join(notes)
    defaults = dict(
        project_context=f"{PROFILE}\n\n{memory}",
        org_instructions="Kurz antworten.",
        platform_lessons="- Abstand immer mit Fundstelle.",
        available_documents=[{"file_name": "Grundriss_EG.pdf", "shelf": "project"}],
    )
    return turn_context(**{**defaults, **turn})


def _head(context) -> str:
    (head,) = head_messages(context, [])
    return content_to_text(head.content)


def test_each_value_reaches_the_model_once_and_a_dropped_one_never():
    context = _context(
        ["- [fact | high | unverified] GK 4"],
        user_info={"name": "Anna Weber"},
        focus_file_name="Grundriss_EG.pdf",
        workspace_block="project: p-1",
        reference_projects="- Wohnbau Graz (id p1): 2019",
        in_flight_documents=["Schnitt_AA.pdf"],
        confined=True,
    )
    sent = "".join(content_to_text(m.content) for m in turn_messages(context, [], HumanMessage("Frage"), TOOL_NAMES))
    for text in ("2026-10-01", "Anna Weber", "Grundriss_EG.pdf", "p-1", "Schnitt_AA.pdf", "GK 4"):
        assert text in sent, text
    for text in ("name=Wohnbau", "Abstand immer mit Fundstelle", "mag kurze Antworten"):
        assert sent.count(text) == 1, text
    blocks = with_static_block(None, "STATIC", context.extras[OFFICE_KEY]).content
    system = content_to_text(blocks)
    assert "Kurz antworten." not in sent and system.count("Kurz antworten.") == 1
    assert blocks[0]["text"] == "STATIC" and blocks[1]["text"].startswith("<office_instructions>")
    for text in ("Wohnbau Graz", "restricted_conversation", "deep_research_off"):
        assert text not in sent, text


def test_the_head_is_the_same_bytes_for_another_question_asker_and_ranking():
    notes = ["- [fact | high | unverified] GK 4", "- [fact | high | unverified] Tiefgarage geplant"]
    one = _context(notes, user_info={"name": "Anna Weber"})
    two = _context(list(reversed(notes)), user_info={"name": "Ben Huber"}, focus_file_name="Schnitt.pdf")
    assert _head(one) == _head(two)
    for text in ("GK 4", "Tiefgarage", "PROJECT_MEMORY v1", "Anna Weber"):
        assert text not in _head(one), text
    note = render_turn_note(one, TOOL_NAMES)
    assert "GK 4" in note and "is what you concluded earlier" in note
    assert note != render_turn_note(two, TOOL_NAMES)


def test_the_head_and_the_note_are_stored_messages_before_the_question():
    question = HumanMessage("Wie hoch darf ich bauen?")
    head, note, asked = turn_messages(_context([]), [], question, TOOL_NAMES)
    assert HEAD_TAG in head.additional_kwargs
    assert content_to_text(note.content).startswith("<turn_context>")
    assert asked is question


def test_an_office_without_instructions_gets_the_static_prompt_alone():
    context = _context([], org_instructions=None)
    turn_messages(context, [], HumanMessage("Frage"), TOOL_NAMES)
    system = with_static_block(None, "STATIC", context.extras[OFFICE_KEY])
    assert content_to_text(system.content) == "STATIC" and len(system.content) == 1
