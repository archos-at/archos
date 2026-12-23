import asyncio
from types import SimpleNamespace

import pytest

from cad_connector.change_plan import PlannedStep
from cad_connector.change_stories import changing_stories
from cad_connector.created_elements import copy_of
from cad_connector.element_drafts import ElementDraft
from cad_connector.instances import Story

FACADE, OPENING, HOST, LINE = (f"FA000000-0000-4000-8000-00000000000{one}" for one in range(4))
STORIES = [Story(index=index, name=str(index), elevation=index * 3.0) for index in (-2, -1, 0, 1)]


def item(guid: str) -> dict:
    return {"elementId": {"guid": guid}}


def draft_of(guid: str, kind: str, story: int) -> ElementDraft:
    return ElementDraft.of(guid, {"type": kind, "floorIndex": story, "details": {}})


async def stories() -> list[Story]:
    return STORIES


@pytest.mark.parametrize("copied", [True, False])
@pytest.mark.parametrize(("height", "story"), [(-0.05, -1), (0.0, 0), (3.2, 1)])
def test_a_facade_is_seen_on_the_story_of_its_height_and_not_on_its_home_story(height, story, copied):
    detail = {"type": "CurtainWall", "floorIndex": -2, "details": {"zCoordinate": height}}
    draft = ElementDraft.of(FACADE, detail)
    draft.move((0.25, 0.0, 0.0))
    step = PlannedStep(0, "elements_move_elements", "MoveElements", {"elements": [item(FACADE)]})
    copies, drafts = ([copy_of(0, 0, detail, draft.after)], {}) if copied else ([], {FACADE: draft})
    plan = SimpleNamespace(steps=[step], creations=copies, drafts=drafts)

    assert asyncio.run(changing_stories(SimpleNamespace(stories=stories), plan)) == [story]


@pytest.mark.parametrize(
    ("title", "listed", "owner"),
    [("RecreateDoors", "doors", "ownerWallId"), ("RecreateSkylights", "skylights", "ownerId")],
)
def test_an_opening_made_anew_is_seen_on_the_story_of_what_it_goes_into(title, listed, owner):
    drafts = {OPENING: draft_of(OPENING, listed, 0), HOST: draft_of(HOST, "Roof", 1)}
    step = PlannedStep(0, title, title, {listed: [{**item(OPENING), owner: {"guid": HOST}}]}, rehearsed=False)
    plan = SimpleNamespace(steps=[step], creations=[], drafts=drafts)
    assert asyncio.run(changing_stories(SimpleNamespace(stories=stories), plan)) == [1]


@pytest.mark.parametrize(("window", "found"), [("FloorPlan", [0]), ("Section", [])])
def test_a_line_that_is_split_is_on_a_story_only_where_it_is_drawn_on_the_floor_plan(window, found):
    step = PlannedStep(0, "elements_split_elements", "SplitElements", {"elements": [item(LINE)]}, rehearsed=False)
    plan = SimpleNamespace(steps=[step], creations=[], drafts={LINE: draft_of(LINE, "Line", 0)})

    async def call(command: str, asked: dict) -> dict:
        assert (command, asked) == ("app_get_containing_databases", {"elements": [item(LINE)]})
        return {"databases": [{"databaseId": {"guid": HOST}, "windowType": window, "name": ""}]}

    instance = SimpleNamespace(stories=stories, archicad=SimpleNamespace(call=call))
    assert asyncio.run(changing_stories(instance, plan)) == found
