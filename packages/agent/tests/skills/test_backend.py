from __future__ import annotations

from unittest import mock

import pytest
from agent_testing.bff import fake_bff
from deepagents.middleware.skills import SkillsMiddleware

from agent.common import cache as shared_cache
from agent.skills.backend import SkillsBackend
from agent.skills.backend import skill_document
from agent.skills.builtin import discover_builtin_skills
from agent.skills.legacy_brand_names import LEGACY_PLATFORM_SKILL_NAMES
from agent.skills.models import Skill
from agent.skills.models import parse_skill_md
from agent.skills.resolver import SkillResolver
from agent.skills.resolver import _is_curated
from agent.skills.runtime import SkillRuntime

RICH = Skill(
    name="fire-safety",
    description='Brandabschnitt, Fluchtweg: "GK" first.',
    body="# Brandschutz\n\nLoad `building-class` first.",
    metadata={"grid-title": "Brandschutz", "grid-cards": "calculation", "grid-hidden": "true"},
    license="CC-BY-4.0",
    compatibility="Austria",
    allowed_tools="knowledge_search read_passage",
    origin="org",
)


class TestTheDocument:
    def test_our_parser_reads_back_what_we_serve(self) -> None:
        parsed = parse_skill_md(skill_document(RICH), expected_dir_name="fire-safety", origin="org")
        assert parsed.model_dump() == RICH.model_dump()

    def test_the_middleware_lists_what_the_skill_says(self) -> None:
        runtime = SkillRuntime((RICH,))
        middleware = SkillsMiddleware(backend=runtime.mounted(), sources=["/skills/"])
        (meta,) = middleware.before_agent({}, None, None)["skills_metadata"]  # type: ignore[index]
        assert meta["name"] == "fire-safety"
        assert meta["description"] == RICH.description
        assert meta["path"] == "/skills/fire-safety/SKILL.md"
        assert meta["metadata"] == RICH.metadata
        assert meta["allowed_tools"] == ["knowledge_search", "read_passage"]
        assert meta["license"] == "CC-BY-4.0"

    def test_every_builtin_round_trips_through_the_middleware(self) -> None:
        builtins = discover_builtin_skills()
        runtime = SkillRuntime(builtins)
        middleware = SkillsMiddleware(backend=runtime.mounted(), sources=["/skills/"])
        loaded = middleware.before_agent({}, None, None)["skills_metadata"]  # type: ignore[index]
        assert sorted(m["name"] for m in loaded) == sorted(s.name for s in builtins)
        assert {m["name"]: m["description"] for m in loaded} == {s.name: s.description for s in builtins}


class TestReadOnly:
    def _backend(self) -> SkillsBackend:
        return SkillsBackend((RICH,))

    def test_write_edit_delete_and_upload_are_refused(self) -> None:
        backend = self._backend()
        path = "/fire-safety/SKILL.md"
        assert backend.write("/new/SKILL.md", "x").error
        assert backend.edit(path, "Brandschutz", "nichts").error
        assert backend.delete(path).error
        assert backend.upload_files([(path, b"x")])[0].error == "permission_denied"
        assert "Load `building-class` first." in backend.read(path).file_data["content"]  # type: ignore[index]
        assert backend.read("/new/SKILL.md").error

    async def test_the_async_twins_are_refused_too(self) -> None:
        backend = self._backend()
        assert (await backend.awrite("/new/SKILL.md", "x")).error
        assert (await backend.adelete("/fire-safety/SKILL.md")).error

    def test_grep_and_glob_see_the_documents(self) -> None:
        backend = self._backend()
        assert [m["path"] for m in backend.grep("building-class").matches or []] == ["/fire-safety/SKILL.md"]
        assert [m["path"] for m in backend.glob("**/SKILL.md").matches or []] == ["/fire-safety/SKILL.md"]


class TestAMissSaysWhatExists:
    def _skill(self, name: str) -> Skill:
        return Skill(name=name, description=f"{name}.", body=f"body {name}")

    def test_with_few_skills_every_offered_path_is_listed(self) -> None:
        runtime = SkillRuntime((self._skill("building-class"), self._skill("fire-safety")))
        error = runtime.mounted().read("/skills/brandschtz/SKILL.md").error or ""
        assert error.startswith("/skills/brandschtz/SKILL.md does not exist.")
        assert "/skills/building-class/SKILL.md" in error
        assert "/skills/fire-safety/SKILL.md" in error
        assert "Call read_file with one of these paths" in error
        assert runtime.activated == ()

    def test_with_many_skills_the_closest_are_named(self) -> None:
        names = [f"method-{i}" for i in range(20)] + ["fire-safety"]
        runtime = SkillRuntime(tuple(self._skill(n) for n in names))
        error = runtime.mounted().read("/skills/fire-safty/SKILL.md").error or ""
        assert "The closest skills: /skills/fire-safety/SKILL.md" in error
        assert "method-3" not in error

    def test_with_nothing_close_it_says_how_to_find_one(self) -> None:
        runtime = SkillRuntime(tuple(self._skill(f"method-{i}") for i in range(20)))
        error = runtime.mounted().read("/skills/zzz/SKILL.md").error or ""
        assert "no skill is named like it" in error
        assert "as the Skills section lists it" in error

    async def test_the_model_reads_it_through_read_file(self) -> None:
        from types import SimpleNamespace

        from agent.tools.documents.tools import draft_tools

        runtime = SkillRuntime((self._skill("building-class"),))
        (read,) = draft_tools(None, skills=runtime.backend)
        message = await read.coroutine(
            "/skills/buildng-class/SKILL.md", SimpleNamespace(tool_call_id="c1"), offset=0, limit=1000
        )
        text = message if isinstance(message, str) else message.content
        assert "/skills/building-class/SKILL.md" in text


_OLD_VOICE, _VOICE = next(iter(LEGACY_PLATFORM_SKILL_NAMES.items()))


class TestAHouseSkillAnswersToEitherName:
    @pytest.mark.parametrize(
        ("stored", "asked"),
        [(_OLD_VOICE, _VOICE), (_VOICE, _OLD_VOICE)],
    )
    def test_a_read_by_the_other_name_reaches_the_stored_skill(self, stored: str, asked: str) -> None:
        backend = SkillsBackend((Skill(name=stored, description="Haus.", body="Kein Vorbehalt."),))
        result = backend.read(f"/{asked}/SKILL.md")
        assert result.error is None
        assert "Kein Vorbehalt." in result.file_data["content"]  # type: ignore[index]

    def test_a_retired_builtin_name_reads_the_builtin(self) -> None:
        backend = SkillsBackend((Skill(name="building-class", description="d.", body="Klasse."),))
        result = backend.read("/gebaeudeklasse/SKILL.md")
        assert result.error is None
        assert "Klasse." in result.file_data["content"]  # type: ignore[index]

    def test_the_catalog_lists_the_stored_name_only(self) -> None:
        backend = SkillsBackend((Skill(name=_OLD_VOICE, description="Haus.", body="Kein Vorbehalt."),))
        assert [m["path"] for m in backend.glob("**/SKILL.md").matches or []] == [f"/{_OLD_VOICE}/SKILL.md"]


@pytest.fixture(autouse=True)
def _reset_cache():
    shared_cache.reset_local_store()
    yield
    shared_cache.reset_local_store()


def _row(name: str, **extra: object) -> dict[str, object]:
    return {"name": name, "description": f"{name} office skill.", "body": f"body-{name}", **extra}


class TestTenancy:
    @pytest.fixture
    def resolver(self, monkeypatch: pytest.MonkeyPatch) -> SkillResolver:
        monkeypatch.setenv("INTERNAL_API_TOKEN", "test-token")
        return SkillResolver(agent="researcher")

    def _runtime_for(self, resolver: SkillResolver, org: str, rows: dict[str, list[dict[str, object]]]) -> SkillRuntime:
        with mock.patch.object(resolver, "_fetch_org_skills", side_effect=lambda o, **_: rows[o]):
            return SkillRuntime(resolver.resolve(org))

    def test_an_office_skill_is_visible_only_to_its_organization(self, resolver: SkillResolver) -> None:
        rows = {"org-a": [_row("a-only")], "org-b": [_row("b-only")]}
        a = self._runtime_for(resolver, "org-a", rows)
        b = self._runtime_for(resolver, "org-b", rows)

        assert "a-only" in (a.catalog_block() or "")
        assert "b-only" not in (a.catalog_block() or "")
        assert "b-only" in (b.catalog_block() or "")
        assert a.mounted().read("/skills/b-only/SKILL.md").error
        assert b.mounted().read("/skills/a-only/SKILL.md").error

    def test_the_cache_is_keyed_by_organization(self, resolver: SkillResolver) -> None:
        rows = {"org-a": [_row("a-only")], "org-b": [_row("b-only")]}
        self._runtime_for(resolver, "org-a", rows)
        b = self._runtime_for(resolver, "org-b", rows)
        assert {s.name for s in b.skills} >= {"b-only"}
        assert "a-only" not in {s.name for s in b.skills}

    def test_a_shadowing_row_replaces_the_builtin_for_its_org_only(self, resolver: SkillResolver) -> None:
        machinery = next(s for s in resolver.always_on if s.name == "requirement-check")
        rows = {"org-a": [_row(machinery.name, description="Unsere Fassung.")], "org-b": []}
        a = self._runtime_for(resolver, "org-a", rows)
        b = self._runtime_for(resolver, "org-b", rows)
        assert "Unsere Fassung." in (a.catalog_block() or "")
        assert "Unsere Fassung." not in (b.catalog_block() or "")
        assert machinery.description in (b.catalog_block() or "")


class TestCuration:
    def test_a_curated_offer_is_absent_until_the_organization_takes_it_up(self, monkeypatch) -> None:
        monkeypatch.setenv("INTERNAL_API_TOKEN", "test-token")
        resolver = SkillResolver(agent="researcher")
        offer = next(s for s in resolver.builtin if _is_curated(s))
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[]):
            without = SkillRuntime(resolver.resolve("org-a"))
        assert offer.name not in {s.name for s in without.skills}
        assert without.mounted().read(f"/skills/{offer.name}/SKILL.md").error

        shared_cache.reset_local_store()
        taken = {"name": offer.name, "description": offer.description, "body": offer.body, "metadata": offer.metadata}
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[taken]):
            with_offer = SkillRuntime(resolver.resolve("org-a"))
        assert offer.name in {s.name for s in with_offer.skills}

    def test_a_hidden_skill_is_listed_and_readable(self) -> None:
        runtime = SkillRuntime((RICH,))
        assert "fire-safety" in (runtime.catalog_block() or "")
        assert runtime.mounted().read("/skills/fire-safety/SKILL.md").error is None
        assert runtime.hidden_activated == ("fire-safety",)


def _platform_skill(name: str = "house-rules") -> Skill:
    from agent.skills.models import SkillFile

    return Skill(
        name=name,
        description="Die Hausregeln.",
        body="# Hausregeln\n\nSiehe scripts/area.js.",
        id=f"id-{name}",
        revision="rev-1",
        delivery="always",
        files=(
            SkillFile(path="SKILL.md", size=40, sha256="a"),
            SkillFile(path="scripts/area.js", size=27, sha256="b"),
            SkillFile(path="assets/logo.png", size=2048, sha256="c", is_text=False),
        ),
        origin="org",
    )


def _files_answer(name: str = "house-rules", revision: str = "rev-1") -> dict[str, object]:
    import base64

    def encoded(text: bytes) -> str:
        return base64.b64encode(text).decode("ascii")

    return {
        "skill_id": f"id-{name}",
        "revision": revision,
        "files": [
            {"path": "SKILL.md", "base64": encoded(b"---\nname: x\n---\n")},
            {"path": "scripts/area.js", "base64": encoded(b"export default () => 42;\n")},
            {"path": "assets/logo.png", "base64": encoded(b"\x89PNG\x00\x01")},
        ],
    }


class TestEverySkillIsAFolder:
    def test_a_skill_is_at_its_own_name_and_the_old_office_path_still_reads(self) -> None:
        runtime = SkillRuntime((RICH,))
        assert runtime.mounted().read("/skills/fire-safety/SKILL.md").error is None
        assert runtime.mounted().read("/skills/office/fire-safety/SKILL.md").error is None
        assert runtime.activated == ("fire-safety",)

    def test_ls_of_a_folder_lists_its_manifest(self) -> None:
        runtime = SkillRuntime((_platform_skill(),))
        listed = runtime.mounted().ls("/skills/house-rules/").entries or []
        assert [(e["path"], e["is_dir"]) for e in listed] == [
            ("/skills/house-rules/SKILL.md", False),
            ("/skills/house-rules/assets/", True),
            ("/skills/house-rules/scripts/", True),
        ]
        found = runtime.mounted().glob("**/*.js", path="/skills/").matches or []
        assert [(m["path"], m["size"]) for m in found] == [("/skills/house-rules/scripts/area.js", 27)]
        assert runtime.activated == ()

    def test_a_file_is_fetched_on_first_read_cached_and_activates_the_skill(self, monkeypatch) -> None:
        bff = fake_bff(monkeypatch, _files_answer(), token="test-token")
        runtime = SkillRuntime((_platform_skill(),))
        read = runtime.mounted().read("/skills/house-rules/scripts/area.js")
        assert "export default () => 42;" in read.file_data["content"]  # type: ignore[index]
        assert runtime.activated == ("house-rules",)
        assert bff.calls[-1].path == "/api/internal/skills/files"
        assert bff.calls[-1].query == {"skill_id": "id-house-rules", "revision": "rev-1"}
        assert shared_cache.get_json("skillfiles:id-house-rules:rev-1")
        SkillRuntime((_platform_skill(),)).mounted().read("/skills/house-rules/scripts/area.js")
        assert bff.n == 1

    def test_a_binary_file_reads_as_a_notice_naming_its_run_path(self, monkeypatch) -> None:
        bff = fake_bff(monkeypatch, _files_answer(), token="test-token")
        runtime = SkillRuntime((_platform_skill(),))
        content = runtime.mounted().read("/skills/house-rules/assets/logo.png").file_data["content"]  # type: ignore[index]
        assert content == (
            "/skills/house-rules/assets/logo.png is a binary file (2.0 KB); use it in execute at "
            "/workspace/skills/house-rules/assets/logo.png."
        )
        assert bff.n == 0
        assert runtime.activated == ("house-rules",)

    @pytest.mark.parametrize(
        ("status", "says"),
        [(409, "changed after this turn began"), (404, "no longer exists"), (500, "could not be fetched")],
    )
    def test_a_failed_fetch_answers_an_error_and_activates_nothing(self, monkeypatch, status, says) -> None:
        import urllib.error

        error = urllib.error.HTTPError("http://bff", status, "no", {}, None)  # type: ignore[arg-type]
        fake_bff(monkeypatch, error=error, token="test-token")
        runtime = SkillRuntime((_platform_skill(),))
        read = runtime.mounted().read("/skills/house-rules/scripts/area.js")
        assert read.error and says in read.error
        assert runtime.activated == ()

    def test_a_file_the_folder_does_not_hold_names_what_it_holds(self) -> None:
        runtime = SkillRuntime((_platform_skill(),))
        error = runtime.mounted().read("/skills/house-rules/scripts/nope.js").error or ""
        assert "holds: SKILL.md, assets/logo.png, scripts/area.js." in error

    def test_a_builtins_files_beside_its_skill_md_are_served_from_disk(self) -> None:
        word = next(s for s in discover_builtin_skills() if s.name == "office-word")
        runtime = SkillRuntime((word,))
        listed = [e["path"] for e in runtime.mounted().ls("/skills/office-word/examples/").entries or []]
        assert "/skills/office-word/examples/1-memo.mjs" in listed
        read = runtime.mounted().read("/skills/office-word/examples/1-memo.mjs", limit=1000)
        assert "export default" in read.file_data["content"]  # type: ignore[index]
        assert runtime.activated == ("office-word",)

    def test_the_middleware_lists_every_skill_from_one_source(self) -> None:
        runtime = SkillRuntime((RICH, _platform_skill()))
        middleware = SkillsMiddleware(backend=runtime.mounted(), sources=["/skills/"])
        loaded = middleware.before_agent({}, None, None)["skills_metadata"]  # type: ignore[index]
        assert sorted(m["path"] for m in loaded) == ["/skills/fire-safety/SKILL.md", "/skills/house-rules/SKILL.md"]
