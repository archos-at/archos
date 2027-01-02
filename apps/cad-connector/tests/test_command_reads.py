from types import SimpleNamespace

import pytest
from tapir_archicad_mcp.tools.custom.command_discovery import archicad_list_commands

from cad_connector import command_reads
from cad_connector.command_policy import command_policy
from cad_connector.official_server import ToolAnswer
from cad_connector.wire import CommandsInput

ROWS = [{"rowNumber": one} for one in range(250)]
TABLE = command_policy().commands["elements_get_element_table"]


async def _hundred_at_a_time(command: str, params: dict | None, token: str | None) -> ToolAnswer:
    start = int(token or 0)
    rows, goes_on = ROWS[start : start + 100], start + 100 < len(ROWS)
    pagination = {"total": len(ROWS), "returned": len(rows), "truncated": goes_on}
    more = {"next_page_token": str(start + 100)} if goes_on else {}
    return ToolAnswer({"totalRowCount": len(ROWS), "rows": rows, "pagination": pagination, **more})


@pytest.mark.parametrize(("room", "lengths"), [(1_000_000, [250]), (4_400, [200, 50]), (10, [100, 100, 50])])
async def test_a_list_is_as_long_as_it_can_be_sent_and_goes_on_with_its_token(monkeypatch, room, lengths):
    monkeypatch.setattr(command_reads, "JOINED_BYTES", room)
    archicad = SimpleNamespace(archicad=SimpleNamespace(answer=_hundred_at_a_time))
    parts, token = [], None
    for length in lengths:
        found, token = await command_reads._joined(archicad, TABLE, {}, token)
        parts.append(found.content["rows"])
        pagination = {"total": 250, "returned": length, "truncated": token is not None}
        assert found.content == {"totalRowCount": 250, "rows": parts[-1], "pagination": pagination}
    assert token is None
    assert [row for part in parts for row in part] == ROWS


async def _searched(*keywords: str) -> dict:
    async def call_tool(name: str, asked: dict) -> ToolAnswer:
        return ToolAnswer(archicad_list_commands(**asked).model_dump())

    async def server() -> SimpleNamespace:
        return SimpleNamespace(call_tool=call_tool)

    instance = SimpleNamespace(version=29, archicad=SimpleNamespace(server=server))
    return await command_reads.list_commands(instance, CommandsInput(keywords=list(keywords)))


def _described(found: dict) -> list[str]:
    return [one["name"] for one in found["commands"]]


@pytest.mark.parametrize("keywords", [("modify", "dimensions"), ("dimension", "text")])
async def test_a_command_that_answers_to_every_keyword_is_described(keywords):
    assert "elements_modify_associative_dimensions" in _described(await _searched(*keywords))


async def test_every_keyword_has_its_own_best_command_described():
    described = _described(await _searched("stairs", "hotlink"))
    assert any("stair" in name for name in described)
    assert any("hotlink" in name for name in described)


async def test_matches_past_the_described_ones_are_named():
    found = await _searched("dimension", "text")
    further = found["further"]["names"]
    assert "elements_modify_labels" in further
    assert not set(_described(found)) & set(further)
    assert found["further"]["all"] is False
    assert all(command_policy().commands[name].access != "refused" for name in further)


async def test_a_command_is_found_by_its_exact_name():
    assert _described(await _searched("elements_modify_stairs"))[0] == "elements_modify_stairs"


async def test_the_longest_keywords_still_search():
    assert (await _searched(*(["dimension " * 6] * 8)))["commands"]


async def test_nothing_that_matches_names_nothing():
    assert await _searched("zzzqq") == {"commands": []}
