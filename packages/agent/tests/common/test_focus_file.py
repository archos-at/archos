import pytest

from agent.common.focus_file import get_focused_file_name
from agent.common.focus_file import get_focused_shelf
from agent.common.focus_file import set_turn_intent


@pytest.mark.parametrize("shelf", ["session", "project", "office_shelf"])
def test_an_open_file_names_its_shelf(shelf):
    set_turn_intent(file_name="Protokoll.pdf", shelf=shelf)
    try:
        assert get_focused_file_name() == "Protokoll.pdf"
        assert get_focused_shelf() == shelf
    finally:
        set_turn_intent()
