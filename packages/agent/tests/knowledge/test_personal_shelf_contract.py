import json
from pathlib import Path

import pytest

from agent.knowledge.restricted_collections import is_personal_shelf_collection
from agent.knowledge.restricted_collections import is_restricted_collection

FIXTURE = (
    Path(__file__).resolve().parents[4]
    / "apps"
    / "workspace"
    / "tests"
    / "fixtures"
    / "personal-shelf-collections.json"
)
COLLECTIONS = json.loads(FIXTURE.read_text(encoding="utf-8"))["collections"]


@pytest.mark.parametrize("collection", COLLECTIONS)
def test_the_agent_takes_every_name_the_bff_gives_an_own_shelf_for_it(collection):
    assert is_personal_shelf_collection(collection)
    assert is_restricted_collection(collection)


def _turn_note_paragraph(restricted: list[str]) -> str | None:
    from agent_testing.turn_decision import signed_decision

    from agent.common.turn_decision import bind_turn_decision
    from agent.common.turn_decision import reset_turn_decision
    from agent.knowledge.inventory_notes import personal_shelf_paragraph

    token = bind_turn_decision(signed_decision(may={"restrictedCollections": restricted}))
    try:
        return personal_shelf_paragraph()
    finally:
        reset_turn_decision(token)


def test_a_chat_that_may_draw_on_meine_ablage_tells_the_model_how_to_reach_it():
    paragraph = _turn_note_paragraph([COLLECTIONS[0]])

    assert paragraph is not None
    assert "`document-list` with `shelf: personal`" in paragraph
    assert "`knowledge-search` with `shelf: personal`" in paragraph


def test_a_chat_with_only_a_restricted_project_folder_hears_nothing_of_meine_ablage():
    assert _turn_note_paragraph(["proj_11111111-1111-1111-1111-111111111111_rabcdefabcdef"]) is None


def _open_file_block(restricted: list[str], focus_shelf: str | None) -> str | None:
    from types import SimpleNamespace

    from agent_testing.turn_decision import signed_decision

    from agent.common.turn_decision import bind_turn_decision
    from agent.common.turn_decision import reset_turn_decision
    from agent.core.deep.middleware.prompt import _focus

    turn = SimpleNamespace(focus_file_name="Checkliste.pdf", focus_shelf=focus_shelf)
    token = bind_turn_decision(signed_decision(may={"restrictedCollections": restricted}))
    try:
        return _focus(turn, ["read_file", "knowledge_search"])
    finally:
        reset_turn_decision(token)


@pytest.mark.parametrize("sent_shelf", [None, "project"])
def test_a_file_open_in_a_personal_chat_is_read_from_meine_ablage_not_a_project_path(sent_shelf):
    block = _open_file_block([COLLECTIONS[0]], sent_shelf)

    assert block is not None
    assert "(Meine Ablage)" in block and "`knowledge-search` with `shelf: personal`" in block
    assert "/project" not in block


def test_a_session_upload_open_in_a_personal_chat_keeps_its_own_shelf():
    block = _open_file_block([COLLECTIONS[0]], "session")

    assert block is not None and "Meine Ablage" not in block
