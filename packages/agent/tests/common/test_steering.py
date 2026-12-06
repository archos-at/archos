from __future__ import annotations

from agent.common.steering import MAX_STEERS_PER_TURN
from agent.common.steering import SteerInbox
from agent.common.steering import SteerNote
from agent.common.steering import current_steer_inbox
from agent.common.steering import is_write_call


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

    def test_nothing_is_bound_outside_a_socket(self):
        assert current_steer_inbox() is None


class TestWhatTheModelReads:
    def test_writes_are_told_apart_from_reads_by_basename(self):
        assert is_write_call({"name": "canvas__mark"})
        assert is_write_call({"name": "canvas__reply"})
        assert is_write_call({"name": "file_draft"})
        assert is_write_call({"name": "propose_file_change"})
        assert not is_write_call({"name": "look"})
        assert not is_write_call({"name": "canvas__marks"})
        assert not is_write_call({"name": "knowledge_search"})
        assert not is_write_call({})
