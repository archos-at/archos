from __future__ import annotations

import asyncio
import contextvars

import pytest

from agent.common.image_view_budget import MAX_CONTACT_SHEETS_PER_TURN
from agent.common.image_view_budget import MAX_IMAGE_VIEWS_PER_TURN
from agent.common.image_view_budget import MAX_OVERVIEW_VIEWS_PER_TURN
from agent.common.image_view_budget import LooksSpent
from agent.common.image_view_budget import begin_image_view_budget
from agent.common.image_view_budget import end_image_view_budget
from agent.common.image_view_budget import get_image_view_budget
from agent.common.image_view_budget import remaining_views_text
from agent.common.image_view_budget import spent_text
from agent.common.image_view_budget import try_consume_image_view


def test_refuses_the_view_past_the_cap_and_recovers_at_turn_end():
    token = begin_image_view_budget()
    try:
        assert [try_consume_image_view() for _ in range(MAX_IMAGE_VIEWS_PER_TURN)] == [True] * MAX_IMAGE_VIEWS_PER_TURN
        assert try_consume_image_view() is False
        assert get_image_view_budget().remaining == 0
    finally:
        end_image_view_budget(token)
    assert get_image_view_budget() is None
    assert try_consume_image_view() is True  # unbound: not capped


def test_budgets_do_not_leak_between_contexts():

    async def turn(limit: int) -> int:
        token = begin_image_view_budget(limit=limit)
        try:
            await asyncio.sleep(0)
            return sum(1 for _ in range(10) if try_consume_image_view())
        finally:
            end_image_view_budget(token)

    async def both() -> tuple[int, int]:
        return await asyncio.gather(turn(2), turn(5))

    assert asyncio.run(both()) == [2, 5]

    token = begin_image_view_budget(limit=1)
    try:
        ctx = contextvars.copy_context()
        assert ctx.run(try_consume_image_view) is True
        assert ctx.run(try_consume_image_view) is False
    finally:
        end_image_view_budget(token)
    assert get_image_view_budget() is None


def test_at_most_two_of_the_six_are_whole_pages():
    token = begin_image_view_budget()
    try:
        overviews = [try_consume_image_view("overview") for _ in range(MAX_OVERVIEW_VIEWS_PER_TURN + 1)]
        assert overviews == [True] * MAX_OVERVIEW_VIEWS_PER_TURN + [False]
        regions = [try_consume_image_view("region") for _ in range(MAX_IMAGE_VIEWS_PER_TURN)]
        assert regions.count(True) == MAX_IMAGE_VIEWS_PER_TURN - MAX_OVERVIEW_VIEWS_PER_TURN
        assert remaining_views_text() == "0 looks left this turn (0 of them whole pages, 0 contact sheets)."
    finally:
        end_image_view_budget(token)
    assert remaining_views_text() == ""  # outside a turn there is nothing to count down


def test_the_whole_pages_left_never_exceed_the_looks_left():
    token = begin_image_view_budget()
    try:
        for _ in range(MAX_IMAGE_VIEWS_PER_TURN - 1):
            try_consume_image_view("region")
        assert remaining_views_text() == "1 look left this turn (1 of them whole pages, 1 contact sheet)."
    finally:
        end_image_view_budget(token)


def test_a_contact_sheet_spends_neither_whole_page_and_has_its_own_cap():
    token = begin_image_view_budget()
    try:
        sheets = [try_consume_image_view("contact_sheet") for _ in range(MAX_CONTACT_SHEETS_PER_TURN + 1)]
        assert sheets == [True] * MAX_CONTACT_SHEETS_PER_TURN + [False]
        assert get_image_view_budget().overviews_remaining == MAX_OVERVIEW_VIEWS_PER_TURN
        assert remaining_views_text() == "9 looks left this turn (4 of them whole pages, 0 contact sheets)."
    finally:
        end_image_view_budget(token)


def test_a_deck_is_seen_whole_looked_into_and_seen_whole_again_in_one_turn():
    token = begin_image_view_budget()
    try:
        spent = ["contact_sheet", "region", "region", "region", "contact_sheet"]
        assert all(try_consume_image_view(kind) for kind in spent)
        assert get_image_view_budget().remaining == MAX_IMAGE_VIEWS_PER_TURN - len(spent)
    finally:
        end_image_view_budget(token)


@pytest.mark.parametrize(
    ("period", "span"), [("turn", "per turn"), ("five_minutes", "in 5 minutes")], ids=["turn", "five_minutes"]
)
def test_a_spent_budget_is_told_in_the_period_it_is_counted_in(period, span):
    def told(kind, spent: LooksSpent) -> str:
        token = begin_image_view_budget(spent=spent, period=period)
        try:
            return spent_text("look", kind)
        finally:
            end_image_view_budget(token)

    pages = LooksSpent(looks=MAX_OVERVIEW_VIEWS_PER_TURN, pages=MAX_OVERVIEW_VIEWS_PER_TURN)
    sheets = LooksSpent(looks=MAX_CONTACT_SHEETS_PER_TURN, sheets=MAX_CONTACT_SHEETS_PER_TURN)
    looks = LooksSpent(looks=MAX_IMAGE_VIEWS_PER_TURN)
    assert f"at most {MAX_OVERVIEW_VIEWS_PER_TURN} whole pages {span}." in told("overview", pages)
    assert f"at most {MAX_CONTACT_SHEETS_PER_TURN} contact sheets {span}." in told("contact_sheet", sheets)
    assert f"at most {MAX_IMAGE_VIEWS_PER_TURN} looks {span}." in told("region", looks)


def test_a_client_counted_by_the_minute_is_told_to_answer_now_and_name_what_it_did_not_see():
    token = begin_image_view_budget(spent=LooksSpent(looks=MAX_IMAGE_VIEWS_PER_TURN), period="five_minutes")
    try:
        assert "answer now and name what you did not look at" in spent_text("look", "region")
    finally:
        end_image_view_budget(token)
