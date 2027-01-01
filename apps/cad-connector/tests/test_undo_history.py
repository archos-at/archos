import asyncio
from types import SimpleNamespace

import pytest

from cad_connector.undo_history import History, title_in
from cad_connector.wire import CallFailed

NAME = "Walls: Fire rating · 10:00:00"


class UndoList:
    def __init__(self, last: str) -> None:
        self.last = last

    async def call(self, _command: str, _asked: dict) -> dict:
        raise CallFailed("archicad", f"The command's menu text is 'Undo {self.last}' now, not '?'.")


@pytest.mark.parametrize(
    ("last", "name"), [("Move", NAME), (NAME, f"{NAME}+"), (f"{NAME}+", f"{NAME}++"), (f"{NAME} (2)", f"{NAME}+")]
)
def test_a_change_never_shares_its_name_with_the_step_below_it(last, name):
    history = asyncio.run(History.begun(SimpleNamespace(archicad=UndoList(last)), NAME))
    assert (history.name, title_in(history.name)) == (name, title_in(NAME))
    assert name not in history.top
