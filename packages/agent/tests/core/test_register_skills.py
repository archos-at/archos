import threading
from unittest.mock import MagicMock
from unittest.mock import patch

import agent.core.register as register_module
from agent.core.register import ResearchAgentConfig
from agent.core.register import _resolve_skill_runtime


def _skill(name: str):
    skill = MagicMock()
    skill.name = name
    return skill


def _config(**fields) -> ResearchAgentConfig:
    return ResearchAgentConfig(llm="research_llm", tools=["web_search"], **fields)


async def test_skills_disabled_skips_resolution():
    with patch.object(register_module, "SkillResolver") as resolver:
        assert await _resolve_skill_runtime(_config(skills_enabled=False)) is None
    resolver.assert_not_called()


async def test_the_allowlist_narrows_the_resolved_set_and_a_dropped_name_is_not_offered():
    resolved = (_skill("forecast-analysis"), _skill("data-table-analysis"))
    with (
        patch.object(
            register_module.RequestContext,
            "from_context",
            return_value=register_module.RequestContext(organization_id="org-1", project_id="p-1", user_id="u-1"),
        ),
        patch.object(register_module, "SkillResolver") as resolver,
        patch.object(register_module, "SkillRuntime") as runtime,
    ):
        resolver.return_value.resolve.return_value = resolved
        await _resolve_skill_runtime(_config(skill_allowlist=["forecast-analysis"]))

    resolver.return_value.resolve.assert_called_once_with("org-1", project_id="p-1", user_id="u-1")
    runtime.assert_called_once_with((resolved[0],), project_id="p-1")


async def test_a_turn_without_skills_has_no_runtime():
    with patch.object(register_module, "SkillResolver") as resolver:
        resolver.return_value.resolve.return_value = ()
        assert await _resolve_skill_runtime(_config()) is None


async def test_the_skill_resolve_runs_off_the_event_loop():
    threads: list[str] = []

    def resolve(_org, **_):
        threads.append(threading.current_thread().name)
        return (_skill("forecast-analysis"),)

    with (
        patch.object(register_module, "SkillResolver") as resolver,
        patch.object(register_module, "SkillRuntime"),
    ):
        resolver.return_value.resolve.side_effect = resolve
        await _resolve_skill_runtime(_config())

    assert threads and threads[0] != threading.current_thread().name
