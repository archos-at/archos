import pytest

from agent.common.focus_file import get_focused_file_name
from agent.common.focus_file import get_focused_shelf
from agent.common.focus_file import get_turn_shelves
from agent.common.focus_file import set_focus
from agent.common.focus_file import set_turn_intent
from agent.common.focus_file import shelves_for_turn


@pytest.mark.parametrize(
    ("source_preset", "expected"),
    [
        ("project", frozenset({"project", "session", "base"})),
        ("office", frozenset({"office_shelf", "session", "base"})),
        ("law", frozenset({"base"})),
        (None, None),
        ("nope", None),
    ],
)
def test_only_the_chosen_preset_narrows_the_shelves(source_preset, expected):
    assert shelves_for_turn(source_preset=source_preset) == expected


@pytest.mark.parametrize("shelf", ["session", "project", "office_shelf"])
def test_an_open_file_names_its_shelf_but_hides_no_other_shelf(shelf):
    set_turn_intent(file_name="Protokoll.pdf", shelf=shelf)
    try:
        assert get_focused_file_name() == "Protokoll.pdf"
        assert get_focused_shelf() == shelf
        assert get_turn_shelves() is None
    finally:
        set_turn_intent()


def test_an_open_file_keeps_the_preset_the_person_chose():
    set_turn_intent(file_name="Protokoll.pdf", shelf="session", source_preset="project")
    assert get_focused_file_name() == "Protokoll.pdf"
    assert get_focused_shelf() == "session"
    assert get_turn_shelves() == frozenset({"project", "session", "base"})
    set_turn_intent()
    assert get_focused_file_name() is None
    assert get_focused_shelf() is None
    assert get_turn_shelves() is None


def test_set_turn_intent_from_preset():
    set_turn_intent(source_preset="law")
    assert get_focused_file_name() is None
    assert get_turn_shelves() == frozenset({"base"})
    set_turn_intent()
    assert get_turn_shelves() is None


def test_set_focus_ignores_client_include_shelves():
    set_focus(file_name="Protokoll.pdf", shelf="session", include_shelves=["office_shelf", "base"])
    assert get_focused_file_name() == "Protokoll.pdf"
    assert get_focused_shelf() == "session"
    assert get_turn_shelves() is None
    set_focus()
    assert get_focused_file_name() is None
    assert get_focused_shelf() is None
    assert get_turn_shelves() is None
