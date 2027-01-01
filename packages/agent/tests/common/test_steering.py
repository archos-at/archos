from __future__ import annotations

from agent.common.steering import MAX_STEERS_PER_TURN
from agent.common.steering import SteerInbox
from agent.common.steering import SteerNote
from agent.common.steering import is_write_call
from agent.tools.canvas import writes as canvas_writes
from agent.tools.workspace import presenters as workspace_presenters


def _note(steer_id: str, text: str = "die Treppe") -> SteerNote:
    return SteerNote(steer_id=steer_id, text=text)


class TestTheInbox:
    def test_a_note_is_taken_once_and_counted_as_applied(self):
        inbox = SteerInbox()

        assert inbox.offer(_note("a")) == "received"
        assert inbox.has_pending()
        assert [note.steer_id for note in inbox.take()] == ["a"]
        assert not inbox.has_pending()
        assert inbox.take() == []
        assert [note.steer_id for note in inbox.applied] == ["a"]

    def test_a_resent_steer_id_is_a_duplicate_even_after_it_was_read(self):
        inbox = SteerInbox()
        inbox.offer(_note("a"))
        inbox.take()

        assert inbox.offer(_note("a")) == "duplicate"
        assert not inbox.has_pending()
        assert inbox.received == 1

    def test_the_cap_refuses_the_note_past_it(self):
        inbox = SteerInbox()
        for index in range(MAX_STEERS_PER_TURN):
            assert inbox.offer(_note(f"s{index}")) == "received"

        assert inbox.offer(_note("one-too-many")) == "limit"
        assert inbox.received == MAX_STEERS_PER_TURN


class TestTakingANoteBack:
    def test_an_unread_note_is_gone_and_frees_its_place_under_the_cap(self):
        inbox = SteerInbox(limit=1)
        inbox.offer(_note("a"))

        assert inbox.withdraw("a") == "withdrawn"
        assert not inbox.has_pending()
        assert inbox.take() == []
        assert inbox.received == 0
        assert inbox.offer(_note("b")) == "received"

    def test_a_note_that_was_read_stays_read(self):
        inbox = SteerInbox()
        inbox.offer(_note("a"))
        inbox.take()

        assert inbox.withdraw("a") == "read"
        assert [note.steer_id for note in inbox.applied] == ["a"]

    def test_a_note_taken_back_before_it_arrived_is_not_taken_when_it_does(self):
        inbox = SteerInbox()

        assert inbox.withdraw("a") == "withdrawn"
        assert inbox.offer(_note("a")) == "duplicate"
        assert not inbox.has_pending()
        assert inbox.withdraw("a") == "duplicate"


class TestWhatTheModelReads:
    def test_writes_are_told_apart_from_reads_by_basename(self):
        assert is_write_call({"name": "presence"})
        assert is_write_call({"name": "propose_file_change"})
        assert not is_write_call({"name": "look"})
        assert not is_write_call({"name": "annotation_list"})
        assert not is_write_call({"name": "knowledge_search"})
        assert not is_write_call({})

    def test_a_canvas_write_through_the_door_is_held_like_its_own_tool(self):
        for operation in (canvas_writes.UPDATE, canvas_writes.DELETE, canvas_writes.REPLY):
            assert is_write_call({"name": "call_operation", "args": {"name": operation, "input": {}}})
        assert not is_write_call({"name": "call_operation", "args": {"name": "annotation-list"}})

    def test_a_mark_or_a_filed_draft_through_the_door_is_a_project_state_write(self):
        mark = {"name": "call_operation", "args": {"name": "annotation-create", "input": {"params": {"id": "d1"}}}}
        filed = {
            "name": "call_operation",
            "args": {
                "name": "conversation-message-change",
                "input": {"act": "draft-file", "body": {"path": "/drafts/a.docx"}},
            },
        }
        vote = {"name": "call_operation", "args": {"name": "conversation-message-change", "input": {"act": "vote"}}}

        assert is_write_call(mark) and is_write_call(filed)
        assert not is_write_call(vote)
        assert not is_write_call({"name": "call_operation", "args": {"name": "bim-model-query", "input": {}}})

    def test_a_memory_note_or_a_task_through_the_door_is_held_like_a_canvas_write(self):
        for operation in ("memory-note-create", workspace_presenters.TASK_DELEGATE_OPERATION):
            assert is_write_call({"name": "call_operation", "args": {"name": operation, "input": {}}})
        assert not is_write_call({"name": "call_operation"})
