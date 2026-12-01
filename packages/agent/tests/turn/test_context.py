from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import Iterator
from dataclasses import replace

import pytest
from agent_testing.turn_decision import signed_decision

from agent.common.knowledge_context import KnowledgeContext
from agent.common.platform_lessons import LessonsResolution
from agent.common.turn_decision import bind_turn_decision
from agent.common.turn_decision import reset_turn_decision
from agent.knowledge.project_memory import LiveMemory
from agent.knowledge.restricted_use import RestrictedUse
from agent.knowledge.restricted_use import bind_restricted_use
from agent.knowledge.restricted_use import reset_restricted_use
from agent.project_context import RequestContext
from agent.stages import TurnFacts
from agent.stages.flags import TurnFlags
from agent.turn import context as context_mod
from agent.turn.context import load_turn_context
from agent.turn.context import settle_restriction
from agent.turn.context import thread_id_for_turn
from agent.turn.context import turn_identity
from agent.turn.context import unavailable_values
from agent.turn.context import user_info_for
from agent.turn.context_client import ContextBlocks
from agent.turn.context_client import TurnContextError

_NO_PERSONAL_FACTS = {"personal_memory_lines": 0, "temporary_conversation": False}


def _request(**fields) -> RequestContext:
    return RequestContext(**fields)


@contextlib.contextmanager
def decided(restricted=("proj_p1_r0123456789ab",)) -> Iterator[None]:
    token = bind_turn_decision(signed_decision(conversationId="c1", may={"restrictedCollections": list(restricted)}))
    try:
        yield
    finally:
        reset_turn_decision(token)


@contextlib.contextmanager
def bound_use(drawable=(), confined=False) -> Iterator[RestrictedUse]:
    use = RestrictedUse(
        organization_id="org",
        user_id="user_asker",
        conversation_id="c1",
        project_id="p1",
        drawable=set(drawable),
        confined=confined,
    )
    token = bind_restricted_use(use)
    try:
        yield use
    finally:
        reset_restricted_use(token)


@pytest.fixture
def stubs(monkeypatch):
    calls: dict[str, object] = {
        "lessons": "LESSONS",
        "digest": "LIVE",
        "stages": frozenset({"follow_ups"}),
        "tasks_allowed": True,
    }

    def lessons(_conversation_id):
        return LessonsResolution(digest=calls["lessons"], arm="off")

    def digest(*, project_id, organization_id, query, restricted_collections=(), user_id=None):
        calls["digest_args"] = (project_id, organization_id, query)
        calls["digest_restricted"] = list(restricted_collections)
        calls["digest_user"] = user_id
        value = calls["digest"]
        if isinstance(value, Exception):
            raise value
        return LiveMemory(value)

    async def turn_flags(*, organization_id, memory_reflection_enabled, project_id=None):
        calls["stages_args"] = (organization_id, memory_reflection_enabled)
        calls["flags_project"] = project_id
        return TurnFlags(
            enabled_stages=calls["stages"],
            tasks_allowed=calls["tasks_allowed"],
        )

    monkeypatch.setattr(context_mod, "resolve_platform_lessons", lessons)
    monkeypatch.setattr(context_mod, "fetch_live_memory", digest)
    monkeypatch.setattr(context_mod, "resolve_turn_flags", turn_flags)
    monkeypatch.setattr(context_mod, "get_user_message_id_from_context", lambda: "msg-1")
    return calls


class TestLoadTurnContext:
    async def test_composes_the_live_digest_into_the_project_context(self, stubs):
        request = _request(project_id="p1", organization_id="org", project_context="PROFILE", project_memory="FROZEN")

        context = await load_turn_context(request, conversation_id="c1", query_text="Wie hoch?", resolve_stages=True)

        assert (context.project_context, context.recalled_memory) == ("PROFILE", "LIVE")
        assert context.platform_lessons == "LESSONS"
        assert stubs["digest_args"] == ("p1", "org", "Wie hoch?")
        assert stubs["flags_project"] == "p1"
        facts = context.stage_facts
        assert (facts.conversation_id, facts.ws_parent_id, facts.organization_id, facts.project_id) == (
            "c1",
            "msg-1",
            "org",
            "p1",
        )
        assert facts.memory_digest == "LIVE"
        assert facts.enabled_stages == frozenset({"follow_ups"})

    async def test_a_failed_digest_fetch_keeps_the_header_digest_and_still_captures_the_stage_facts(self, stubs):
        stubs["digest"] = RuntimeError("INTERNAL_API_TOKEN is not configured")
        request = _request(project_id="p1", organization_id="org", project_memory="FROZEN", federal_state="vienna")

        context = await load_turn_context(request, conversation_id="c1", query_text="q", resolve_stages=True)

        assert (context.project_context, context.recalled_memory) == (None, "FROZEN")
        assert context.stage_facts.organization_id == "org"
        assert context.stage_facts.memory_digest == "FROZEN"
        assert context.stage_facts.federal_state == "vienna"
        assert context.stage_facts.enabled_stages == frozenset({"follow_ups"})

    async def test_a_bug_in_the_digest_fetch_drops_the_context_instead_of_faking_it(self, stubs, caplog):
        stubs["digest"] = TypeError("a bug, not a transport failure")

        context = await load_turn_context(
            _request(project_id="p1", project_memory="FROZEN"),
            conversation_id="c1",
            query_text="q",
            resolve_stages=False,
        )

        assert context.project_context is None
        assert context.platform_lessons is None
        assert context.stage_facts == TurnFacts()
        assert "Project-context load failed" in caplog.text
        assert "a bug, not a transport failure" in caplog.text

    async def test_no_project_and_no_org_means_no_fetch_and_the_header_value(self, stubs):
        context = await load_turn_context(
            _request(project_memory="FROZEN"), conversation_id="c1", query_text="q", resolve_stages=False
        )
        assert "digest_args" not in stubs
        assert (context.project_context, context.recalled_memory) == (None, "FROZEN")

    async def test_no_stage_has_a_model_but_the_capability_half_is_still_resolved(self, stubs):
        context = await load_turn_context(
            _request(organization_id="org"), conversation_id="c1", query_text="q", resolve_stages=False
        )

        assert stubs["stages_args"] == ("org", False)
        assert context.stage_facts.enabled_stages == frozenset()

    async def test_no_organization_resolves_nothing_and_keeps_the_permissive_defaults(self, stubs):
        context = await load_turn_context(
            _request(project_id="p1"), conversation_id="c1", query_text="q", resolve_stages=True
        )

        assert "stages_args" not in stubs
        assert context.stage_facts.enabled_stages == frozenset()

    async def test_a_withdrawn_task_capability_reaches_the_turn(self, stubs):
        stubs["tasks_allowed"] = False

        context = await load_turn_context(
            _request(organization_id="org"), conversation_id="c1", query_text="q", resolve_stages=True
        )

        assert context.tasks_allowed is False

    async def test_a_failed_context_load_leaves_no_project_context(self, stubs):
        stubs["digest"] = TypeError("a bug, not a transport failure")

        context = await load_turn_context(
            _request(project_id="p1", organization_id="org"),
            conversation_id="c1",
            query_text="q",
            resolve_stages=True,
        )

        assert context.project_context is None

    async def test_the_three_round_trips_overlap(self, monkeypatch):

        def slow_lessons(_cid):
            time.sleep(0.05)
            return LessonsResolution(digest=None, arm="off")

        def slow_digest(**_kw):
            time.sleep(0.05)

        async def slow_flags(**_kw):
            await asyncio.sleep(0.05)
            return TurnFlags(enabled_stages=frozenset())

        monkeypatch.setattr(context_mod, "resolve_platform_lessons", slow_lessons)
        monkeypatch.setattr(context_mod, "fetch_live_memory", slow_digest)
        monkeypatch.setattr(context_mod, "resolve_turn_flags", slow_flags)

        async def load() -> None:
            await load_turn_context(
                _request(project_id="p1", organization_id="org"),
                conversation_id="c1",
                query_text="q",
                resolve_stages=True,
            )

        await load()
        started = time.perf_counter()
        await load()
        assert time.perf_counter() - started < 0.12


class TestTurnIdentity:
    def test_the_conversation_id_is_the_thread(self):
        assert thread_id_for_turn("conv-1") == "conv-1"

    def test_a_missing_conversation_gets_a_fresh_thread(self):
        first, second = thread_id_for_turn(None), thread_id_for_turn("")
        assert first and second and first != second

    def test_user_info_is_none_when_nobody_is_named(self, monkeypatch):
        monkeypatch.setattr(context_mod, "get_current_principal", lambda: None)
        assert user_info_for(None) is None
        assert user_info_for(RequestContext()) is None

    def test_user_info_carries_name_email_and_office(self, monkeypatch):
        class Principal:
            name = "Anna"
            email = "anna@example.com"
            organization_name = "Atelier Nord"

        monkeypatch.setattr(context_mod, "get_current_principal", lambda: Principal())
        assert user_info_for(None) == {"name": "Anna", "email": "anna@example.com", "office": "Atelier Nord"}


class TestBffTurnContext:
    async def test_context_is_read_fresh_each_turn_without_legacy_memory_fetch(self, stubs, monkeypatch):
        blocks = [
            ContextBlocks("PROFILE", "MEMORY", "POLICY", recalled_memory="MEMORY"),
            ContextBlocks("NEW PROFILE", None, "NEW POLICY"),
        ]
        calls = []

        def fetch(request, *, query):
            calls.append((request.envelope_header, request.envelope_signature, query))
            return blocks[len(calls) - 1]

        monkeypatch.setattr(context_mod, "fetch_turn_context", fetch)
        request = _request(
            organization_id="org",
            user_id="user",
            project_id="513",
            context_transport="bff",
            envelope_header="original signed capsule",
            envelope_signature="original signature",
            project_context="STALE PROFILE",
            project_memory="STALE MEMORY",
            org_instructions="STALE POLICY",
        )
        first = await load_turn_context(request, conversation_id="conv_text", query_text="first", resolve_stages=True)
        stubs["tasks_allowed"] = False
        stubs["lessons"] = "NEW LESSONS"
        second = await load_turn_context(request, conversation_id="conv_text", query_text="next", resolve_stages=True)

        assert (first.project_context, first.recalled_memory) == ("PROFILE", "MEMORY")
        assert first.org_instructions == "POLICY"
        assert first.platform_lessons == "LESSONS"
        assert first.tasks_allowed is True
        assert first.stage_facts.memory_digest == "MEMORY"
        assert second.project_context == "NEW PROFILE"
        assert second.org_instructions == "NEW POLICY"
        assert second.platform_lessons == "NEW LESSONS"
        assert second.tasks_allowed is False
        assert second.stage_facts.memory_digest is None
        assert second.stage_facts.organization_id == "org"
        assert second.stage_facts.project_id == "513"
        assert second.stage_facts.conversation_id == "conv_text"
        assert calls == [
            ("original signed capsule", "original signature", "first"),
            ("original signed capsule", "original signature", "next"),
        ]
        assert "digest_args" not in stubs

    async def test_empty_bff_context_is_authoritative_not_stale_header_fallback(self, stubs, monkeypatch):
        monkeypatch.setattr(context_mod, "fetch_turn_context", lambda *_a, **_kw: ContextBlocks(None, None, None))
        context = await load_turn_context(
            _request(
                context_transport="bff",
                project_context="STALE PROFILE",
                project_memory="STALE MEMORY",
                org_instructions="STALE POLICY",
            ),
            conversation_id="conv_text",
            query_text="q",
            resolve_stages=False,
        )
        assert (context.project_context, context.org_instructions, context.stage_facts.memory_digest) == (
            None,
            None,
            None,
        )
        assert context.platform_lessons == "LESSONS"
        assert "digest_args" not in stubs

    async def test_the_reference_catalog_reaches_the_turn(self, stubs, monkeypatch):
        catalog = "- Wohnbau Graz (id p1): 2019, GK 4"
        monkeypatch.setattr(
            context_mod,
            "fetch_turn_context",
            lambda *_a, **_kw: ContextBlocks(None, None, None, reference_projects=catalog),
        )
        context = await load_turn_context(
            _request(context_transport="bff", organization_id="org"),
            conversation_id="conv_text",
            query_text="q",
            resolve_stages=False,
        )
        assert context.reference_projects == catalog

    async def test_advisory_lessons_still_fail_open_in_bff_mode(self, stubs, monkeypatch):
        def fail(_cid):
            raise RuntimeError("lessons unavailable")

        monkeypatch.setattr(context_mod, "resolve_platform_lessons", fail)
        monkeypatch.setattr(
            context_mod, "fetch_turn_context", lambda *_a, **_kw: ContextBlocks("PROFILE", None, "POLICY")
        )
        context = await load_turn_context(
            _request(context_transport="bff", organization_id="org"),
            conversation_id="conv_text",
            query_text="q",
            resolve_stages=True,
        )
        assert context.project_context == "PROFILE"
        assert context.org_instructions == "POLICY"
        assert context.platform_lessons is None
        assert context.stage_facts.enabled_stages == frozenset({"follow_ups"})

    @pytest.mark.parametrize(
        "failure",
        [
            TurnContextError("unauthenticated", status=401),
            TurnContextError("forbidden", status=403),
            TurnContextError("unavailable", status=503),
            TurnContextError("network error"),
            TurnContextError("malformed response"),
            TypeError("unexpected bug"),
        ],
    )
    async def test_required_context_failures_cannot_be_swallowed(self, stubs, monkeypatch, failure):
        def fail(*_a, **_kw):
            raise failure

        monkeypatch.setattr(context_mod, "fetch_turn_context", fail)
        with pytest.raises(type(failure)) as error:
            await load_turn_context(
                _request(context_transport="bff", organization_id="org", project_context="STALE"),
                conversation_id="conv_text",
                query_text="q",
                resolve_stages=True,
            )
        assert error.value is failure
        assert "digest_args" not in stubs

    async def test_bff_fetch_runs_in_existing_setup_gather(self, stubs, monkeypatch):
        started = asyncio.Event()
        release = asyncio.Event()

        async def lessons(_cid):
            started.set()
            await release.wait()
            return LessonsResolution(digest="LESSONS", arm="off")

        def fetch(*_a, **_kw):
            return ContextBlocks("PROFILE", "MEMORY", "POLICY", recalled_memory="MEMORY")

        async def flags(*_a, **_kw):
            await started.wait()
            release.set()
            return TurnFlags(enabled_stages=frozenset())

        monkeypatch.setattr(context_mod, "_platform_lessons", lessons)
        monkeypatch.setattr(context_mod, "fetch_turn_context", fetch)
        monkeypatch.setattr(context_mod, "_turn_flags", flags)
        context = await asyncio.wait_for(
            load_turn_context(
                _request(context_transport="bff"), conversation_id="conv_text", query_text="q", resolve_stages=False
            ),
            timeout=1,
        )
        assert (context.project_context, context.recalled_memory) == ("PROFILE", "MEMORY")


def test_a_part_that_failed_to_load_is_named_so_the_head_sends_nothing_for_it():
    blocks = ContextBlocks(None, None, None, unavailable=frozenset({"folderDescriptions", "personalMemory"}))
    failed = LessonsResolution(digest=None, arm="off", failed=True)
    assert unavailable_values(blocks, failed) == (
        "building_law",
        "folder_descriptions",
        "jurisdiction_note",
        "office_folder_descriptions",
        "personal_memory",
        "platform_lessons",
    )
    read = replace(blocks, unavailable=frozenset(), knowledge_context=KnowledgeContext(gate="core"))
    assert unavailable_values(read, LessonsResolution(digest=None, arm="holdout")) == ()


class TestLessonsReachTheTrace:
    LESSON_A = "3f2504e0-4f89-11d3-9a0c-0305e82c3301"

    async def test_the_arm_and_the_lesson_ids_are_on_the_turns_trace_metadata(self, stubs, monkeypatch):
        from agent.observability.langfuse_trace_attributes import reset_contributions
        from agent.observability.langfuse_trace_attributes import snapshot_contributions

        reset_contributions()
        monkeypatch.setattr(
            context_mod,
            "resolve_platform_lessons",
            lambda _cid: LessonsResolution(digest="LESSONS", arm="treated", lesson_ids=(self.LESSON_A,)),
        )
        context = await load_turn_context(
            _request(project_id="p1", organization_id="org"),
            conversation_id="c1",
            query_text="q",
            resolve_stages=True,
        )
        assert context.platform_lessons == "LESSONS"
        assert snapshot_contributions()["metadata"] == {
            "lessons_arm": "treated",
            "lesson_ids": self.LESSON_A,
            **_NO_PERSONAL_FACTS,
        }
        reset_contributions()

    async def test_a_holdout_turn_records_the_arm_and_injects_nothing(self, stubs, monkeypatch):
        from agent.observability.langfuse_trace_attributes import reset_contributions
        from agent.observability.langfuse_trace_attributes import snapshot_contributions

        reset_contributions()
        monkeypatch.setattr(
            context_mod, "resolve_platform_lessons", lambda _cid: LessonsResolution(digest=None, arm="holdout")
        )
        context = await load_turn_context(
            _request(project_id="p1", organization_id="org"),
            conversation_id="c1",
            query_text="q",
            resolve_stages=True,
        )
        assert context.platform_lessons is None
        assert snapshot_contributions()["metadata"] == {"lessons_arm": "holdout", **_NO_PERSONAL_FACTS}
        reset_contributions()

    async def test_a_failed_lookup_claims_no_arm(self, stubs, monkeypatch):
        from agent.observability.langfuse_trace_attributes import reset_contributions
        from agent.observability.langfuse_trace_attributes import snapshot_contributions

        def fail(_cid):
            raise RuntimeError("lessons unavailable")

        reset_contributions()
        monkeypatch.setattr(context_mod, "resolve_platform_lessons", fail)
        await load_turn_context(
            _request(project_id="p1", organization_id="org"),
            conversation_id="c1",
            query_text="q",
            resolve_stages=True,
        )
        assert snapshot_contributions()["metadata"] == {"lessons_arm": "off", **_NO_PERSONAL_FACTS}
        reset_contributions()


def test_turn_identity_is_the_parsed_request_in_ledger_shape():
    request = _request(organization_id="org", user_id="u", project_id="p")
    assert turn_identity(request, "conv") == {
        "organization_id": "org",
        "user_id": "u",
        "project_id": "p",
        "conversation_id": "conv",
    }


class TestRestrictedMemoryInTheLiveDigest:
    _SCOPE = ["base_corpus", "proj_p1", "proj_p1_r0123456789ab", "s_c1"]

    async def test_a_signed_scope_passes_its_restricted_collections(self, stubs):
        request = _request(
            project_id="p1",
            organization_id="org",
            user_id="user_asker",
            collection_scope=self._SCOPE,
            envelope_header="signed",
        )
        with decided():
            await load_turn_context(request, conversation_id="c1", query_text="q", resolve_stages=False)
        assert stubs["digest_restricted"] == ["proj_p1_r0123456789ab"]
        assert stubs["digest_user"] == "user_asker"

    async def test_only_the_collections_the_turn_may_draw_on_pass(self, stubs):
        request = _request(
            project_id="p1", organization_id="org", collection_scope=self._SCOPE, envelope_header="signed"
        )
        with bound_use(drawable=()):
            await load_turn_context(request, conversation_id="c1", query_text="q", resolve_stages=False)
        assert stubs["digest_restricted"] == []

    async def test_an_unsigned_scope_passes_none(self, stubs):
        request = _request(project_id="p1", organization_id="org", collection_scope=self._SCOPE)
        await load_turn_context(request, conversation_id="c1", query_text="q", resolve_stages=False)
        assert stubs["digest_restricted"] == []

    async def test_an_open_scope_passes_none(self, stubs):
        request = _request(
            project_id="p1", organization_id="org", collection_scope=["proj_p1"], envelope_header="signed"
        )
        await load_turn_context(request, conversation_id="c1", query_text="q", resolve_stages=False)
        assert stubs["digest_restricted"] == []


class TestRestrictedMemoryOnTheCompactHandshake:
    _SCOPE = ["base_corpus", "proj_p1", "proj_p1_r0123456789ab", "s_c1"]

    def _bff_request(self, **overrides):
        fields = dict(
            project_id="p1",
            organization_id="org",
            user_id="user_asker",
            context_transport="bff",
            envelope_header="signed",
            envelope_signature="sig",
            collection_scope=self._SCOPE,
        )
        return _request(**{**fields, **overrides})

    async def test_a_signed_restricted_scope_takes_the_live_digest_and_keeps_the_other_blocks(self, stubs, monkeypatch):
        monkeypatch.setattr(
            context_mod,
            "fetch_turn_context",
            lambda request, *, query: ContextBlocks("PROFILE", "OPEN", "POLICY", recalled_memory="OPEN"),
        )
        with decided():
            context = await load_turn_context(
                self._bff_request(), conversation_id="c1", query_text="q", resolve_stages=False
            )
        assert stubs["digest_restricted"] == ["proj_p1_r0123456789ab"]
        assert stubs["digest_user"] == "user_asker"
        assert (context.project_context, context.recalled_memory) == ("PROFILE", "LIVE")
        assert context.org_instructions == "POLICY"
        assert context.stage_facts.memory_digest == "LIVE"

    async def test_a_failed_live_digest_leaves_the_open_digest(self, stubs, monkeypatch):
        monkeypatch.setattr(
            context_mod,
            "fetch_turn_context",
            lambda request, *, query: ContextBlocks("PROFILE", "OPEN", "POLICY", recalled_memory="OPEN"),
        )
        stubs["digest"] = RuntimeError("down")
        context = await load_turn_context(
            self._bff_request(), conversation_id="c1", query_text="q", resolve_stages=False
        )
        assert (context.project_context, context.recalled_memory) == ("PROFILE", "OPEN")

    async def test_an_open_scope_asks_no_live_digest(self, stubs, monkeypatch):
        monkeypatch.setattr(
            context_mod,
            "fetch_turn_context",
            lambda request, *, query: ContextBlocks("PROFILE", "OPEN", "POLICY", recalled_memory="OPEN"),
        )
        context = await load_turn_context(
            self._bff_request(collection_scope=["proj_p1"]),
            conversation_id="c1",
            query_text="q",
            resolve_stages=False,
        )
        assert "digest_args" not in stubs
        assert (context.project_context, context.recalled_memory) == ("PROFILE", "OPEN")


class TestAConfinedTurnOffersNothingTheWholeProjectReads:
    _SCOPE = ["base_corpus", "proj_p1", "proj_p1_r0123456789ab", "s_c1"]

    def _signed(self, scope=None) -> RequestContext:
        return _request(
            project_id="p1", organization_id="org", collection_scope=scope or self._SCOPE, envelope_header="signed"
        )

    async def _settled(self, request: RequestContext):
        context = await load_turn_context(request, conversation_id="c1", query_text="q", resolve_stages=True)
        return settle_restriction(context, request)

    async def test_a_drawable_restricted_collection_withdraws_deep_research_and_tasks(self, stubs):
        with decided(), bound_use(drawable={"proj_p1_r0123456789ab"}):
            context = await self._settled(self._signed())
        assert context.confined is True
        assert context.restricted_scope == ("proj_p1_r0123456789ab",)

    async def test_a_conversation_that_drew_on_one_stays_confined_with_nothing_drawable(self, stubs):
        with bound_use(drawable=(), confined=True):
            context = await self._settled(self._signed())
        assert context.restricted_scope == ()
        assert context.confined is True

    async def test_nothing_drawable_and_nothing_recorded_is_an_open_turn(self, stubs):
        with bound_use(drawable=(), confined=False):
            context = await self._settled(self._signed())
        assert context.confined is False

    async def test_restricted_memory_served_this_turn_confines_it(self, stubs):
        with bound_use(drawable=()) as use:
            use.note_recorded()  # what `fetch_memory_digest` does on `restrictedFoldersServed`
            context = await self._settled(self._signed())
        assert context.confined is True

    async def test_an_open_scope_keeps_what_the_tenant_allows(self, stubs):
        context = await self._settled(self._signed(["proj_p1"]))
        assert context.confined is False

    async def test_the_fail_open_context_stays_confined(self, stubs):
        stubs["digest"] = TypeError("a bug, not a transport failure")
        with decided(), bound_use(drawable={"proj_p1_r0123456789ab"}):
            context = await self._settled(self._signed())
        assert context.project_context is None
        assert context.confined is True
