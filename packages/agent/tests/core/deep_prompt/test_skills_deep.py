from __future__ import annotations

from agent_testing.deep_prompt import turn_context
from langchain_core.messages import HumanMessage

from agent.common.message_utils import content_to_text
from agent.core.deep.memory import HEAD_TAG
from agent.core.deep.memory import SKILLS_KEY
from agent.core.deep.middleware.prompt import bundled_static_block
from agent.core.deep.middleware.prompt import render_static_block
from agent.skills.models import Skill
from agent.skills.runtime import SkillRuntime

GK = Skill(name="building-class", description="Die GK.", body="# GK\n\nZuerst die Geschosse.", origin="org")
FIRE = Skill(name="fire-safety", description="Brandschutz.", body="# BS", origin="org")


def _with_skills(*skills: Skill, conversation: str = "conv-1"):
    context = turn_context(conversation)
    if skills:
        context.extras[SKILLS_KEY] = SkillRuntime.office(skills)
    return context


def _heads(request) -> list[str]:
    return [content_to_text(m.content) for m in request if HEAD_TAG in (m.additional_kwargs or {})]


async def test_skills_off_offer_no_catalog_and_the_system_prompt_stays_static(stack):
    (request, *_) = await stack.turn(_with_skills(), "hallo")
    sent = "".join(content_to_text(m.content) for m in request[1:])
    assert "## Skills" not in sent and "SKILL.md" not in sent
    assert content_to_text(request[0].content) == render_static_block(bundled_static_block().text)


async def test_the_catalog_rides_the_head_and_only_a_read_activates(stack):
    context = _with_skills(GK, FIRE)
    (request, *_) = await stack.turn(context, "hallo")
    (head,) = _heads(request)
    assert "- **building-class**: Die GK." in head
    assert "/skills/office/building-class/SKILL.md" in head
    assert "Zuerst die Geschosse." not in head
    runtime = context.extras[SKILLS_KEY]
    assert runtime.activated == ()
    assert (
        "Zuerst die Geschosse." in runtime.backend.read("/office/building-class/SKILL.md", 0, 1000).file_data["content"]
    )
    assert runtime.activated == ("building-class",)


async def test_a_changed_skill_set_is_an_appended_update_not_a_new_head(stack):
    await stack.turn(_with_skills(GK), "eins")
    (request, *_) = await stack.turn(_with_skills(GK, FIRE), "zwei")
    heads = _heads(request)
    assert len(heads) == 2
    assert heads[0].startswith("<conversation_context>") and "fire-safety" not in heads[0]
    assert heads[1].startswith("<context_update>") and "fire-safety" in heads[1]
    assert isinstance(request[-1], HumanMessage) and content_to_text(request[-1].content) == "zwei"
