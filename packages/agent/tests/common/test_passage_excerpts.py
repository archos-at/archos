from __future__ import annotations

from agent.common.passage_excerpts import excerpts_of
from agent.common.passage_excerpts import places_only_unless_asked
from agent.common.passage_excerpts import printing_excerpts


def test_beside_an_answering_table_the_passages_are_listed_by_place_only():
    with places_only_unless_asked(True):
        assert excerpts_of(25) == 0
    with places_only_unless_asked(False):
        assert excerpts_of(25) == 25


def test_a_count_the_caller_asked_for_still_holds_beside_the_table():
    with printing_excerpts(3), places_only_unless_asked(True):
        assert excerpts_of(25) == 3
