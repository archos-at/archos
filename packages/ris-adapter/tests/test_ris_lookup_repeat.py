from __future__ import annotations

import pytest

pytestmark = pytest.mark.asyncio


async def test_a_second_question_about_the_same_law_downloads_nothing_either(lookup, catalog):
    await lookup.run(question="Was verlangt § 63 BO Wien?", instrument="BO Wien")
    output = await lookup.run(question="Wie hoch darf gebaut werden? § 75", instrument="BO Wien")

    assert lookup.client.fetch_calls == [lookup.WIEN_URL]
    assert "\n[1] § 75" in output
