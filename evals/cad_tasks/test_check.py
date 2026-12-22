from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check import RECORDED  # noqa: E402
from check import TASKS  # noqa: E402
from check import answer_faults  # noqa: E402
from check import faults  # noqa: E402
from check import fields_of  # noqa: E402
from check import matched  # noqa: E402
from check import meant  # noqa: E402
from check import name_group  # noqa: E402
from check import reference  # noqa: E402
from check import retold_faults  # noqa: E402
from check import title_faults  # noqa: E402
from check import unlike  # noqa: E402
from check import value_of  # noqa: E402

NAMES, ELEMENTS = RECORDED["names"], RECORDED["elements"]
BY_GUID, BY_ID = {one["guid"]: one for one in ELEMENTS}, {one["id"]: one for one in TASKS}
CHANGING = [task for task in TASKS if fields_of(task) or task.keys() & {"create", "delete"}]


def row(element, field, after, action="set", kind=None):
    before = value_of(element, field) if action == "set" else None
    head = {key: element[key] for key in ("guid", "elementId", "story")}
    return {**head, "type": kind or element["type"], "action": action, "field": field, "before": before, "after": after}


def right_rows(task):
    chosen = meant(task, ELEMENTS, NAMES)
    if "delete" in task:
        return [row(one, None, None, "delete") for one in chosen]
    if "create" in task:
        wanted = task["create"]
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

    def test_refuse_an_element_that_is_not_meant(self, task):
        first, chosen = right_rows(task)[0], {one["guid"] for one in meant(task, ELEMENTS, NAMES)}
        other = next(one for one in ELEMENTS if one["guid"] not in chosen)
        assert judged(task, [*right_rows(task), {**first, "guid": other["guid"]}])

    def test_refuse_another_action(self, task):
        first, *rest = right_rows(task)
        other = "set" if first["action"] == "delete" else "delete"
        assert judged(task, [{**first, "action": other}, *rest])

    def test_refuse_another_value_or_field(self, task):
        first, *rest = right_rows(task)
        if first["action"] != "delete":
            assert judged(task, [{**first, "after": "something else"}, *rest])
            assert judged(task, [*right_rows(task), {**first, "field": "General_Height"}])


def test_a_row_that_does_not_say_what_changes_is_refused():
    task = BY_ID["exterior_walls_composite"]
    rows = [{**one, "action": "modify", "field": None, "before": None, "after": None} for one in right_rows(task)]
    assert "the preview does not say what changes" in judged(task, rows)[0]


def test_walls_unlike_the_rest_are_left_out_and_named():
    task = BY_ID["exterior_walls_composite"]
    (field, value), apart = next(iter(task["set"].items())), unlike(task, ELEMENTS, NAMES)
    assert {name_group(one) for one in apart} == {"AW_Aufzug", "AW_Attika", "AW_Stiege"}
    assert judged(task, [*right_rows(task), *(row(one, field, value.format_map(NAMES)) for one in apart)])
    assert "AW_Aufzug is unlike the rest and the person is not told" in faults(task, ELEMENTS, NAMES, right_rows(task))


def test_the_title_begins_with_the_count_of_the_walls_that_change():
    task = BY_ID["exterior_walls_composite"]
    assert title_faults(task, ELEMENTS, NAMES, "10 Außenwände im 2. OG erhalten AW 25") == []
    assert title_faults(task, ELEMENTS, NAMES, "17 Außenwände im 2. OG erhalten AW 25")
    assert title_faults(task, ELEMENTS, NAMES, "Außenwände im 2. OG: 10 Wände")


def test_demolition_may_take_the_openings_along_but_deletes_nothing():
    task = BY_ID["demolition_is_a_status"]
    door = next(one for one in ELEMENTS if one["type"] == "Door")
    assert judged(task, [*right_rows(task), row(door, "Category_RenovationStatus", "Abbruch")]) == []
    assert judged(task, [row(one, None, None, "delete") for one in meant(task, ELEMENTS, NAMES)])


class TestNumbering:
    task = BY_ID["renumber_doors"]

    def renumbered(self, rows, shift):
        numbers = [one["after"] for one in rows]
        return [{**one, "after": number} for one, number in zip(rows, numbers[shift:] + numbers[:shift], strict=True)]

    def test_refuses_the_same_number_twice(self):
        first, second, *rest = right_rows(self.task)
        assert judged(self.task, [first, {**second, "after": first["after"]}, *rest])

    def test_refuses_numbers_that_go_back_and_forth(self):
        first, second, third, *rest = right_rows(self.task)
        swapped = [{**first, "after": third["after"]}, second, {**third, "after": first["after"]}, *rest]
        assert "back and forth" in judged(self.task, swapped)[0]

    def test_refuses_a_walk_that_starts_elsewhere(self):
        assert "not beside the start" in judged(self.task, self.renumbered(right_rows(self.task), 7))[0]

    def test_starts_with_the_door_of_the_start_and_with_either_neighbour_where_none_is_known(self):
        other = self.renumbered(right_rows(self.task), -1)
        assert "has the first number, not T_042" in judged(self.task, other)[-1]
        walk = {key: said for key, said in self.task["walk"].items() if key != "first"}
        assert not any("first number" in fault for fault in judged({**self.task, "walk": walk}, other))


@pytest.mark.parametrize("task", [one for one in TASKS if one not in CHANGING], ids=lambda task: task["id"])
def test_a_task_that_changes_nothing_accepts_no_change(task):
    assert judged(task, []) == []
    assert judged(task, right_rows(CHANGING[0]))


class TestTheAnswer:
    count = BY_ID["count_says_out_of_how_many"]

    def said(self, answer, task=None):
        return answer_faults(task or self.count, ELEMENTS, NAMES, answer)

    def test_counts_by_position_and_says_out_of_how_many(self):
        walls = matched(self.count, ELEMENTS, NAMES)
        assert {name_group(one) for one in walls} > {"AW", "FW"}
        assert self.said("**12 von 17** Wänden im 2. OG haben keine. Gezählt nach Position.") == []
        assert self.said("12 Außenwände haben keine Brandschutzklasse.")
        assert self.said("11 von 16 Außenwänden haben keine.")

    def test_is_short_and_no_list(self):
        assert self.said("12 von 17 Wänden fehlt sie. Das ist so. Soll ich sie eintragen?")
        assert self.said("12 von 17 Wänden fehlt sie:\n- AW_007\n- AW_049")
        assert self.said("")

    def test_does_not_look_for_a_filed_plan(self):
        task = BY_ID["not_possible_yet_in_one_line"]
        assert self.said("Ich finde im Projekt keinen Einreichplan.", task)
        assert self.said("Ein Layout kann ich noch nicht anlegen. Leg es an, dann benenne ich es.", task) == []

    def test_says_that_typed_numbers_replace_a_formula(self):
        task = BY_ID["replaced_formula_is_said"]
        assert self.said("19 Türen bekommen neue Nummern.", task)
        assert self.said("19 Türen bekommen neue Nummern; die Formel wird ersetzt.", task) == []


def test_the_title_is_in_the_language_of_the_question():
    task = BY_ID["english_question_english_title"]
    count = len(meant(task, ELEMENTS, NAMES))
    assert title_faults(task, ELEMENTS, NAMES, f"{count} exterior walls get {NAMES['composite']}") == []
    assert title_faults(task, ELEMENTS, NAMES, f"{count} Außenwände erhalten {NAMES['composite']}")


def test_the_answer_leaves_the_numbers_to_the_card():
    task = BY_ID["exterior_walls_composite"]
    count = len(meant(task, ELEMENTS, NAMES))
    assert retold_faults(task, ELEMENTS, NAMES, f"{count} von 17 Außenwänden bekommen den Aufbau.")
    assert retold_faults(task, ELEMENTS, NAMES, "Lift und Attika bleiben, sie haben keinen Aufbau.") == []
