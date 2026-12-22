from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor

from agent_testing import sorting
from agent_testing.sheets import plan_sheet
from knowledge_layer_testing.drawing_sheets import NumberedPlan
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.common import decisions
from agent.drawings import kept_sorting
from agent.drawings import sheet_count
from agent.drawings import sheet_kinds
from agent.drawings import symbol_candidates
from agent.drawings import symbol_groups
from agent.drawings.sheet_count import Count
from agent.drawings.sheet_measure import Request

PLAN_PDF = build_sheet_pdf([NumberedPlan().page])


def _never(_page: bytes, _language: str | None) -> tuple[dict, dict]:
    raise AssertionError("the sheet's kinds were listed again")


def _count(sheet, what: str | None, namer=None) -> Count:
    found = sheet_count.count(sheet, None, Request(page=1), what=what, namer=namer or sorting.namer("door", "window"))
    assert isinstance(found, Count)
    return found


def _groups(sheet) -> int:
    return len(
        symbol_groups.groups(sheet, symbol_candidates.places(sheet, (0, 0, sheet.width_pt, sheet.height_pt)).boxes)
    )


def test_a_page_sorted_once_is_counted_again_on_another_server_without_asking(monkeypatch):
    sorter = sorting.install(
        monkeypatch, lambda n: (("door", 0.9), ("window", 0.9))[n % 2], {"doors": frozenset({"door"})}
    )
    first = plan_sheet(PLAN_PDF)
    before = _count(first, "doors")
    kept = kept_sorting.unsaved(first)
    asked = sorter.sorted

    again = plan_sheet(PLAN_PDF)
    kept_sorting.restore(again, kept, sheet_kinds.kept_kinds)
    after = _count(again, "doors", namer=_never)

    assert asked == _groups(first) and sorter.sorted == asked
    assert after.total == before.total and after.boxes == before.boxes
    assert kept_sorting.unsaved(again) is None


def test_a_word_the_sheet_does_not_name_sorts_again_only_the_groups_not_surely_sorted(monkeypatch):
    sorter = sorting.install(monkeypatch, lambda n: ("door", 0.9) if n % 2 == 0 else ("window", 0.5))
    sheet = plan_sheet(PLAN_PDF)
    _count(sheet, None)
    groups = _groups(sheet)

    _count(sheet, "sockets")

    assert sorter.sorted == groups + groups // 2
    kept = kept_sorting.unsaved(sheet)
    assert {"name": "sockets", "looks": "sockets", "role": "asked"} in kept["kinds"]


def test_what_was_kept_is_not_sent_again(monkeypatch):
    sorting.install(monkeypatch, lambda n: ("door", 0.9))
    sheet = plan_sheet(PLAN_PDF)
    _count(sheet, None)

    kept = kept_sorting.unsaved(sheet)
    kept_sorting.saved(sheet)
    _count(sheet, None)

    assert kept["groups"] and kept["kinds"][0] == {"name": "door", "looks": "door: as drawn", "role": "counted"}
    assert all(group["shares"] == {"door": 0.9} for group in kept["groups"])
    assert kept_sorting.unsaved(sheet) is None


def test_a_count_says_what_else_the_page_holds_with_how_many(monkeypatch):
    sorting.install(monkeypatch, lambda n: (("door", 0.9), ("window", 0.9))[n % 2], {"doors": frozenset({"door"})})
    sheet = plan_sheet(PLAN_PDF)

    found = _count(sheet, "doors")

    on_sheet = {item.kind: item.found for item in found.on_sheet}
    assert set(on_sheet) == {"door", "window"} and on_sheet["door"] == found.total


def test_a_kept_sorting_that_is_no_sorting_is_ignored():
    sheet = plan_sheet(PLAN_PDF)

    kept_sorting.restore(
        sheet,
        {"kinds": "door", "groups": [{"fingerprint": 3}, {"fingerprint": "a", "nothing": 7}]},
        sheet_kinds.kept_kinds,
    )

    assert kept_sorting.shares(sheet) == {"a": {}} and kept_sorting.KINDS not in sheet.memo


def test_two_counts_at_once_on_one_page_read_and_sort_it_once(monkeypatch):
    sorter = sorting.install(monkeypatch, lambda n: (("door", 0.9), ("window", 0.9))[n % 2])
    sheet = plan_sheet(PLAN_PDF)
    named = []
    start = threading.Barrier(2)

    def namer(page: bytes, language: str | None) -> tuple[dict, dict]:
        named.append(page)
        time.sleep(0.2)
        return sorting.namer("door", "window")(page, language)

    def count(what: str) -> Count:
        start.wait()
        return _count(sheet, what, namer=namer)

    with ThreadPoolExecutor(2) as pool:
        doors, windows = pool.map(count, ("door", "window"))

    assert len(named) == 1 and sorter.sorted == _groups(sheet)
    assert doors.total and windows.total


def test_a_count_that_waits_for_another_still_has_its_whole_time_to_sort(monkeypatch):
    sorter = sorting.install(monkeypatch, lambda n: ("door", 0.5))
    left: list[float] = []
    many = sorter.many

    def timed(states: list, questions: dict, *, slot: str, deadline: float | None = None, **rest) -> list:
        if slot == sheet_kinds.SORT_SLOT and deadline is not None:
            left.append(deadline - time.monotonic())
        return many(states, questions, slot=slot, deadline=deadline, **rest)

    monkeypatch.setattr(decisions, "decide_many_blocking", timed)
    sheet = plan_sheet(PLAN_PDF)
    start = threading.Barrier(2)

    def namer(page: bytes, language: str | None) -> tuple[dict, dict]:
        time.sleep(1.0)
        return sorting.namer("door")(page, language)

    def count(what: str) -> Count:
        start.wait()
        return _count(sheet, what, namer=namer)

    with ThreadPoolExecutor(2) as pool:
        list(pool.map(count, ("door", "socket")))

    first, second = left
    assert second > first - 0.5, "the second count lost the second it waited for the first"
