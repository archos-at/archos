from __future__ import annotations

from agent_testing.file_service import word
from agent_testing.file_service import words
from knowledge_layer.sheet import crop_text as module
from knowledge_layer.sheet.crop_text import printed_text

from agent.common.files_contract import PageWords

A1 = (2384.0, 1684.0)


def _read(*placed: dict, width: float = A1[0], height: float = A1[1], **rest) -> PageWords:
    return PageWords.model_validate(words(*placed, width=width, height=height, **rest))


def test_a_whole_page_lists_every_figure_with_its_place_and_names_the_sheet():
    text = printed_text(_read(word("2,38⁵", 1010.0, 881.0), word("M 1:100", 200.0, 1584.0)), boxed=False)

    assert "841 x 594 mm (A1)" in text.head and "on this page" in text.head
    assert text.lines == (f"2,38⁵ | x={1010 / A1[0]:.3f} y={881 / A1[1]:.3f}", "M 1:100 | x=0.084 y=0.941")


def test_a_box_says_its_words_are_inside_it_and_an_empty_one_says_so():
    boxed = printed_text(_read(word("2,38⁵", 1010.0, 881.0)), boxed=True)
    elsewhere = _read(word("2,38⁵", 1010.0, 881.0)).model_copy(update={"words": []})

    empty = printed_text(elsewhere, boxed=True)

    assert "inside this box" in boxed.head
    assert empty.lines == () and "No printed text has its centre inside this box" in empty.head


def test_a_page_with_no_printed_text_says_it_has_no_text_layer():
    text = printed_text(_read(), boxed=False)

    assert text.lines == () and "no text layer" in text.head


def test_the_list_is_bounded_and_says_it_was_cut_keeping_the_largest_text(monkeypatch):
    placed = [word(f"n{index}", 50.0 + 30 * (index % 10), 100.0 + 20 * (index // 10), size=5) for index in range(30)]
    monkeypatch.setattr(module, "MAX_FIGURES", 8)

    text = printed_text(_read(*placed, word("TITLE", 400.0, 600.0, size=20)), boxed=False)

    assert len(text.lines) == 8
    assert "8 of 31 are listed" in text.head
    assert any(line.startswith("TITLE | ") for line in text.lines)


def test_one_figure_longer_than_the_bound_does_not_drop_the_others(monkeypatch):
    monkeypatch.setattr(module, "MAX_CHARACTERS", 20)

    text = printed_text(_read(word("X" * 30, 50.0, 200.0, size=20), word("short", 50.0, 300.0, size=8)), boxed=False)

    assert [line.split(" | ")[0] for line in text.lines] == ["short"]


def test_text_turned_upward_is_named_counterclockwise_as_a_reader_turns_the_sheet():
    text = printed_text(_read(word("Schnitt", 100.0, 100.0, turn=270)), boxed=False)

    assert text.lines[0].endswith(" | 90°")


def test_a_sheet_is_measured_in_its_user_unit_and_as_shown():
    turned = printed_text(_read(word("A", 1.0, 1.0), width=A1[1], height=A1[0]), boxed=False)
    large = printed_text(_read(word("A", 1.0, 1.0), unit=2.0), boxed=False)

    assert "594 x 841 mm (A1)" in turned.head
    assert "The sheet is 1682 x 1188 mm" in large.head
