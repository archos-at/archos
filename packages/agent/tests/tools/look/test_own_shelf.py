from __future__ import annotations

from unittest.mock import MagicMock
from unittest.mock import patch

import knowledge_layer.view_image as view
import pytest
from agent_testing.turn_decision import SECRET
from agent_testing.turn_decision import signed_decision

from agent.common.turn_decision import bind_turn_decision
from agent.common.turn_decision import reset_turn_decision
from agent.knowledge.restricted_use import bind_restricted_use
from agent.knowledge.restricted_use import reset_restricted_use
from agent.knowledge.restricted_use import restricted_use_from_decision

OFFICE = "office_org_1"
OWN = "personal_org_1__user_1"
ANOTHERS = "personal_org_1__user_2"
RESTRICTED = "proj_p1_r0123456789ab"


@pytest.fixture
def signed_for(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    patches = []

    def sign(*collections: str) -> None:
        entries = [{"collection": name, "shelf": "personal"} for name in collections]
        request = MagicMock(envelope_signature="sig", collection_scope_entries=entries)
        patches.append(patch("agent.project_context.get_signed_request_context", return_value=request))
        patches[-1].start()

    yield sign
    for each in patches:
        each.stop()


@pytest.fixture
def in_a_chat():
    bound = []

    def bind(decision) -> None:
        use = restricted_use_from_decision(decision, MagicMock(organization_id="org_1", user_id="user_1"))
        bound.append((bind_turn_decision(decision), bind_restricted_use(use)))

    yield bind
    for decision, use in reversed(bound):
        reset_restricted_use(use)
        reset_turn_decision(decision)


def test_a_call_in_no_chat_sees_the_own_shelf_it_was_signed_for(signed_for):
    signed_for(OFFICE, OWN)
    assert view._may_read(OWN)
    assert view._may_read(OFFICE)


@pytest.mark.parametrize("collection", [OWN, ANOTHERS])
def test_a_call_in_no_chat_sees_no_personal_shelf_it_was_not_signed_for(signed_for, collection):
    signed_for(OFFICE)
    assert not view._may_read(collection)


def test_a_folder_with_restricted_access_stays_shut_outside_a_chat(signed_for):
    signed_for(RESTRICTED)
    assert not view._may_read(RESTRICTED)


def test_an_unsigned_call_sees_no_personal_shelf(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    with patch("agent.project_context.get_signed_request_context", return_value=None):
        assert not view._may_read(OWN)


def test_a_chat_sees_the_own_shelf_only_while_its_decision_allows_it(signed_for, in_a_chat):
    signed_for(OWN)
    in_a_chat(signed_decision(may={"shelves": [{"collection": OWN, "shelf": "personal"}]}))
    assert not view._may_read(OWN)
    in_a_chat(
        signed_decision(
            may={
                "shelves": [{"collection": OWN, "shelf": "personal"}],
                "restrictedCollections": [OWN],
                "personalShelf": True,
            }
        )
    )
    assert view._may_read(OWN)
