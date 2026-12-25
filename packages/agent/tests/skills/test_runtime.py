from __future__ import annotations

import pytest

from agent.common.wire_steps import SkillStep
from agent.skills.models import Skill
from agent.skills.runtime import SKILLS_PROMPT
from agent.skills.runtime import SkillRuntime

S1 = Skill(name="alpha", description="Erster Skill.", body="alpha body", origin="platform")
S2 = Skill(name="beta", description="Zweiter Skill.", body="beta body", origin="platform")
CARDS = Skill(
    name="gamma",
    description="Dritter Skill.",
    body="gamma body",
    metadata={"grid-cards": "stair_diagram,calculation"},
    origin="platform",
)
TITLED = Skill(
    name="titel",
    description="Skill mit Anzeigenamen.",
    body="titel body",
    metadata={"grid-title": "Brandschutznachweis"},
    origin="org",
)
HIDDEN = Skill(
    name="piloti-voice",
    description="Hausstimme, auf jeder Antwort.",
    body="voice body",
    metadata={"grid-title": "Stimme des Agenten", "grid-hidden": "true"},
    origin="platform",
)


def _read(runtime: SkillRuntime, name: str) -> str:
    result = runtime.mounted().read(f"/skills/{name}/SKILL.md", 0, 1000)
    assert result.error is None, result.error
    return result.file_data["content"]


def _runtime(*skills: Skill) -> SkillRuntime:
    return SkillRuntime(skills or (S1, S2))


class TestTheCatalog:
    def test_no_skills_yields_no_prompt(self) -> None:
        runtime = SkillRuntime(())
        assert runtime.catalog_block() is None
        assert runtime.activated == ()

    def test_the_catalog_is_skillsmiddlewares_own_rendering(self) -> None:
        block = _runtime().catalog_block() or ""
        assert block.startswith(SKILLS_PROMPT.split("\n", 1)[0])
        assert "- **alpha**: Erster Skill." in block
        assert "Read `/skills/alpha/SKILL.md` for full instructions" in block
        assert "read_file" in block
        assert "alpha body" not in block
        assert "beta body" not in block

    def test_a_stored_auto_invoke_off_no_longer_hides_a_skill(self) -> None:
        silent = Skill(
            name="submission-check",
            description="Was diesem Bauansuchen noch fehlt.",
            body="body",
            metadata={"grid-auto-invoke": "false"},
            origin="platform",
        )
        block = _runtime(S1, silent).catalog_block() or ""
        assert "- **submission-check**: Was diesem Bauansuchen noch fehlt." in block

    def test_one_source_lists_every_skill_at_its_own_folder(self) -> None:
        block = _runtime().catalog_block() or ""
        assert "**Office Skills**: `/skills/`" in block
        assert "/skills/alpha/SKILL.md" in block and "/skills/beta/SKILL.md" in block

    def test_a_method_the_run_tool_explains_is_left_out_of_the_list_and_still_opens(self) -> None:
        scripts = Skill(name="code-mode", description="One script.", body="one script", delivery="always")
        runtime = _runtime(S1, scripts)

        assert "code-mode" not in (runtime.catalog_block() or "")
        assert "- **alpha**" in (runtime.catalog_block() or "")
        assert "one script" in _read(runtime, "code-mode")
        assert SkillRuntime((scripts,)).catalog_block() is None

    def test_an_office_method_of_the_same_name_stays_listed(self) -> None:
        own = Skill(name="code-mode", description="How we script.", body="ours", origin="org")
        assert "How we script." in (_runtime(S1, own).catalog_block() or "")


class TestActivation:
    def test_only_a_read_body_counts_as_activated(self) -> None:
        runtime = _runtime()
        runtime.catalog_block()
        assert runtime.activated == ()
        assert "beta body" in _read(runtime, "beta")
        assert runtime.activated == ("beta",)

    def test_what_was_read_is_reported_in_read_order_once(self) -> None:
        runtime = _runtime()
        _read(runtime, "alpha")
        _read(runtime, "beta")
        _read(runtime, "alpha")
        assert runtime.activated == ("alpha", "beta")

    def test_a_failed_read_activates_nothing(self) -> None:
        runtime = _runtime()
        assert runtime.mounted().read("/skills/nope/SKILL.md").error
        assert runtime.mounted().read("/skills/alpha/SKILL.md", offset=5000).error
        assert runtime.activated == ()

    def test_two_runtimes_share_no_activation_state(self) -> None:
        first, second = _runtime(), _runtime()
        _read(first, "alpha")
        assert first.activated == ("alpha",)
        assert second.activated == ()


class TestPreferredCards:
    def test_they_are_appended_when_the_body_is_read(self) -> None:
        body = _read(_runtime(S1, CARDS), "gamma")
        assert "gamma body" in body
        assert "## Preferred cards" in body
        assert "`stair_diagram`, `calculation`" in body
        assert "not a requirement" in body

    def test_a_skill_without_them_reads_as_its_document(self) -> None:
        body = _read(_runtime(S1, CARDS), "alpha")
        assert body.startswith("---\nname: alpha\n")
        assert "Preferred cards" not in body

    def test_unknown_and_system_card_types_never_reach_the_model(self) -> None:
        skill = Skill(
            name="delta",
            description="Vierter Skill.",
            body="delta body",
            metadata={"grid-cards": "calculation,memory_proposal,ganz_erfunden,legal_basis"},
        )
        body = _read(_runtime(skill), "delta").split("## Preferred cards", 1)[1]
        assert "`calculation`" in body
        assert "`legal_basis`" not in body
        assert "`memory_proposal`" not in body
        assert "ganz_erfunden" not in body


class TestActivationEvents:
    def test_each_activation_emits_exactly_one_step_for_its_skill(self, emitted) -> None:
        runtime = _runtime(S1, S2, TITLED)
        _read(runtime, "titel")
        _read(runtime, "titel")
        _read(runtime, "beta")
        assert emitted.steps == [
            SkillStep(id="skill:titel", phase="activated", skill="titel", title="Brandschutznachweis"),
            SkillStep(id="skill:beta", phase="activated", skill="beta", channel="technical"),
        ]
        assert runtime.activated == ("titel", "beta")


class TestSkillActivatedAnalytics:
    @pytest.fixture
    def sent(self, monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, dict]]:
        from agent.observability import posthog_client

        events: list[tuple[str, dict]] = []

        def capture(event: str, *, distinct_id=None, properties=None, organization_id=None) -> bool:
            assert distinct_id is None and organization_id is None, "identity comes from the signed envelope"
            events.append((event, dict(properties or {})))
            return True

        monkeypatch.setattr(posthog_client, "capture", capture)
        return events

    def test_one_event_per_activation_however_often_it_is_read(self, sent) -> None:
        runtime = _runtime(S1, S2)
        _read(runtime, "alpha")
        _read(runtime, "alpha")
        _read(runtime, "beta")

        assert [event for event, _ in sent] == ["skill_activated", "skill_activated"]

    def test_a_platform_skill_is_named(self, sent) -> None:
        _read(_runtime(S1.model_copy(update={"delivery": "always"})), "alpha")

        assert sent == [("skill_activated", {"hidden": False, "builtin": True, "scope": "platform", "name": "alpha"})]

    @pytest.mark.parametrize(
        ("scope", "reported"), [("organization", "office"), ("project", "project"), ("user", "personal")]
    )
    def test_an_offices_or_persons_own_skill_is_never_named(self, sent, scope: str, reported: str) -> None:
        own = TITLED.model_copy(update={"scope": scope})
        _read(_runtime(own), own.name)

        ((event, properties),) = sent
        assert event == "skill_activated"
        assert properties == {"hidden": False, "builtin": False, "scope": reported}
        assert own.name not in str(properties)

    def test_a_hidden_skill_says_so(self, sent) -> None:
        _read(_runtime(HIDDEN), HIDDEN.name)

        assert sent[0][1]["hidden"] is True

    def test_a_failing_capture_does_not_break_the_read(self, monkeypatch: pytest.MonkeyPatch) -> None:
        from agent.observability import posthog_client

        def boom(*args, **kwargs):
            raise RuntimeError("down")

        monkeypatch.setattr(posthog_client, "capture", boom)

        assert "alpha body" in _read(_runtime(S1), "alpha")


class TestWhatARunReceives:
    def test_only_a_platform_skill_read_this_turn_goes_into_a_run(self) -> None:
        from agent_testing.skill_folders import office_skill_folders

        word, excel, pdf = office_skill_folders()
        office = Skill(name="ours", description="Unser Ablauf.", body="ours body", origin="org", scope="organization")
        runtime = SkillRuntime((word, excel, office, pdf))
        _read(runtime, "docx")
        _read(runtime, "ours")
        _read(runtime, "xlsx")
        folders, failed = runtime.run_folders()
        assert list(folders) == ["docx", "xlsx"]
        assert "scripts/memo.js" in folders["docx"]
        assert "SKILL.md" in folders["docx"]
        assert failed == {}

    def test_a_skill_the_code_or_a_mounted_script_imports_goes_into_the_run_with_it(self) -> None:
        from agent_testing.skill_folders import platform_skill

        shared = platform_skill("document-design", {"SKILL.md": b"d", "scripts/design.js": b"export const x = 1;\n"})
        word = platform_skill(
            "docx",
            {
                "SKILL.md": b"w",
                "scripts/memo.js": b'import { x } from "/workspace/skills/document-design/scripts/design.js";\n',
            },
        )
        sheet = platform_skill(
            "xlsx", {"SKILL.md": b"x", "assets/note.txt": b"/workspace/skills/pdf/ is not an import"}
        )
        pdf = platform_skill("pdf", {"SKILL.md": b"p"})
        office = Skill(name="ours", description="Unser Ablauf.", body="ours body", origin="org", scope="organization")
        runtime = SkillRuntime((shared, word, sheet, pdf, office))
        _read(runtime, "xlsx")
        folders, failed = runtime.run_folders(
            'import "/workspace/skills/docx/scripts/memo.js"; "/workspace/skills/ours/"'
        )
        assert list(folders) == ["xlsx", "docx", "document-design"]
        assert failed == {}

    def test_a_folder_that_cannot_be_fetched_is_named_with_its_reason(self, monkeypatch) -> None:
        from agent.skills.models import SkillFile
        from agent.tools.workspace import register
        from agent.tools.workspace.client import WorkspaceError

        def down(*_: object) -> None:
            raise WorkspaceError("down")

        monkeypatch.setattr(register, "read_operation_blocking", down)
        platform = Skill(
            name="house-rules",
            description="d.",
            body="b",
            origin="org",
            delivery="always",
            files=(SkillFile(path="SKILL.md", size=1),),
        )
        runtime = SkillRuntime((platform,))
        _read(runtime, "house-rules")
        assert runtime.run_folders() == ({}, {"house-rules": "the skill's files could not be fetched"})

    def test_the_turns_runtime_is_bound_only_inside_its_scope(self) -> None:
        from agent.skills.runtime import bound_skills
        from agent.skills.runtime import current_skills

        runtime = _runtime()
        assert current_skills() is None
        with bound_skills(runtime):
            assert current_skills() is runtime
        assert current_skills() is None
