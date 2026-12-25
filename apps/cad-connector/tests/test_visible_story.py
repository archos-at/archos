import asyncio
from types import SimpleNamespace

import pytest

from cad_connector.change_plan import PlannedStep
from cad_connector.change_stories import changing_stories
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


@pytest.mark.parametrize(
    ("title", "listed", "owner"),
    [("RecreateDoors", "doors", "ownerWallId"), ("RecreateSkylights", "skylights", "ownerId")],
)
def test_an_opening_made_anew_is_seen_on_the_story_of_what_it_goes_into(title, listed, owner):
    drafts = {OPENING: draft_of(OPENING, listed, 0), HOST: draft_of(HOST, "Roof", 1)}
    step = PlannedStep(0, title, title, {listed: [{**item(OPENING), owner: {"guid": HOST}}]}, rehearsed=False)
    plan = SimpleNamespace(steps=[step], creations=[], drafts=drafts)
    assert asyncio.run(changing_stories(SimpleNamespace(stories=stories), plan)) == [1]
