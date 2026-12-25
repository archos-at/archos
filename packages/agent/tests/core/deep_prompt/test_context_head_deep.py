from __future__ import annotations

from agent_testing.deep_prompt import answer_round
from agent_testing.deep_prompt import turn_context
from agent_testing.deep_prompt import wire_text
from deepagents.middleware.summarization import SummarizationMiddleware
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage

from agent.common.message_utils import content_to_text
from agent.common.prompt_caching import CACHE_CONTROL_FIELD
from agent.core.deep.head import BLOCKS_TAG
from agent.core.deep.head import HEAD_TAG
from agent.core.deep.head import PERSONAL_MEMORY_KEY
from agent.core.deep.head import head_messages
from agent.core.deep.head import is_head
from agent.core.deep.head import withdraw_personal
from agent.core.deep.head import without_head

STANDING = 'PROJECT_MEMORY v1\n- ["Brandschutz" | derived_fact | medium | unverified] "Fluchtweg 38 m"'
WRITTEN = '- ["Dach" | decision | high | unverified] "Absturzsicherung 1,0 m"'
PERSONAL = 'PERSONAL_MEMORY v1\n- [preference] "mag Tabellen"'


def _context(*, notes: str = STANDING, personal: str | None = PERSONAL, **turn):
    context = turn_context(
        project_context="PROJECT_CONTEXT v1\n\nconfirmed:\n- name=Wohnbau",
        project_memory=notes,
        folder_descriptions='FOLDER_DESCRIPTIONS v1\n- [Projekt | Fotos] "Baustellenfotos"',
        **turn,
    )
    context.extras[PERSONAL_MEMORY_KEY] = personal
    return context


def _heads(request: list[BaseMessage]) -> list[BaseMessage]:
    return [message for message in request if is_head(message)]


def _seen(request: list[BaseMessage]) -> str:
    return wire_text(request)


async def test_a_note_written_in_turn_n_arrives_as_an_update_of_project_memory_before_turn_n_plus_ones_note(stack):
    first = await stack.turn(_context(), "Frage 1")
    second = await stack.turn(_context(notes=f"{STANDING}\n{WRITTEN}"), "Frage 2")
    third = await stack.turn(_context(notes=f"{STANDING}\n{WRITTEN}"), "Frage 3")
    assert _seen(second[0]).startswith(_seen(first[-1]))
    assert _seen(third[0]).startswith(_seen(second[-1]))
    new = second[0][len(first[-1]) :]
    update, note, question = new[1:4] if not is_head(new[0]) else new[:3]
    assert update.additional_kwargs[BLOCKS_TAG] == ["", "project.memory", ""]
    assert '<file path="/context/project/memory.md" part="memory">' in content_to_text(update.content)
    assert "Absturzsicherung 1,0 m" in content_to_text(update.content)
    assert content_to_text(note.content).startswith("<turn_context>") and content_to_text(question.content) == "Frage 2"
    assert len(_heads(third[0])) == 2, "nothing changed for turn 3, so nothing is resent"


async def test_personal_notes_leave_the_stored_head_when_the_conversation_stops_being_the_persons_alone(stack):
    await stack.turn(_context(), "Frage 1")
    shared = await stack.turn(_context(personal=None), "Frage 2")
    later = await stack.turn(_context(personal=None), "Frage 3")
    stored = await stack.stored("conv-1:deep")
    assert "mag Tabellen" not in _seen(shared[0]) and "mag Tabellen" not in _seen(stored)
    assert "(now empty" not in _seen(shared[0]), "a removal is no message to the model"
    head = _heads(stored)[0]
    assert "me.memory" not in head.additional_kwargs[HEAD_TAG]
    assert "Baustellenfotos" in content_to_text(head.content)
    assert _seen(later[0]).startswith(_seen(shared[-1])), "one cache miss, then the prefix holds again"


def _compacting_round(turn: int) -> list[AIMessage]:
    long = AIMessage(
        content=f"Antwort {turn} " + ("mit sehr viel Begründung " * 18000),
        usage_metadata={"input_tokens": 210_000, "output_tokens": 10, "total_tokens": 210_010},
    )
    return [answer_round(turn)[0], long]


async def test_a_compaction_keeps_one_consolidated_head_and_the_summarizer_never_reads_it(stack, monkeypatch):
    offloaded: list[list[BaseMessage]] = []
    real = SummarizationMiddleware._aoffload_to_backend

    async def spy(self, backend, messages, session_id):
        offloaded.append(list(messages))
        return await real(self, backend, messages, session_id)

    monkeypatch.setattr(SummarizationMiddleware, "_aoffload_to_backend", spy)
    await stack.turn(_context(), "Frage 1", _compacting_round(1))
    second = await stack.turn(
        _context(notes=f"{STANDING}\n{WRITTEN}"),
        "Frage 2",
        [AIMessage(content="Bisher: Fluchtweg besprochen."), *_compacting_round(2)],
    )
    first_summary = second[1][1]
    assert first_summary.additional_kwargs.get("lc_source") == "summarization"
    assert "Absturzsicherung" not in content_to_text(first_summary.content), "turn 1 never saw the note"
    assert "Absturzsicherung" in content_to_text(_heads(second[1][2:])[0].content), "turn 2's update stays after it"
    summarized = len(stack.model.requests)
    third = await stack.turn(
        _context(notes=f"{STANDING}\n{WRITTEN}"),
        "Frage 3",
        [AIMessage(content="Bisher: Fluchtweg und Dach besprochen."), *answer_round(3)],
    )
    summarizer, after = stack.model.requests[summarized], third[1]
    assert "mag Tabellen" not in _seen(summarizer) and "<conversation_context>" not in _seen(summarizer)
    assert offloaded and all("mag Tabellen" not in _seen(messages) for messages in offloaded)
    summary = after[1]
    assert summary.additional_kwargs.get("lc_source") == "summarization"
    text = content_to_text(summary.content)
    assert text.startswith("<conversation_context>") and "Bisher: Fluchtweg" in text
    assert text.count("Absturzsicherung 1,0 m") == 1, "the update is folded into the one head, not repeated"
    assert "mag Tabellen" in text, "the person's own notes stay theirs to read"
    assert sum(CACHE_CONTROL_FIELD in block for block in summary.content) == 1
    assert not _heads(after[2:]), "no head or update is left behind the summary"
    fourth = await stack.turn(_context(notes=f"{STANDING}\n{WRITTEN}"), "Frage 4")
    assert _seen(fourth[0]).startswith(_seen(third[-1])) and not _heads(fourth[0][2:])


async def test_personal_notes_also_leave_a_head_folded_into_a_summary(stack):
    await stack.turn(_context(), "Frage 1", _compacting_round(1))
    await stack.turn(_context(), "Frage 2", [AIMessage(content="Bisher: Frage 1."), *answer_round(2)])
    shared = await stack.turn(_context(personal=None), "Frage 3")
    assert "mag Tabellen" not in _seen(shared[0])
    snapshot = await stack.graph.aget_state({"configurable": {"thread_id": "conv-1:deep"}})
    summary = snapshot.values["_summarization_event"]["summary_message"]
    assert "mag Tabellen" not in content_to_text(summary.content)
    assert "Bisher: Frage 1." in content_to_text(summary.content)
    assert "mag Tabellen" not in _seen(await stack.stored("conv-1:deep"))


async def test_a_stored_head_without_block_ids_is_an_ordinary_message_and_a_new_head_is_sent(stack):
    context = _context(personal=None)
    old = HumanMessage(content="Projekt: Wohnbau", additional_kwargs={HEAD_TAG: {"project.facts": "0123456789abcdef"}})

    sent = head_messages(context, [old])

    assert not is_head(old) and without_head([old]) == [old]
    assert [is_head(message) for message in sent] == [True]
    assert withdraw_personal(context, [old], None) is None
