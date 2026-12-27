from typing import get_args

import pytest
from agent_testing.deep_prompt import rendered_note

from agent.common.answer_read_in import AnswerReadIn
from agent.common.wire_v2 import CLIENT_MESSAGE
from agent.core.conversation_register import _turn_state
from agent.core.models import ConversationState
from agent.core.prompt import ANSWER_READ_IN_LINES
from agent.project_context import RequestContext
from agent.stages import TurnFacts
from agent.turn.context import TurnContext
from agent.turn.inventory import Inventory
from agent.turn.payload import extract_turn_inputs

IN_THE_CAD_WINDOW = "The asker reads this answer in a narrow window inside Archicad, beside the model."
ON_A_PHONE = "The asker reads this answer on a phone-width screen."
SAID = "reads this answer"


def _turn_from_the_wire(**fields) -> ConversationState:
    raw = {"v": 2, "type": "user_message", "conversation_id": "c1", "message_id": "m1", "text": "Wie hoch?", **fields}
    inputs = extract_turn_inputs(CLIENT_MESSAGE.validate_python(raw))
    context = TurnContext(project_context=None, platform_lessons=None, org_instructions=None, stage_facts=TurnFacts())
    return _turn_state(inputs, context, Inventory(None, None), None, request=RequestContext())


def _head(turn: ConversationState) -> str:
    return rendered_note(turn).split("\n\n", 1)[0]


@pytest.mark.parametrize(("read_in", "line"), [("cad_window", IN_THE_CAD_WINDOW), ("phone", ON_A_PHONE)])
def test_a_narrow_place_the_page_names_reaches_the_head_of_the_turn_note(read_in, line):
    turn = _turn_from_the_wire(answer_read_in=read_in)

    assert turn.answer_read_in == read_in
    assert line in _head(turn).splitlines()


@pytest.mark.parametrize("fields", [{"answer_read_in": "wide_screen"}, {}])
def test_a_wide_screen_and_a_sender_that_does_not_know_say_nothing(fields):
    assert SAID not in rendered_note(_turn_from_the_wire(**fields))


def test_every_place_the_wire_names_has_its_words_or_says_nothing_on_purpose():
    assert set(ANSWER_READ_IN_LINES) == set(get_args(AnswerReadIn))
