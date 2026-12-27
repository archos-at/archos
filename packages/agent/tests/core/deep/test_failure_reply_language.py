from __future__ import annotations

import pytest
from langchain_core.messages import HumanMessage

from agent.common.budget_snapshot import BudgetExceededError
from agent.common.canned_replies import BUDGET_SPENT_MESSAGE
from agent.common.canned_replies import BUDGET_SPENT_MESSAGE_EN
from agent.common.canned_replies import GENERIC_ERROR_MESSAGE
from agent.common.canned_replies import GENERIC_ERROR_MESSAGE_EN
from agent.common.canned_replies import NON_ANSWER_PREFIXES
from agent.common.canned_replies import OFFICE_KEY_LIMIT_MESSAGE
from agent.common.canned_replies import OFFICE_KEY_LIMIT_MESSAGE_EN
from agent.common.canned_replies import OFFICE_KEY_UNAVAILABLE_MESSAGE
from agent.common.canned_replies import OFFICE_KEY_UNAVAILABLE_MESSAGE_EN
from agent.common.llm_credentials import OrgCredentialUnavailable
from agent.core.deep.harness import _budget_spent
from agent.core.deep.harness import _failure_text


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


@pytest.mark.parametrize(
    ("question", "limit", "unavailable", "budget"),
    [
        (
            "Wie lang darf der Fluchtweg in Gebäudeklasse 4 sein?",
            OFFICE_KEY_LIMIT_MESSAGE,
            OFFICE_KEY_UNAVAILABLE_MESSAGE,
            BUDGET_SPENT_MESSAGE,
        ),
        (
            "How long may the escape route be in building class 4?",
            OFFICE_KEY_LIMIT_MESSAGE_EN,
            OFFICE_KEY_UNAVAILABLE_MESSAGE_EN,
            BUDGET_SPENT_MESSAGE_EN,
        ),
    ],
)
def test_an_office_at_a_limit_is_told_what_happened_in_the_language_of_the_question(
    question, limit, unavailable, budget
):
    asked = [HumanMessage(content=question)]
    spent = RuntimeError("Error code: 403 - {'metadata': {'limit_source': 'openrouter_key_limit'}}")
    assert _failure_text(spent, asked) == limit
    assert _failure_text(OrgCredentialUnavailable("no key"), asked) == unavailable
    stopped = _budget_spent(BudgetExceededError("organization"), asked)
    assert (stopped.scope, str(stopped)) == ("organization", budget)
