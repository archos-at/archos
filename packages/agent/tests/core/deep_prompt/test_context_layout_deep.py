from __future__ import annotations

from datetime import datetime

import pytest
from agent_testing.deep_prompt import TOOL_NAMES
from agent_testing.deep_prompt import turn_context
from langchain_core.messages import HumanMessage

from agent.common.message_utils import content_to_text
from agent.common.prompt_caching import CACHE_CONTROL_FIELD
from agent.core.deep import head as deep_head
from agent.core.deep.head import BLOCKS_TAG
from agent.core.deep.head import HEAD_PARTS
from agent.core.deep.head import HEAD_TAG
from agent.core.deep.head import HEAD_VALUES
from agent.core.deep.head import head_messages
from agent.core.deep.middleware import prompt as deep_prompt
from agent.core.deep.middleware.prompt import NOTE_VALUES
from agent.core.deep.middleware.prompt import OFFICE_KEY
from agent.core.deep.middleware.prompt import SYSTEM_VALUES
from agent.core.deep.middleware.prompt import render_turn_note
from agent.core.deep.middleware.prompt import turn_messages
from agent.core.deep.middleware.prompt import with_static_block

DROPPED = {
    "skills_block": "the catalog rides the conversation head (/skills/ section), once per conversation",
    "card_shapes_block": "decide.turn is gone; the card index is in the static prompt",
    "already_read_block": "the history is append-only and says what was read",
    "drafting_enabled": "write_file is always bound and refuses without a conversation",
    "reference_projects": "cross-project-search ranks the office's projects itself",
    "deep_research_enabled": "the deep-research subagent's gate answers a disallowed call",
    "confined": "the deep-research gate and the confined tools refuse; nothing to tell in advance",
    "available_documents": "ls and glob list the shelves; only the names attached to this chat stand in the note",
    "document_inventory": "as available_documents",
}
PROFILE = "PROJECT_CONTEXT v1\n\nconfirmed:\n- name=Wohnbau"
STANDING = 'PROJECT_MEMORY v1\n- ["Tiefgarage" | decision | high | unverified] "Tiefgarage geplant"'
OWNERS = {
    "platform": "/context/platform/",
    "office": ("/context/office/", "/skills/"),
    "project": "/context/project/",
    "conversation": "/context/conversation/",
    "me": "/context/me/",
}


class _Day(datetime):
    day = 1

    @classmethod
    def now(cls, tz=None):
        return datetime(2026, 10, cls.day, 9, 30)


@pytest.fixture(autouse=True)
def _clock(monkeypatch):
    monkeypatch.setattr(deep_prompt, "datetime", _Day)
    monkeypatch.setattr(deep_head, "turn_personal_memory", lambda: "PERSONAL_MEMORY v1\n- mag kurze Antworten")


def _context(recalled: list[str] | None = None, **turn):
    defaults = dict(
        project_context=PROFILE,
        project_memory=STANDING,
        office_memory='OFFICE_MEMORY v1\n- [org-wide | decision] "Schleuse zum Stiegenhaus"',
        recalled_memory="RECALLED_MEMORY v1\n" + "\n".join(recalled) if recalled else None,
        proposal_decisions='PROPOSAL_DECISIONS v1\n- [declined] "GK 5"',
        review_decisions='REVIEW_DECISIONS v1\n- [Aktenvermerk.md | changes_requested] "Schallschutz"',
        folder_descriptions='FOLDER_DESCRIPTIONS v1\n- [Projekt | Fotos] "Baustellenfotos"',
        office_folder_descriptions='OFFICE_FOLDER_DESCRIPTIONS v1\n- [Bürobibliothek | Vorlagen] "Vorlagen"',
        office_standards="- ÖNORM B 1600: technical standard, edition 2017-04-01",
        org_instructions="Kurz antworten.",
        platform_lessons="- Abstand immer mit Fundstelle.",
        available_documents=[{"file_name": "Grundriss_EG.pdf", "shelf": "project"}],
    )
    return turn_context(**{**defaults, **turn})


def _head(context):
    (head,) = head_messages(context, [])
    return head


def test_each_value_reaches_the_model_once_and_a_dropped_one_never():
    context = _context(
        ['- ["Aufzug" | open_question] "Feuerwehraufzug?"'],
        user_info={"name": "Anna Weber"},
        focus_file_name="Grundriss_EG.pdf",
        workspace_block="project: p-1",
        reference_projects="- Wohnbau Graz (id p1): 2019",
        in_flight_documents=["Schnitt_AA.pdf"],
        still_reading_documents=["Ansicht_Nord.pdf"],
        confined=True,
    )
    sent = "".join(content_to_text(m.content) for m in turn_messages(context, [], HumanMessage("Frage"), TOOL_NAMES))
    for text in ("2026-10-01", "Anna Weber", "Grundriss_EG.pdf", "p-1", "Schnitt_AA.pdf", "Ansicht_Nord.pdf"):
        assert text in sent, text
    once = (
        "name=Wohnbau",
        "Tiefgarage geplant",
        "Schleuse zum Stiegenhaus",
        "Feuerwehraufzug?",
        '"GK 5"',
        "Schallschutz",
        "Baustellenfotos",
        '"Vorlagen"',
        "ÖNORM B 1600",
        "Abstand immer mit Fundstelle",
        "mag kurze Antworten",
    )
    for text in once:
        assert sent.count(text) == 1, text
    blocks = with_static_block(None, "STATIC", context.extras[OFFICE_KEY]).content
    system = content_to_text(blocks)
    assert "Kurz antworten." not in sent and system.count("Kurz antworten.") == 1
    assert blocks[0]["text"] == "STATIC" and blocks[1]["text"].startswith("<office_instructions>")
    for text in ("Wohnbau Graz", "restricted_conversation", "deep_research_off"):
        assert text not in sent, text


def test_a_value_has_one_place_system_head_or_note():
    assert not SYSTEM_VALUES & HEAD_VALUES and not SYSTEM_VALUES & NOTE_VALUES and not HEAD_VALUES & NOTE_VALUES
    assert "org_instructions" in SYSTEM_VALUES and "recalled_memory" in NOTE_VALUES
    assert {"project_memory", "office_memory", "folder_descriptions", "office_standards"} <= HEAD_VALUES


def test_each_part_sits_under_the_directory_of_its_owner_and_is_keyed_by_its_id():
    for part in HEAD_PARTS:
        owner = part.id.split(".", 1)[0]
        assert part.path.startswith(OWNERS[owner]), part.id
    head = _head(_context())
    assert set(head.additional_kwargs[HEAD_TAG]) == {part.id for part in HEAD_PARTS}
    assert '<file path="/context/project/law.md" part="office_norms">' in content_to_text(head.content)


def test_the_head_is_the_same_bytes_for_another_question_asker_and_ranking():
    one = _context(['- ["Aufzug" | open_question] "Feuerwehraufzug?"'], user_info={"name": "Anna Weber"})
    two = _context(None, user_info={"name": "Ben Huber"}, focus_file_name="Schnitt.pdf")
    assert content_to_text(_head(one).content) == content_to_text(_head(two).content)
    for text in ("Feuerwehraufzug", "Anna Weber"):
        assert text not in content_to_text(_head(one).content), text
    note = render_turn_note(one, TOOL_NAMES)
    assert "Feuerwehraufzug?" in note and "Tiefgarage geplant" not in note
    assert "## Notes recalled for this question" not in render_turn_note(two, TOOL_NAMES)


def test_the_breakpoint_follows_the_parts_that_hold_across_conversations_of_the_project():
    head = _head(_context())
    ids = head.additional_kwargs[BLOCKS_TAG]
    marked = [ids[i] for i, block in enumerate(head.content) if CACHE_CONTROL_FIELD in block]
    assert marked == ["project.folders"]
    after = ids[ids.index("project.folders") + 1 : -1]
    assert after == [
        "platform.lessons",
        "project.decisions",
        "office.memory",
        "project.memory",
        "conversation.reviews",
        "me.memory",
    ]
    assert ids[: ids.index("project.folders")] == [
        "",
        "office.folders",
        "project.facts",
        "project.law.office_norms",
        "project.law.jurisdiction",
    ]


def test_a_part_that_failed_to_load_sends_nothing_and_one_that_emptied_says_so():
    delivered = [_head(_context())]
    failed = _context(folder_descriptions=None, context_unavailable=["folder_descriptions"])
    assert head_messages(failed, delivered) == []
    emptied = _context(folder_descriptions=None)
    (update,) = head_messages(emptied, delivered)
    assert update.additional_kwargs[BLOCKS_TAG] == ["", "project.folders", ""]
    assert "(now empty)" in content_to_text(update.content)


def test_a_part_unknown_at_the_start_arrives_once_it_loads():
    first = _context(folder_descriptions=None, context_unavailable=["folder_descriptions"])
    delivered = [_head(first)]
    assert "project.folders" not in delivered[0].additional_kwargs[HEAD_TAG]
    (update,) = head_messages(_context(), delivered)
    assert "Baustellenfotos" in content_to_text(update.content)


def test_the_head_and_the_note_are_stored_messages_before_the_question():
    question = HumanMessage("Wie hoch darf ich bauen?")
    head, note, asked = turn_messages(_context(), [], question, TOOL_NAMES)
    assert HEAD_TAG in head.additional_kwargs
    assert content_to_text(note.content).startswith("<turn_context>")
    assert asked is question


def test_an_office_without_instructions_gets_the_static_prompt_alone():
    context = _context(org_instructions=None)
    turn_messages(context, [], HumanMessage("Frage"), TOOL_NAMES)
    system = with_static_block(None, "STATIC", context.extras[OFFICE_KEY])
    assert content_to_text(system.content) == "STATIC" and len(system.content) == 1


async def test_a_place_the_question_carries_is_shown_after_it_as_a_look_already_answered(monkeypatch):
    from langchain_core.messages import AIMessage
    from langchain_core.messages import ToolMessage

    from agent.tools.look import place_look

    call = {
        "name": "call_operation",
        "args": {"name": "document-look", "input": {"page": 1}},
        "id": "call_place_1",
        "type": "tool_call",
    }
    shown = [AIMessage(content="", tool_calls=[call]), ToolMessage(content="the place", tool_call_id="call_place_1")]

    async def static(_messages):
        return "STATIC"

    async def place(_turn, tool_names, _model=None):
        return shown if "call_operation" in tool_names else []

    monkeypatch.setattr(deep_prompt, "stamp_static_prompt_for_turn", static)
    monkeypatch.setattr(place_look, "place_look", place)
    question = HumanMessage("Was ist hier?")

    opening = await deep_prompt.prepare_turn(_context(), [], question, (*TOOL_NAMES, "call_operation"))

    assert opening[-3:] == [question, *shown]
    assert (await deep_prompt.prepare_turn(_context(), [], question, TOOL_NAMES))[-1] is question
