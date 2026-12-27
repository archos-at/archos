from __future__ import annotations

import pytest

from agent.common.canned_replies import GENERIC_ERROR_MESSAGE
from agent.common.canned_replies import GENERIC_ERROR_MESSAGE_EN
from agent.common.canned_replies import NON_ANSWER_PREFIXES


@pytest.mark.parametrize(
    ("question", "reply"),
    [
        ("Wie lang darf der Fluchtweg in Gebäudeklasse 4 sein?", GENERIC_ERROR_MESSAGE),
        ("How long may the escape route be in building class 4?", GENERIC_ERROR_MESSAGE_EN),
        ("Quelle est la longueur maximale de la voie d'évacuation ?", GENERIC_ERROR_MESSAGE_EN),
    ],
)
async def test_a_failed_turn_says_so_in_the_language_of_the_question(harness, question, reply):
    run = await harness([]).turn(question)

    assert run.result.text == reply
    assert run.result.routing_decision == "error"
    assert reply in NON_ANSWER_PREFIXES
