from __future__ import annotations

from unittest import mock

import pytest
from agent_testing.bff import fake_bff

from agent.common import cache as shared_cache
from agent.skills.models import Skill
from agent.skills.resolver import SkillResolver


@pytest.fixture(autouse=True)
def _reset_cache():
    shared_cache.reset_local_store()
    yield
    shared_cache.reset_local_store()


@pytest.fixture
def resolver(monkeypatch: pytest.MonkeyPatch) -> SkillResolver:
    fake_bff(monkeypatch, {"skills": []}, token="test-token")
    return SkillResolver(agent="researcher")


def _row(name: str, **extra: object) -> dict[str, object]:
    return {"name": name, "description": f"{name} org skill.", "body": f"body-{name}", **extra}


def _platform(name: str, delivery: str = "always", **extra: object) -> dict[str, object]:
    return {
        **_row(name, description=f"{name} platform skill."),
        "origin": "platform",
        "scope": "platform",
        "id": f"id-{name}",
        "delivery": delivery,
        "revision": f"rev-{name}",
        "files": [{"path": "SKILL.md", "size": 10, "sha256": "a", "is_text": True}],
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


def test_agents_filter_applies_to_platform_and_office_rows(resolver: SkillResolver) -> None:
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
    assert {s.name for s in resolved} == {"org-chat"}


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


def test_missing_token_fails_open(resolver: SkillResolver, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("INTERNAL_API_TOKEN")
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


def test_the_fetch_names_the_project_and_the_person(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://frontend:3000")
    bff = fake_bff(monkeypatch, {"skills": []}, token="test-token")
    SkillResolver(agent="researcher")._fetch_org_skills("org-42", project_id="p-7", user_id="user-3")
    assert bff.calls[-1].query == {
        "organization_id": "org-42",
        "project_id": "p-7",
        "user_id": "user-3",
        "agent": "researcher",
    }


def test_cache_tty_default_is_60(resolver: SkillResolver, monkeypatch: pytest.MonkeyPatch) -> None:
    from agent.skills.resolver import _cache_ttl_seconds

    assert _cache_ttl_seconds() == 60.0
    monkeypatch.setenv("SKILLS_CACHE_TTL_SECONDS", "120")
    assert _cache_ttl_seconds() == 120.0
    monkeypatch.setenv("SKILLS_CACHE_TTL_SECONDS", "0")
    assert _cache_ttl_seconds() == 60.0
    monkeypatch.setenv("SKILLS_CACHE_TTL_SECONDS", "junk")
    assert _cache_ttl_seconds() == 60.0


def _capture_fetch_query(agent: str | None, monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://frontend:3000")
    bff = fake_bff(monkeypatch, {"skills": []}, token="test-token")
    SkillResolver(agent=agent)._fetch_org_skills("org-42")
    call = bff.calls[-1]
    return {**call.query, "__url": f"http://frontend:3000{call.path}", "__token": call.headers["x-internal-token"]}


def test_fetch_sends_the_snake_case_organization_id(monkeypatch: pytest.MonkeyPatch) -> None:
    query = _capture_fetch_query("researcher", monkeypatch)
    assert query["organization_id"] == "org-42"
    assert "organizationId" not in query
    assert query["agent"] == "researcher"
    assert query["__url"] == "http://frontend:3000/api/internal/skills/resolve"
    assert query["__token"] == "test-token"


def test_fetch_omits_agent_entirely_when_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    query = _capture_fetch_query(None, monkeypatch)
    assert "agent" not in query
    assert query["organization_id"] == "org-42"


def test_unknown_agents_names_do_not_delete_the_skill(resolver: SkillResolver) -> None:
    from agent.skills.resolver import _agent_allows

    typo = Skill(name="typo", description="d", body="b", metadata={"grid-agents": "shallow_reseacher"})
    assert _agent_allows(typo, "researcher") is True
    real = Skill(name="real", description="d", body="b", metadata={"grid-agents": "deep_researcher"})
    assert _agent_allows(real, "researcher") is False


def test_the_retired_agent_name_still_scopes_a_skill_to_the_chat_agent() -> None:
    from agent.skills.resolver import _agent_allows

    retired = Skill(name="voice", description="d", body="b", metadata={"grid-agents": "shallow_researcher"})
    assert _agent_allows(retired, "researcher") is True
    assert _agent_allows(retired, "deep_researcher") is False

    both = Skill(
        name="cards", description="d", body="b", metadata={"grid-agents": "shallow_researcher,deep_researcher"}
    )
    assert _agent_allows(both, "researcher") is True
    assert _agent_allows(both, "deep_researcher") is True


def test_a_caller_still_asking_under_the_retired_name_gets_the_same_answer() -> None:
    from agent.skills.resolver import _agent_allows

    migrated = Skill(name="voice", description="d", body="b", metadata={"grid-agents": "researcher"})
    assert _agent_allows(migrated, "shallow_researcher") is True

    deep_only = Skill(name="report", description="d", body="b", metadata={"grid-agents": "deep_researcher"})
    assert _agent_allows(deep_only, "shallow_researcher") is False


def test_a_skill_with_only_the_new_keys_is_gated_like_one_with_the_old() -> None:
    from agent.skills.legacy_names import LEGACY_METADATA_KEYS
    from agent.skills.resolver import _agent_allows

    new = Skill(
        name="n",
        description="d.",
        body="b",
        origin="platform",
        metadata={"agents": "deep_researcher"},
    )
    old = Skill(
        name="o",
        description="d.",
        body="b",
        origin="platform",
        metadata={LEGACY_METADATA_KEYS[key]: value for key, value in new.metadata.items()},
    )
    for skill in (new, old):
        assert _agent_allows(skill, "deep_researcher") is True
        assert _agent_allows(skill, "researcher") is False


class TestWithoutAnOrganization:
    def test_the_route_is_asked_without_an_organization(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://frontend:3000")
        bff = fake_bff(monkeypatch, {"skills": [_platform("house-rules")]}, token="test-token")
        names = {s.name for s in SkillResolver(agent="researcher").resolve(None)}
        assert names == {"house-rules"}
        assert bff.calls[-1].query == {"agent": "researcher"}

    def test_an_always_row_carries_its_id_delivery_revision_and_manifest(self, resolver: SkillResolver) -> None:
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[_platform("calc")]):
            calc = {s.name: s for s in resolver.resolve(None)}["calc"]
        assert calc.description == "calc platform skill."
        assert (calc.id, calc.delivery, calc.revision) == ("id-calc", "always", "rev-calc")
        assert [entry.path for entry in calc.files] == ["SKILL.md"]


class TestTheManifestCrossesOnlyOnPlatformRows:
    def test_an_office_row_carries_no_delivery_and_no_files(self, resolver: SkillResolver) -> None:
        office = {**_platform("ours"), "origin": "org", "scope": "organization"}
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[office]):
            ours = {s.name: s for s in resolver.resolve("org-1")}["ours"]
        assert (ours.delivery, ours.files, ours.id) == (None, (), "id-ours")

    def test_a_manifest_entry_outside_the_folder_is_dropped(self, resolver: SkillResolver) -> None:
        files = [
            {"path": "SKILL.md", "size": 1, "sha256": "a", "is_text": True},
            {"path": "../etc/passwd", "size": 1, "sha256": "a", "is_text": True},
            {"path": "scripts/x.js", "size": 2, "sha256": "b", "is_text": True},
        ]
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[_platform("calc", files=files)]):
            calc = {s.name: s for s in resolver.resolve(None)}["calc"]
        assert [entry.path for entry in calc.files] == ["SKILL.md", "scripts/x.js"]


class TestLastKnownGood:
    def test_a_failed_fetch_keeps_the_always_skills_of_the_last_good_one(self, resolver: SkillResolver) -> None:
        rows = [_platform("house-rules"), _platform("an-offer", delivery="offer"), _row("office-row")]
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=rows):
            resolver.resolve("org-1")
        shared_cache.delete("skills:org-2:_:_:researcher")
        with mock.patch.object(resolver, "_fetch_org_skills", side_effect=RuntimeError("down")):
            names = {s.name for s in resolver.resolve("org-2")}
        assert names == {"house-rules"}

    def test_an_office_row_marked_always_is_never_remembered(self, resolver: SkillResolver) -> None:
        forged = {**_platform("forged"), "origin": "org", "scope": "organization"}
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[forged]):
            resolver.resolve("org-1")
        assert shared_cache.get_json("skills:always:researcher") == []

    def test_the_copy_lives_a_day_per_agent(self, resolver: SkillResolver) -> None:
        from agent.skills.resolver import LAST_KNOWN_ALWAYS_TTL_SECONDS

        assert LAST_KNOWN_ALWAYS_TTL_SECONDS == 24 * 60 * 60
        with mock.patch.object(resolver, "_fetch_org_skills", return_value=[_platform("house-rules")]):
            resolver.resolve("org-1")
        other = SkillResolver(agent="deep_researcher")
        with mock.patch.object(other, "_fetch_org_skills", side_effect=RuntimeError("down")):
            assert other.resolve("org-1") == ()
