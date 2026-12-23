import pytest

from agent.common.data_sources import unavailable_source_ids
from agent.common.focus_file import get_focused_file_name
from agent.common.focus_file import get_turn_shelves
from agent.common.focus_file import set_turn_intent
from agent.common.wire_v2 import UserMessage
from agent.turn import payload as payload_module
from agent.turn.payload import extract_turn_inputs


def _message(text: str = "fass zusammen", **fields) -> UserMessage:
    return UserMessage(conversation_id="c1", message_id="m1", text=text, **fields)


@pytest.fixture(autouse=True)
def _clear_intent():
    yield
    set_turn_intent()


class TestTheTurnsClientTools:
    def test_a_declared_tool_is_the_turns_and_a_plain_question_declares_none(self):
        from agent.common.client_tools import client_tool_declared

        extract_turn_inputs(_message(client_tools=["show_in_viewer", "unknown_tool"]))
        assert client_tool_declared("show_in_viewer") and not client_tool_declared("unknown_tool")

        extract_turn_inputs("eine Frage")
        assert not client_tool_declared("show_in_viewer")


class TestExtractTurnInputs:
    def test_lifts_the_selected_part_of_an_answer_and_a_later_turn_has_none(self):
        asked = extract_turn_inputs(_message("Woher kommt das?", answer_excerpt="  höchstens 40 m  "))

        assert asked.answer_excerpt == "höchstens 40 m"
        assert extract_turn_inputs(_message("und sonst?")).answer_excerpt is None
        assert extract_turn_inputs("eine Frage").answer_excerpt is None

    def test_lifts_the_plan_beside_the_chat_without_focusing_the_turn_on_it(self):
        asked = extract_turn_inputs(
            _message("Und hier?", beside_document_id="doc-og", beside_file_name="Grundriss_OG.pdf")
        )

        assert (asked.beside_file_name, asked.beside_document_id) == ("Grundriss_OG.pdf", "doc-og")
        assert asked.focus_file_name is None
        assert get_focused_file_name() is None

    def test_lifts_where_the_answer_is_read_and_a_question_that_does_not_say_knows_nothing(self):
        assert extract_turn_inputs(_message(answer_read_in="cad_window")).answer_read_in == "cad_window"
        assert extract_turn_inputs(_message()).answer_read_in is None
        assert extract_turn_inputs("eine Frage").answer_read_in is None

    def test_lifts_the_computer_the_question_was_typed_on_and_nothing_that_is_not_one(self):
        computer = "5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e"
        assert extract_turn_inputs(_message(asked_on_computer=computer)).asked_on_computer == computer
        assert extract_turn_inputs(_message()).asked_on_computer is None
        assert extract_turn_inputs("eine Frage").asked_on_computer is None

    def test_a_plain_question_is_the_whole_question_and_states_nothing_else(self):
        inputs = extract_turn_inputs('  {"query": "x", "data_sources": ["web_search"]}  ')

        assert inputs.query_text == '{"query": "x", "data_sources": ["web_search"]}'
        assert inputs.data_sources is None
        assert inputs.focus_file_name is None

    def test_a_turn_without_a_subject_clears_the_previous_one(self):
        extract_turn_inputs(_message(focus_file_name="Aufsicht.pdf"))
        inputs = extract_turn_inputs(_message("welche OIB-Richtlinien gelten in Wien?"))

        assert inputs.focus_file_name is None
        assert inputs.focus_shelf is None
        extract_turn_inputs(_message(focus_file_name="Aufsicht.pdf"))
        assert extract_turn_inputs("und jetzt?").focus_file_name is None

    def test_the_selection_of_data_sources_comes_through_even_when_empty(self):
        assert extract_turn_inputs(_message(data_sources=["web_search"])).data_sources == ["web_search"]
        assert extract_turn_inputs(_message(data_sources=[])).data_sources == []
        assert "skills" not in extract_turn_inputs(_message())._fields

    def test_an_unstated_selection_switches_off_only_what_the_organization_did(self):
        inputs = extract_turn_inputs(_message())

        assert inputs.data_sources is None
        assert unavailable_source_ids(inputs.data_sources, disabled_sources=set()) == frozenset()

    def test_the_lift_sets_the_open_file_as_a_hint_and_only_the_preset_narrows(self):
        extract_turn_inputs(_message(focus_file_name="Protokoll.pdf", focus_shelf="session"))
        assert get_focused_file_name() == "Protokoll.pdf"
        assert get_turn_shelves() is None

        extract_turn_inputs(_message(source_preset="law"))
        assert get_turn_shelves() == frozenset({"base"})

    def test_a_failure_to_set_the_focus_raises_instead_of_leaking_the_last_turn(self, monkeypatch):
        def broken(**_kw):
            raise RuntimeError("focus store gone")

        monkeypatch.setattr(payload_module, "set_turn_intent", broken)
        with pytest.raises(RuntimeError, match="focus store gone"):
            extract_turn_inputs(_message(focus_file_name="a.pdf"))


class TestTheSubjectVersion:
    def test_it_travels_beside_the_focus_file_name(self):
        inputs = extract_turn_inputs(
            _message(
                focus_file_name="Befund.md",
                focus_document_id="doc-9",
                focus_version_id="ver-9",
                focus_version_state="draft",
            )
        )

        assert (inputs.subject.document_id, inputs.subject.version_id, inputs.subject.state) == (
            "doc-9",
            "ver-9",
            "draft",
        )
        assert inputs.subject.is_open

    def test_an_incomplete_triple_is_not_open(self):
        assert not extract_turn_inputs(_message(focus_document_id="doc-9", focus_version_state="draft")).subject.is_open

    def test_a_plain_turn_does_not_inherit_the_previous_ones_subject(self):
        extract_turn_inputs(_message(focus_document_id="d", focus_version_id="v", focus_version_state="draft"))

        assert not extract_turn_inputs(_message("und jetzt?")).subject.is_open


class TestTurnReasoningEffort:
    def test_a_turn_without_one_clears_the_previous_turns(self):
        from agent.common.reasoning_settings import get_turn_reasoning_effort

        extract_turn_inputs(_message(reasoning_effort="xhigh"))
        extract_turn_inputs(_message())
        assert get_turn_reasoning_effort() is None

        extract_turn_inputs(_message(reasoning_effort="low"))
        extract_turn_inputs("plain question")
        assert get_turn_reasoning_effort() is None


class TestTheReviewCanvas:
    def test_a_box_is_lifted_and_the_turn_is_a_canvas_turn(self):
        region = {"page": 2, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.2}
        inputs = extract_turn_inputs(_message(focus_region=region))

        assert inputs.focus_region is not None and inputs.focus_region.page == 2
        assert inputs.reply_in_thread is False
        assert inputs.surface == "document_question"

    def test_a_thread_reply_needs_the_mark_the_box_belongs_to(self):
        region = {"page": 2, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.2}
        without_mark = extract_turn_inputs(_message(focus_region=region, reply_in_thread=True))
        with_mark = extract_turn_inputs(_message(focus_region={**region, "annotation_id": "a-1"}, reply_in_thread=True))

        assert without_mark.reply_in_thread is False and without_mark.surface == "document_question"
        assert with_mark.reply_in_thread is True and with_mark.surface == "annotation_thread"

    def test_a_wake_about_words_answers_in_the_thread_that_woke_it(self):
        trigger = {"kind": "thread_mention", "event_id": "r-1", "annotation_id": "a-1"}
        passage = {"text": "Die Tür ist breit"}
        woken = extract_turn_inputs(_message(focus_passage=passage, trigger=trigger, reply_in_thread=True))
        not_asked_to = extract_turn_inputs(_message(focus_passage=passage, trigger=trigger))

        assert woken.reply_in_thread is True and woken.surface == "annotation_thread"
        assert woken.focus_passage is not None and woken.focus_passage.text == "Die Tür ist breit"
        assert woken.focus_region is None
        assert not_asked_to.reply_in_thread is False and not_asked_to.surface == "document_question"

    def test_an_element_is_lifted_and_the_turn_is_a_question_about_the_document(self):
        element = {"global_id": "2O2Fr$t4X7Zf8NOew3FLOH", "ifc_class": "IfcDoor"}
        inputs = extract_turn_inputs(_message(focus_element=element))

        assert inputs.focus_element is not None and inputs.focus_element.ifc_class == "IfcDoor"
        assert inputs.focus_region is None and inputs.surface == "document_question"
        assert extract_turn_inputs(_message()).focus_element is None

    def test_a_question_with_a_region_is_about_the_region_and_not_an_element(self):
        region = {"page": 2, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.2}
        element = {"global_id": "2O2Fr$t4X7Zf8NOew3FLOH"}
        inputs = extract_turn_inputs(_message(focus_region=region, focus_element=element))

        assert inputs.focus_region is not None and inputs.focus_element is None

    def test_a_passage_is_lifted_and_the_turn_is_a_question_about_the_document(self):
        inputs = extract_turn_inputs(_message(focus_passage={"text": "§ 3 Abs. 2"}))

        assert inputs.focus_passage is not None and inputs.focus_passage.text == "§ 3 Abs. 2"
        assert inputs.surface == "document_question"

    def test_a_question_with_a_region_or_an_element_is_not_about_a_passage(self):
        region = {"page": 2, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.2}
        element = {"global_id": "2O2Fr$t4X7Zf8NOew3FLOH"}
        passage = {"text": "§ 3 Abs. 2"}

        assert extract_turn_inputs(_message(focus_region=region, focus_passage=passage)).focus_passage is None
        assert extract_turn_inputs(_message(focus_element=element, focus_passage=passage)).focus_passage is None

    def test_a_plain_question_is_a_chat_turn(self):
        assert extract_turn_inputs(_message()).surface == "chat"
        assert extract_turn_inputs("Wie hoch?").surface == "chat"

    def test_the_canvas_document_is_set_for_the_tools_and_cleared_next_turn(self):
        from agent.common.focus_file import get_focused_document_id

        extract_turn_inputs(_message(focus_document_id="11111111-0000-4000-8000-000000000001"))
        assert get_focused_document_id() == "11111111-0000-4000-8000-000000000001"

        extract_turn_inputs(_message())
        assert get_focused_document_id() is None


class TestTheFocusTheDecisionSigns:
    DOCUMENT = "5a5a5a5a-0000-4000-8000-0000000000d1"
    VERSION = "5a5a5a5a-0000-4000-8000-0000000000e1"

    def test_names_the_open_document_its_version_and_the_drawn_box_once(self):
        region = {"page": 2, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.4}
        inputs = extract_turn_inputs(
            _message(focus_document_id=self.DOCUMENT, focus_version_id=self.VERSION, focus_region=region)
        )

        focus = inputs.decision_focus
        assert focus is not None
        wired = focus.wire()
        assert wired["documentId"] == self.DOCUMENT and wired["versionId"] == self.VERSION
        assert wired["region"]["page"] == 2
        assert wired["region"]["x"] == pytest.approx(0.1) and wired["region"]["w"] == pytest.approx(0.3)

    def test_names_nothing_without_a_document_and_never_what_the_bff_would_refuse(self):
        assert extract_turn_inputs(_message()).decision_focus is None
        assert extract_turn_inputs("eine Frage").decision_focus is None
        assert extract_turn_inputs(_message(focus_document_id="not-a-uuid")).decision_focus is None
        focus = extract_turn_inputs(_message(focus_document_id=self.DOCUMENT, focus_version_id="v-1")).decision_focus
        assert focus is not None and focus.version_id is None
