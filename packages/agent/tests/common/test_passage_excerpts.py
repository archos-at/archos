from __future__ import annotations

import pytest

from agent.common.passage_excerpts import excerpts_of
from agent.common.passage_excerpts import places_only
from agent.common.passage_excerpts import printing_excerpts


@pytest.mark.parametrize("asked", [None, 0, 3, 50])
def test_places_only_carries_no_text_however_much_was_asked_for(asked: int | None):
    with printing_excerpts(asked), places_only(True):
        assert excerpts_of(25) == 0


def test_otherwise_the_asked_count_holds_and_all_carry_text_when_none_was_asked():
    with places_only(False):
        assert excerpts_of(25) == 25
    with printing_excerpts(3), places_only(False):
        assert excerpts_of(25) == 3
