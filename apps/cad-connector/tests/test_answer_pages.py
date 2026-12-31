import pytest

from cad_connector import answer_pages
from cad_connector.answer_pages import ANSWERS_KEPT, AnswerPages
from cad_connector.wire import CallFailed

TABLE = "elements_get_element_table"
ROWS = [{"rowNumber": one} for one in range(250)]
ANSWER = {"totalRowCount": len(ROWS), "columns": ["rowNumber"], "rows": ROWS}


@pytest.mark.parametrize("room", [1_000, 4_000, 10])
def test_a_list_that_is_too_long_goes_on_with_its_token(monkeypatch, room):
    monkeypatch.setattr(answer_pages, "PAGE_BYTES", room)
    pages = AnswerPages()
    page = pages.first(TABLE, ANSWER)
    parts = [page]
    while page.token:
        page = pages.following(TABLE, page.token)
        parts.append(page)
    assert [row for part in parts for row in part.content["rows"]] == ROWS
    assert all(part.content["columns"] == ["rowNumber"] and part.content["rows"] for part in parts)
    shown = [part.content["pagination"] for part in parts]
    assert [one["returned"] for one in shown] == [len(part.content["rows"]) for part in parts]
    assert [one["truncated"] for one in shown] == [True] * (len(parts) - 1) + [False]
    assert {one["total"] for one in shown} == {250}


def test_a_page_is_as_long_as_it_can_be_sent(monkeypatch):
    monkeypatch.setattr(answer_pages, "PAGE_BYTES", 4_000)
    page = AnswerPages().first(TABLE, ANSWER)
    assert 3_900 < answer_pages._size(page.content["rows"]) <= 4_000


def test_what_fits_stays_as_it_came():
    page = AnswerPages().first(TABLE, ANSWER)
    assert (page.content, page.token) == (ANSWER, None)


def test_a_token_can_be_asked_for_again(monkeypatch):
    monkeypatch.setattr(answer_pages, "PAGE_BYTES", 1_000)
    pages = AnswerPages()
    token = pages.first(TABLE, ANSWER).token
    assert pages.following(TABLE, token).content == pages.following(TABLE, token).content


def test_a_token_that_is_no_longer_kept_says_how_to_go_on(monkeypatch):
    monkeypatch.setattr(answer_pages, "PAGE_BYTES", 1_000)
    pages = AnswerPages()
    first = pages.first(TABLE, ANSWER).token
    for _ in range(ANSWERS_KEPT):
        last = pages.first(TABLE, ANSWER).token
    for command, token in ((TABLE, first), ("elements_get_all_elements", last)):
        with pytest.raises(CallFailed, match="Ask again without it"):
            pages.following(command, token)
