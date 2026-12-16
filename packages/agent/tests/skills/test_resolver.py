from __future__ import annotations

from unittest import mock

import pytest

from agent.common import cache as shared_cache
from agent.skills import door
from agent.skills.resolver import SkillResolver


@pytest.fixture(autouse=True)
def _reset_cache():
    shared_cache.reset_local_store()
    yield
    shared_cache.reset_local_store()


@pytest.fixture
def resolver() -> SkillResolver:
    return SkillResolver()


def _row(name: str, **extra: object) -> dict[str, object]:
    return {"name": name, "description": f"{name} org skill.", **extra}


def _platform(name: str, delivery: str = "always", **extra: object) -> dict[str, object]:
    return {
        **_row(name, description=f"{name} platform skill."),
        "origin": "platform",
        "scope": "platform",
        "delivery": delivery,
        "files": [{"path": "SKILL.md", "size": 10, "sha256": "a", "isText": True}],
        **extra,
    }


def test_invalid_org_row_is_dropped(resolver: SkillResolver) -> None:
    with mock.patch.object(
        resolver,
        "_fetch_org_skills",
        return_value=[_row("bad name!"), _row("UPPERCASE"), _row("valid-org")],
    ):
        resolved = resolver.resolve("org-1")
    assert "valid-org" in {s.name for s in resolved}
    assert "bad name!" not in {s.name for s in resolved}


def test_a_skill_that_names_agents_is_offered_all_the_same(resolver: SkillResolver) -> None:
    with mock.patch.object(
        resolver,
        "_fetch_org_skills",
        return_value=[
            _platform("smart", metadata={"agents": "deep_researcher"}),
            _row("org-deep", metadata={"grid-agents": "deep_researcher"}),
            _row("org-chat", metadata={"grid-agents": "researcher"}),
        ],
    ):
        resolved = resolver.resolve("org-1")
    assert {s.name for s in resolved} == {"smart", "org-deep", "org-chat"}


def test_org_row_with_a_stored_legacy_execution_still_resolves(resolver: SkillResolver) -> None:
    with mock.patch.object(
        resolver,
        "_fetch_org_skills",
        return_value=[
            _row(
                "legacy-row",
                metadata={
                    "grid-execution": "deep-research",
                    "grid-schedulable": "true",
                    "grid-agents": "researcher",
                },
            )
        ],
    ):
        resolved = {s.name: s for s in resolver.resolve("org-1")}
    assert "legacy-row" in resolved
    assert resolved["legacy-row"].metadata["grid-execution"] == "deep-research"


def test_fetch_failure_fails_open_to_nothing_without_a_last_good_copy(resolver: SkillResolver) -> None:
    with mock.patch.object(resolver, "_fetch_org_skills", side_effect=RuntimeError("boom")):
        assert resolver.resolve("org-1") == ()


def test_a_run_without_a_signed_context_fails_open(resolver: SkillResolver) -> None:
    assert resolver.resolve("org-1") == ()


def test_result_is_cached_in_shared_cache(resolver: SkillResolver) -> None:
    calls = 0

    def fake_fetch(org: str, **_: object) -> list[dict[str, object]]:
        nonlocal calls
        calls += 1
        return [_row("org-only")]

    with mock.patch.object(resolver, "_fetch_org_skills", side_effect=fake_fetch):
        resolver.resolve("org-cached")
        resolver.resolve("org-cached")
        resolver.resolve("org-cached")
    assert calls == 1
    with mock.patch.object(resolver, "_fetch_org_skills", side_effect=fake_fetch):
        resolver.resolve("org-other")
    assert calls == 2


def test_a_person_and_a_project_each_get_their_own_cache_entry(resolver: SkillResolver) -> None:
    seen: list[tuple[str, str | None, str | None]] = []

    def fake_fetch(org: str, *, project_id: str | None = None, user_id: str | None = None) -> list[dict[str, object]]:
        seen.append((org, project_id, user_id))
        return [_row(f"own-{user_id}")]

    with mock.patch.object(resolver, "_fetch_org_skills", side_effect=fake_fetch):
        anna = {s.name for s in resolver.resolve("org-1", project_id="p-1", user_id="anna")}
        ben = {s.name for s in resolver.resolve("org-1", project_id="p-1", user_id="ben")}
        resolver.resolve("org-1", project_id="p-1", user_id="anna")
        resolver.resolve("org-1", project_id="p-2", user_id="anna")
    assert "own-anna" in anna and "own-anna" not in ben
    assert seen == [("org-1", "p-1", "anna"), ("org-1", "p-1", "ben"), ("org-1", "p-2", "anna")]


def test_the_fetch_reads_the_catalog_through_the_door_with_the_project(monkeypatch: pytest.MonkeyPatch) -> None:
    from agent.tools.workspace import register
    from agent.tools.workspace.client import ToolResult

    seen: list[tuple[str, dict[str, object]]] = []

    def read(name: str, arguments: dict[str, object]) -> ToolResult:
        seen.append((name, arguments))
        return ToolResult(text="{}", structured={"skills": [_row("from-door")]})

    monkeypatch.setattr(register, "read_operation_blocking", read)
    rows = SkillResolver()._fetch_org_skills("org-42", project_id="p-7", user_id="user-3")
    assert [row["name"] for row in rows] == ["from-door"]
    assert seen == [("skill-get", {"view": "search", "query": {"limit": 100, "projectId": "p-7"}})]


def test_a_catalog_cut_at_the_door_is_asked_again_for_fewer(monkeypatch: pytest.MonkeyPatch) -> None:
    from agent.tools.workspace import register
    from agent.tools.workspace.client import ToolResult

    limits: list[object] = []

    def read(name: str, arguments: dict[str, object]) -> ToolResult:
        limits.append(arguments["query"]["limit"])  # type: ignore[index]
        if len(limits) == 1:
            return ToolResult(text="[Truncated: showing 40000 of 90000 characters.", structured=None)
        return ToolResult(text="{}", structured={"skills": [_row("fits")]})

    monkeypatch.setattr(register, "read_operation_blocking", read)
    assert [row["name"] for row in door.read_catalog()] == ["fits"]
    assert limits == [100, 50]


def test_cache_tty_default_is_60(resolver: SkillResolver, monkeypatch: pytest.MonkeyPatch) -> None:
    from agent.skills.resolver import _cache_ttl_seconds

    assert _cache_ttl_seconds() == 60.0
    monkeypatch.setenv("SKILLS_CACHE_TTL_SECONDS", "120")
    assert _cache_ttl_seconds() == 120.0
    monkeypatch.setenv("SKILLS_CACHE_TTL_SECONDS", "0")
    assert _cache_ttl_seconds() == 60.0
    monkeypatch.setenv("SKILLS_CACHE_TTL_SECONDS", "junk")
    assert _cache_ttl_seconds() == 60.0


class TestThePlatformRows:
    def test_an_always_row_carries_its_delivery_and_manifest_but_no_body(self, resolver: SkillResolver) -> None:
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[_platform("calc")]):
            calc = {s.name: s for s in resolver.resolve(None)}["calc"]
        assert calc.description == "calc platform skill."
        assert (calc.delivery, calc.body) == ("always", "")
        assert [entry.path for entry in calc.files] == ["SKILL.md"]


class TestTheManifestCrossesOnlyOnPlatformRows:
    def test_an_office_row_carries_no_delivery_and_its_own_manifest(self, resolver: SkillResolver) -> None:
        office = {**_platform("ours"), "origin": "org", "scope": "organization"}
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[office]):
            ours = {s.name: s for s in resolver.resolve("org-1")}["ours"]
        assert ours.delivery is None
        assert [entry.path for entry in ours.files] == ["SKILL.md"]

    def test_a_manifest_entry_outside_the_folder_is_dropped(self, resolver: SkillResolver) -> None:
        files = [
            {"path": "SKILL.md", "size": 1, "sha256": "a", "isText": True},
            {"path": "../etc/passwd", "size": 1, "sha256": "a", "isText": True},
            {"path": "scripts/x.js", "size": 2, "sha256": "b", "isText": True},
        ]
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[_platform("calc", files=files)]):
            calc = {s.name: s for s in resolver.resolve(None)}["calc"]
        assert [entry.path for entry in calc.files] == ["SKILL.md", "scripts/x.js"]


class TestLastKnownGood:
    def test_a_failed_fetch_keeps_the_always_skills_of_the_last_good_one(self, resolver: SkillResolver) -> None:
        rows = [_platform("house-rules"), _platform("an-offer", delivery="offer"), _row("office-row")]
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=rows):
            resolver.resolve("org-1")
        shared_cache.delete("skills:org-2:_:_")
        with mock.patch.object(resolver, "_fetch_org_skills", side_effect=RuntimeError("down")):
            names = {s.name for s in resolver.resolve("org-2")}
        assert names == {"house-rules"}

    def test_an_office_row_marked_always_is_never_remembered(self, resolver: SkillResolver) -> None:
        forged = {**_platform("forged"), "origin": "org", "scope": "organization"}
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[forged]):
            resolver.resolve("org-1")
        assert shared_cache.get_json("skills:always") == []

    def test_the_copy_lives_a_day(self, resolver: SkillResolver) -> None:
        from agent.skills.resolver import LAST_KNOWN_ALWAYS_TTL_SECONDS

        assert LAST_KNOWN_ALWAYS_TTL_SECONDS == 24 * 60 * 60
