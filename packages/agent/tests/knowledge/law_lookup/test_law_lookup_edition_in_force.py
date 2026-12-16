from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

from agent.common.knowledge_context import EditionBindings
from agent.common.knowledge_context import door_editions

pytestmark = pytest.mark.asyncio

_EDITIONS = (
    EditionBindings("edition:code-4-2019", "Edition April 2019", ("Northmark",)),
    EditionBindings("edition:code-4-2023", "Edition May 2023", ("Southmark",)),
    EditionBindings("edition:code-6-2025", "Edition September 2025", ("Southmark", "Northmark")),
)


async def _ask(question: str, **args):
    portal = xa.Portal.with_codes()
    async with xa.session(portal) as lookup:
        with door_editions(_EDITIONS):
            return await lookup.call(question=question, **args), portal


async def test_which_edition_binds_is_read_from_the_binding_data_without_a_search():
    output, portal = await _ask("Which edition of Code 4 binds in Southmark?")

    assert "In Southmark the edition in force is Edition May 2023 (edition:code-4-2023)." in output
    assert portal.searches == []
    assert portal.documents_requested == []


async def test_the_answer_is_the_same_every_time():
    first, _ = await _ask("Which edition of Code 4 binds in Southmark?")
    second, _ = await _ask("Which edition of Code 4 binds in Southmark?")

    assert first == second


async def test_the_edition_of_another_family_is_not_named():
    output, _ = await _ask("Which edition of Code 4 binds in Northmark?")

    assert "Edition April 2019" in output
    assert "September 2025" not in output


async def test_an_edition_question_with_a_provision_is_a_search():
    output, portal = await _ask(
        "Which edition binds? § 60 Code 4", instrument="§ 60 Building Code", jurisdiction="Southmark"
    )

    assert "the edition in force is" not in output
    assert portal.searches
