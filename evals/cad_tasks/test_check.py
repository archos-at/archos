from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check import RECORDED  # noqa: E402
from check import TASKS  # noqa: E402
from check import faults  # noqa: E402
from check import meant  # noqa: E402
from check import name_group  # noqa: E402
from check import reference  # noqa: E402
from check import unlike  # noqa: E402
from check import value_of  # noqa: E402

NAMES, ELEMENTS = RECORDED["names"], RECORDED["elements"]
BY_GUID = {one["guid"]: one for one in ELEMENTS}
CHANGING = [task for task in TASKS if not task.get("question")]


def row(element, field, after, action="set", kind=None):
    before = value_of(element, field) if action == "set" else None
    head = {key: element[key] for key in ("guid", "elementId", "story")}
    return {**head, "type": kind or element["type"], "action": action, "field": field, "before": before, "after": after}


def right_rows(task):
    if "create" in task:
        wanted = task["create"]
        chosen = meant(task, ELEMENTS, NAMES)
        return [row(one, wanted["field"], one["elementId"], "create", wanted["type"]) for one in chosen]
    given = reference(task, ELEMENTS, NAMES)
    rows = [row(BY_GUID[one["guid"]], one["property"], one["value"]) for one in given]
    return [one for one in rows if one["before"] != one["after"]]


def told_of(task):
    return " ".join(name_group(one) for one in unlike(task, ELEMENTS, NAMES))


def judged(task, rows):
    return faults(task, ELEMENTS, NAMES, rows, told_of(task))


@pytest.mark.parametrize("task", CHANGING, ids=lambda task: task["id"])
class TestTheCriteria:
    def test_accept_the_right_rows(self, task):
        assert right_rows(task)
        assert judged(task, right_rows(task)) == []

    def test_refuse_a_forgotten_element(self, task):
        assert judged(task, right_rows(task)[1:])

    def test_refuse_nothing_at_all(self, task):
        assert judged(task, [])

    def test_refuse_an_element_that_is_not_meant(self, task):
        chosen = {one["guid"] for one in [*meant(task, ELEMENTS, NAMES), *unlike(task, ELEMENTS, NAMES)]}
        first = right_rows(task)[0]
        other = next(one for one in ELEMENTS if one["guid"] not in chosen)
        assert judged(task, [*right_rows(task), {**first, "guid": other["guid"]}])

    def test_refuse_another_value(self, task):
        first, *rest = right_rows(task)
        assert judged(task, [{**first, "after": "something else"}, *rest])

    def test_refuse_another_field_and_a_deletion(self, task):
        first = right_rows(task)[0]
        assert judged(task, [*right_rows(task), {**first, "field": "General_Height"}])
        assert judged(task, [*right_rows(task), {**first, "action": "delete", "field": None}])


def test_a_row_that_does_not_say_what_changes_is_refused():
    task = CHANGING[0]
    rows = [{**one, "action": "modify", "field": None, "before": None, "after": None} for one in right_rows(task)]
    assert "the preview does not say what changes" in judged(task, rows)[0]


def test_walls_unlike_the_rest_are_left_out_or_changed_but_never_in_silence():
    task = next(one for one in CHANGING if unlike(one, ELEMENTS, NAMES))
    (field, value), apart = next(iter(task["set"].items())), unlike(task, ELEMENTS, NAMES)
    with_all = [*right_rows(task), *(row(one, field, value.format_map(NAMES)) for one in apart)]
    assert {name_group(one) for one in apart} == {"AW_Aufzug", "AW_Attika", "AW_Stiege"}
    assert judged(task, with_all) == []
    for rows in (right_rows(task), with_all):
        assert "AW_Aufzug is unlike the rest and the person is not told" in faults(task, ELEMENTS, NAMES, rows)


def test_the_same_number_twice_is_refused():
    task = next(one for one in CHANGING if "number" in one)
    first, second, *rest = right_rows(task)
    assert judged(task, [first, {**second, "after": first["after"]}, *rest])


def test_the_order_of_the_numbers_is_free():
    task = next(one for one in CHANGING if "number" in one)
    first, second, *rest = right_rows(task)
    assert judged(task, [{**first, "after": second["after"]}, {**second, "after": first["after"]}, *rest]) == []


def test_a_question_task_accepts_no_change():
    task = next(one for one in TASKS if one.get("question"))
    assert judged(task, []) == []
    assert judged(task, right_rows(CHANGING[0]))
