from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

import agent.project_context as pc
from agent.cards.model_cards import REFUSED_CONFINED
from agent.cards.model_cards import validate_model_card
from agent.common.platform_lessons import LessonsResolution
from agent.knowledge import scoping
from agent.knowledge.restricted_use import CrossProjectTurn
from agent.knowledge.restricted_use import bind_cross_project_turn
from agent.knowledge.restricted_use import reset_cross_project_turn
from agent.memory import notes as memory_notes
from agent.memory import presenting as memory_presenting
from agent.stages import TurnFacts
from agent.stages.flags import TurnFlags
from agent.stages.memory_reflection import _handler as reflection_handler
from agent.stages.spec import StageContext
from agent.tools.workspace import register as workspace
from agent.tools.workspace.client import ToolResult
from agent.turn import context as turn_context
from agent.turn.context import TurnContext
from agent.turn.context import settle_restriction
from agent.turn.context_client import ContextBlocks
from agent.turn.context_client import _parse_blocks

PATCH = {
    "type": "project_profile_patch",
    "title": "Projektkontext aktualisieren",
    "rationale": "Laut Brief des anderen Projekts.",
    "patch": [{"op": "add", "path": "/facts/building_class@bldg1", "value": 4}],
}


@pytest.fixture
def turn():
    bound = CrossProjectTurn()
    token = bind_cross_project_turn(bound)
    yield bound
    reset_cross_project_turn(token)


def _context() -> TurnContext:
    return TurnContext(project_context=None, platform_lessons=None, org_instructions=None, stage_facts=TurnFacts())


class TestTheTurnLearnsIt:
    def test_the_turn_context_answer_says_so_and_an_older_bff_reads_as_not(self) -> None:
        base = {"projectContext": None, "projectMemory": None, "orgInstructions": None}

        assert _parse_blocks({"data": {**base, "drewOnOtherProjects": True}}).drew_on_other_projects is True
        assert _parse_blocks({"data": base}).drew_on_other_projects is False

    async def test_loading_the_context_marks_the_turn(self, monkeypatch, turn) -> None:
        async def blocks(*_args, **_kwargs) -> ContextBlocks:
            return ContextBlocks(None, None, None, drew_on_other_projects=True)

        async def no_lessons(*_args, **_kwargs) -> LessonsResolution:
            return LessonsResolution(digest=None, arm="off")

        monkeypatch.setattr(turn_context, "_context_blocks", blocks)
        monkeypatch.setattr(turn_context, "_platform_lessons", no_lessons)
        monkeypatch.setattr(
            turn_context,
            "_turn_flags",
            lambda *_a, **_k: _awaitable(TurnFlags(enabled_stages=frozenset())),
        )
        request = SimpleNamespace(
            organization_id="org",
            project_id="p1",
            user_id="u1",
            federal_state=None,
            envelope_header=None,
            envelope_signature=None,
        )

        await turn_context._load_turn_context(request, conversation_id="c1", query_text="q", resolve_stages=False)

        assert turn.drew_on_others

    def test_a_marked_turn_is_confined_and_offers_no_run_and_no_task(self, turn) -> None:
        request = SimpleNamespace(envelope_header=None, collection_scope=None)
        assert settle_restriction(_context(), request).confined is False

        turn.drew_on_others = True
        settled = settle_restriction(_context(), request)

        assert settled.confined
        assert not settled.tasks_allowed


_CROSS_PROJECT = ToolResult(text="refused", is_error=True, problem={"status": 409, "code": "CROSS_PROJECT_MEMORY"})


def _note_turn(monkeypatch) -> None:
    monkeypatch.setattr(pc, "get_project_id_from_context", lambda: "p1")
    monkeypatch.setattr(pc, "get_organization_id_from_context", lambda: "o1")
    monkeypatch.setattr(pc, "get_conversation_id_from_context", lambda: "c1")
    monkeypatch.setattr(pc, "get_request_envelope_from_context", lambda: ("header", "signature"))


async def _awaitable(value):
    return value


class TestTheDoorsStayShut:
    def test_a_profile_patch_card_is_refused(self, monkeypatch, turn) -> None:
        monkeypatch.setattr(scoping, "get_collection_scope_from_context", lambda: ["proj_p1"])
        assert validate_model_card(dict(PATCH))[1] is None

        turn.drew_on_others = True
        card, refusal = validate_model_card(dict(PATCH))

        assert card is None
        assert refusal is not None and refusal.kind == REFUSED_CONFINED

    async def test_a_memory_note_saves_nothing_and_says_why(self, monkeypatch, turn) -> None:
        _note_turn(monkeypatch)
        door = MagicMock(side_effect=AssertionError("nothing may reach the door"))
        monkeypatch.setattr(workspace, "call_tool_result", door)
        turn.drew_on_others = True

        for scope in ("project", "organization"):
            result = await workspace.run_call(
                "memory-change",
                {"act": "create", "body": {"scope": scope, "kind": "derived_fact", "content": "Traufe hinterlüftet."}},
            )
            assert "other projects" in result

    async def test_a_refused_write_never_becomes_a_card_that_would_save_it_anyway(self, monkeypatch, turn) -> None:
        _note_turn(monkeypatch)
        monkeypatch.setattr(workspace, "call_tool_result", MagicMock(return_value=_CROSS_PROJECT))
        cards = MagicMock(return_value=True)
        monkeypatch.setattr(memory_presenting, "_emit_memory_proposal_card", cards)

        result = await workspace.run_call(
            "memory-change",
            {
                "act": "create",
                "body": {"scope": "organization", "kind": "derived_fact", "content": "Traufe hinterlüftet."},
            },
        )

        assert "other projects" in result
        cards.assert_not_called()

    def test_the_memory_client_names_the_bffs_refusal(self, monkeypatch) -> None:
        monkeypatch.setattr(memory_notes, "ask_as_program", MagicMock(return_value=_CROSS_PROJECT))

        with pytest.raises(memory_notes.NoteRefused) as refused:
            memory_notes.insert_memory_item(
                envelope=("header", "signature"), project_id="p1", kind="derived_fact", content="Traufe hinterlüftet."
            )

        assert refused.value.code == memory_notes.CROSS_PROJECT_MEMORY

    async def test_reflection_does_not_run(self, monkeypatch) -> None:
        from agent.memory import reflection

        run = MagicMock(side_effect=AssertionError("reflection must not run"))
        monkeypatch.setattr(reflection, "run_memory_reflection", run)

        result = await reflection_handler(StageContext(facts=TurnFacts(drew_on_other_projects=True), llm=object()))

        assert result is None
        run.assert_not_called()
