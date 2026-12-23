import asyncio
from types import SimpleNamespace

import pytest

from cad_connector.created_elements import copy_of
from cad_connector.element_drafts import ElementDraft
from cad_connector.instances import Story
from cad_connector.visible_story import changing_stories

FACADE = "FA000000-0000-4000-8000-000000000001"
STORIES = [Story(index=index, name=str(index), elevation=index * 3.0) for index in (-2, -1, 0, 1)]


@pytest.mark.parametrize("copied", [True, False])
@pytest.mark.parametrize(("height", "story"), [(-0.05, -1), (0.0, 0), (3.2, 1)])
def test_a_facade_is_seen_on_the_story_of_its_height_and_not_on_its_home_story(height, story, copied):
    detail = {"type": "CurtainWall", "floorIndex": -2, "details": {"zCoordinate": height}}
    draft = ElementDraft.of(FACADE, detail)
    draft.move((0.25, 0.0, 0.0))
    step = SimpleNamespace(number=0, touched=lambda: [FACADE])
    copies, drafts = ([copy_of(0, 0, detail, draft.after)], {}) if copied else ([], {FACADE: draft})
    plan = SimpleNamespace(steps=[step], creations=copies, drafts=drafts)

    async def stories() -> list[Story]:
        return STORIES

    assert asyncio.run(changing_stories(SimpleNamespace(stories=stories), plan)) == [story]
