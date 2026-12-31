import asyncio
from types import SimpleNamespace
from typing import cast

from cad_connector import element_reads
from cad_connector.instances import Instance, Story

STORY = Story(0, "Erdgeschoss", 0.0)
WALLS = [[f"WALL-{at}", f"W-{at}", "Wall", STORY.name] for at in range(5)]
AT_ONCE = 2


class LongTable:
    """Tapir 3.1.0, GetElementTable: `limit` rows an answer at most, and the count of all of them beside those."""

    async def everything(self, command: str, asked: dict, field: str) -> dict:
        assert (command, field) == ("elements_get_element_table", "rows")
        assert asked["limit"] <= AT_ONCE
        return {"rows": WALLS[asked["offset"] :][: asked["limit"]], "totalRowCount": len(WALLS)}


async def one_story() -> tuple[Story, ...]:
    return (STORY,)


def test_a_story_with_more_elements_than_one_answer_holds_is_read_whole(monkeypatch):
    monkeypatch.setattr(element_reads, "TABLE_ROWS", AT_ONCE)
    instance = cast(Instance, SimpleNamespace(archicad=LongTable(), stories=one_story))
    found = asyncio.run(element_reads.rows_of_story(instance, 0, ["Wall"]))
    assert [one.guid for one in found] == [one[0] for one in WALLS]
