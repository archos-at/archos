from __future__ import annotations

from agent.cards import model_cards as envelope
from agent.cards.card_examples import CARD_EXAMPLES
from agent.cards.catalog import CHAT_ONLY_CARD_TYPES
from agent.cards.catalog import SYSTEM_CARD_TYPES
from agent.cards.model_cards import REFUSED_CONFINED
from agent.cards.model_cards import validate_model_card
from agent.knowledge import scoping
from agent.knowledge.restricted_use import RestrictedUse
from agent.knowledge.restricted_use import bind_restricted_use
from agent.knowledge.restricted_use import reset_restricted_use

TOOLS = [{"name": "knowledge_search", "description": "Search the knowledge base."}]
CONFINED_TAG = "<restricted_conversation>"
PATCH = {
    "type": "project_profile_patch",
    "title": "Projektkontext aktualisieren: Honorar",
    "rationale": "Laut Honorarvertrag.",
    "patch": [{"op": "add", "path": "/facts/building_class@bldg1", "value": 4}],
}


class TestAProfilePatchCardIsRefusedInAConfinedTurn:
    def test_refused_when_the_scope_holds_a_restricted_collection(self, monkeypatch):
        monkeypatch.setattr(scoping, "get_collection_scope_from_context", lambda: ["proj_p1", "proj_p1_r0123456789ab"])

        card, refusal = validate_model_card(dict(PATCH))

        assert card is None
        assert refusal is not None and refusal.kind == REFUSED_CONFINED
        assert "restricted access" in refusal.message

    def test_accepted_in_an_open_turn(self, monkeypatch):
        monkeypatch.setattr(scoping, "get_collection_scope_from_context", lambda: ["proj_p1"])

        card, refusal = validate_model_card(dict(PATCH))

        assert refusal is None
        assert card is not None and card["type"] == "project_profile_patch"

    def test_refused_when_the_conversation_already_drew_on_a_restricted_folder(self, monkeypatch):
        monkeypatch.setattr(scoping, "get_collection_scope_from_context", lambda: ["proj_p1"])
        use = RestrictedUse(organization_id="org", user_id="u1", conversation_id="c1", project_id="p1", confined=True)
        token = bind_restricted_use(use)
        try:
            card, refusal = validate_model_card(dict(PATCH))
        finally:
            reset_restricted_use(token)

        assert card is None
        assert refusal is not None and refusal.kind == REFUSED_CONFINED

    def test_other_cards_are_untouched_in_a_confined_turn(self, monkeypatch):
        monkeypatch.setattr(scoping, "get_collection_scope_from_context", lambda: ["proj_p1", "proj_p1_r0123456789ab"])
        example = next(
            dict(card)
            for card_type, card in CARD_EXAMPLES.items()
            if card_type not in envelope.CONFINED_CARD_TYPES
            and card_type not in SYSTEM_CARD_TYPES
            and card_type not in CHAT_ONLY_CARD_TYPES
        )

        card, refusal = validate_model_card(example)

        assert refusal is None
        assert card is not None

    def test_an_unreadable_scope_refuses_rather_than_lets_it_through(self, monkeypatch):
        def broken():
            raise RuntimeError("envelope unreadable")

        monkeypatch.setattr(scoping, "get_collection_scope_from_context", broken)

        card, refusal = validate_model_card(dict(PATCH))

        assert card is None
        assert refusal is not None and refusal.kind == REFUSED_CONFINED


class TestTheReflectionStageSeesWhatEarlierTurnsWereShown:
    async def test_finished_passes_the_shown_notes_on(self, monkeypatch):
        import types

        from agent.cards.registry import CardRegistry
        from agent.core import conversation_register as cr
        from agent.memory.restriction import RestrictedNote
        from agent.memory.shown_notes import ShownNotes
        from agent.turn.admission import TurnOutcome
        from agent.turn.payload import TurnInputs
        from agent.turn.registries import TurnRegistries

        seen: dict = {}

        def facts(_request_facts, **kwargs):
            seen.update(kwargs)
            return "facts"

        monkeypatch.setattr(cr, "post_answer_turn_facts", facts)
        monkeypatch.setattr(cr, "schedule_post_answer_stages", lambda *_a, **_k: None)
        monkeypatch.setattr(cr, "get_turn_documents", lambda: ())
        monkeypatch.setattr(cr, "build_result", lambda *_a: "result")
        monkeypatch.setattr(cr, "finished", lambda result: result)
        shown = ShownNotes(notes=(RestrictedNote("Honorar 48.000", ("proj_1_r0123456789ab",)),))

        await cr._finished(
            TurnOutcome(state=object(), refusal=None),
            TurnRegistries(cards=CardRegistry(), shown_notes=shown),
            types.SimpleNamespace(stage_facts="request facts"),
            TurnInputs("q", None, None, None),
            message_id="m1",
            stage_llms={},
        )

        assert seen["earlier_restricted_notes"] is shown

    async def test_setup_loads_the_record_for_the_thread(self, monkeypatch):
        import types

        from agent.core import conversation_register as cr
        from agent.memory.shown_notes import ShownNotes

        shown = ShownNotes(overflowed=("proj_1_r0123456789ab",))
        asked: list = []

        async def value(result):
            return result

        async def load_shown(thread_id):
            asked.append(thread_id)
            return shown

        monkeypatch.setattr(cr, "load_turn_context", lambda *_a, **_k: value("context"))
        monkeypatch.setattr(cr, "load_inventory", lambda *_a, **_k: value("inventory"))
        monkeypatch.setattr(cr, "load_session_registry", lambda *_a, **_k: value("registry"))
        monkeypatch.setattr(cr, "load_subject_document", lambda *_a, **_k: value(None))
        monkeypatch.setattr(cr, "load_turn_shown_notes", load_shown)

        result = await cr._load_setup(
            types.SimpleNamespace(organization_id="org", user_id="u1"),
            types.SimpleNamespace(query_text="q", subject=None, asked_on_computer=None),
            [],
            conversation_id="c1",
            thread_id="t1",
            resolve_stages=False,
        )

        assert result[4] is shown
        assert asked == ["t1"]
