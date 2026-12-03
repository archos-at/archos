from __future__ import annotations

import pytest
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage

from agent.drawings import sheet_count
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_measure import Request
from agent.tools.drawings import tape

SOCKET_PT = 12.0
ROOMS = [(120 + (number % 7) * 90, 200 + (number // 7) * 160) for number in range(14)]
LEGEND = (900, 600)


def _socket(page: SheetPage, at: tuple[float, float]) -> None:
    x, y = at
    page.style(width=0.25)
    page.rect(x, y, SOCKET_PT, SOCKET_PT)
    page.line(x, y + SOCKET_PT / 2, x + SOCKET_PT, y + SOCKET_PT / 2)
    page.line(x + SOCKET_PT / 2, y + SOCKET_PT, x + SOCKET_PT / 2, y + SOCKET_PT + 6)


@pytest.fixture(scope="module")
def plan() -> SheetPage:
    page = SheetPage()
    for at in [*ROOMS, LEGEND]:
        _socket(page, at)
    return page


def _box_around(page: SheetPage, at: tuple[float, float]) -> list[float]:
    width, height = page.shown_size()
    corners = [page.shown(at[0] - 3, at[1] - 3), page.shown(at[0] + SOCKET_PT + 3, at[1] + SOCKET_PT + 9)]
    xs, ys = sorted(x for x, _ in corners), sorted(y for _, y in corners)
    return [xs[0] / width, ys[0] / height, (xs[1] - xs[0]) / width, (ys[1] - ys[0]) / height]


def _holds(box: list[float], page: SheetPage, at: tuple[float, float]) -> bool:
    x, y = page.shown_share(at[0] + SOCKET_PT / 2, at[1] + SOCKET_PT / 2)
    return box[0] <= x <= box[0] + box[2] and box[1] <= y <= box[1] + box[3]


def _counted(page: SheetPage, example: tuple[float, float]) -> dict:
    found = sheet_count.count(sheet_of(page), _box_around(page, example), Request())
    assert isinstance(found, Count)
    return tape.structured(found)["count"]


def test_the_legend_example_is_not_counted_so_the_plan_reads_fourteen(plan) -> None:
    count = _counted(plan, LEGEND)

    assert count["total"] == 14 == len(count["boxes"])
    assert count["withExample"] == 15
    assert not any(_holds(box, plan, LEGEND) for box in count["boxes"])
    assert all(any(_holds(box, plan, at) for box in count["boxes"]) for at in ROOMS)


def test_an_example_on_the_plan_is_set_apart_and_counted_once_with_it(plan) -> None:
    count = _counted(plan, ROOMS[3])

    assert count["total"] == 14 and count["withExample"] == 15
    assert not any(_holds(box, plan, ROOMS[3]) for box in count["boxes"])
    assert any(_holds(box, plan, LEGEND) for box in count["boxes"])


def test_the_text_states_the_number_besides_the_example_and_with_it(plan) -> None:
    text = sheet_count.render_count(sheet_count.count(sheet_of(plan), _box_around(plan, LEGEND), Request()))

    assert text.startswith("count: 14 occurrences of the symbol besides the example")
    assert "15 with the example, if the example itself sits on the plan rather than in a legend" in text
    assert "  14: [" in text and "  15: [" not in text and "  example: [" in text
