from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from langchain_core.tools import StructuredTool

from agent.cards.models import answer_card_adapter
from agent.cards.models import validate_cards
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.citations.handed_links import HandedLinks
from agent.citations.sanitize import sanitize_report
from agent.common import bff_http
from agent.common.tool_facts import collecting_facts
from agent.tools.execute.code_tools import CodeTools
from agent.tools.workspace import register as workspace
from agent.tools.workspace.app_links import app_links_in

from .test_workspace_cards import Server
from .test_workspace_cards import proposed
from .test_workspace_cards import structured_answer
from .test_workspace_client import SECRET
from .test_workspace_client import bind
from .test_workspace_client import turn_of

PAGE_ID = str(uuid.uuid4())
COPY_ID = str(uuid.uuid4())
PROJECT_ID = str(uuid.uuid4())
ADD = {"as": "page", "shelf": PROJECT_ID, "title": "Bauherrengespräch", "markdown": "Protokoll"}
EDIT = {"act": "edit-page", "id": PAGE_ID, "insert": [{"markdown": "- [ ] Statik anrufen"}]}
COPY = {"as": "page-copy", "id": PAGE_ID}
READ = {"how": "page", "id": PAGE_ID}
REFUSED = structured_answer({"problem": {"status": 403, "code": "FORBIDDEN"}}, "Not run", is_error=True)


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> Server:
    fake = Server()
    monkeypatch.setattr(bff_http._opener, "open", fake.open)
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    bind(monkeypatch, turn_of("anna"))
    return fake


@pytest.fixture
def registry():
    registry = CardRegistry()
    token = set_card_registry(registry)
    yield registry
    reset_card_registry(token)


def page(page_id: str = PAGE_ID, title: str = "Bauherrengespräch", icon: str | None = "📋") -> dict[str, Any]:
    return {"id": page_id, "title": title, "icon": icon, "href": f"/app/projects/{PROJECT_ID}/files?doc={page_id}"}


def answered(page: dict[str, Any]) -> str:
    return structured_answer({"page": page, "leftOut": []}, "Done")


def saved(page_id: str = PAGE_ID) -> str:
    return structured_answer({"saved": {"id": page_id, "standing": "agent_edit"}, "leftOut": []}, "Done")


async def test_a_page_the_agent_made_is_a_card_with_its_name(server, registry) -> None:
    server.append(answered(page()))

    text = await workspace.run_call("document-upload", ADD)

    (card,) = registry.snapshot()
    assert card == {
        "type": "page",
        "document_id": PAGE_ID,
        "change": "made",
        "title": "Bauherrengespräch",
        "icon": "📋",
    }
    assert answer_card_adapter.validate_python(card).model_dump(exclude_none=True) == card
    assert "as a card under your answer" in text


async def test_the_call_reaches_the_workspace_as_the_model_sent_it(server, registry) -> None:
    server.append(answered(page()))

    await workspace.run_call("document-upload", ADD)

    sent = [json.loads(request.data) for request in server.requests if request.full_url.endswith("/api/mcp")]
    assert sent[-1]["params"]["arguments"] == {"name": "document-upload", "input": ADD}


async def test_a_copy_is_a_page_of_its_own(server, registry) -> None:
    server.append(answered(page(COPY_ID, "Bauherrengespräch (Kopie)")))

    await workspace.run_call("document-upload", COPY)

    (card,) = registry.snapshot()
    assert (card["document_id"], card["change"], card["title"]) == (COPY_ID, "made", "Bauherrengespräch (Kopie)")


async def test_a_page_made_and_then_changed_stays_one_made_card(server, registry) -> None:
    server.extend([answered(page()), saved(), saved()])

    await workspace.run_call("document-upload", ADD)
    await workspace.run_call("document-version-change", EDIT)
    await workspace.run_call("document-version-change", EDIT)

    (card,) = registry.snapshot()
    assert (card["change"], card["title"], card["icon"]) == ("made", "Bauherrengespräch", "📋")


async def test_a_changed_page_is_named_after_what_was_read_before(server, registry) -> None:
    server.extend([answered(page()), saved()])

    await workspace.run_call("document-read", READ)
    assert registry.snapshot() == []
    await workspace.run_call("document-version-change", EDIT)

    (card,) = registry.snapshot()
    assert (card["document_id"], card["change"], card["title"]) == (PAGE_ID, "changed", "Bauherrengespräch")


async def test_a_page_changed_without_being_read_is_a_card_without_a_name(server, registry) -> None:
    server.append(saved())

    await workspace.run_call("document-version-change", EDIT)

    assert registry.snapshot() == [{"type": "page", "document_id": PAGE_ID, "change": "changed"}]


async def test_two_pages_are_two_cards_in_the_order_they_were_made(server, registry) -> None:
    server.extend([answered(page()), answered(page(COPY_ID, "Dach")), saved()])

    await workspace.run_call("document-upload", ADD)
    await workspace.run_call("document-upload", {**ADD, "title": "Dach"})
    await workspace.run_call("document-version-change", EDIT)

    assert [(card["document_id"], card["change"]) for card in registry.snapshot()] == [
        (PAGE_ID, "made"),
        (COPY_ID, "made"),
    ]


@pytest.mark.parametrize(
    "answer",
    [
        pytest.param(REFUSED, id="a refusal"),
        pytest.param(structured_answer(proposed(operation="document-upload")), id="a proposal"),
        pytest.param(structured_answer(None, "Done"), id="an answer without a page"),
    ],
)
async def test_no_page_no_page_card(server, registry, answer) -> None:
    server.append(answer)

    text = await workspace.run_call("document-upload", ADD)

    assert [card for card in registry.snapshot() if card["type"] == "page"] == []
    assert "as a card under your answer" not in text


async def test_another_operation_that_answers_a_page_shows_no_card(server, registry) -> None:
    server.append(answered(page()))

    await workspace.run_call("document-update", {"act": "arrange-page", "id": PAGE_ID, "icon": "📋"})

    assert registry.snapshot() == []


async def test_a_page_made_inside_a_script_is_a_card_too(server, registry) -> None:
    server.extend([answered(page()), saved(), answered(page(COPY_ID, "Dach"))])
    tool = StructuredTool.from_function(coroutine=workspace.call_operation, name="call_operation", description="x")
    run = CodeTools({"call_operation": tool}, "c1")

    for name, given in (
        ("document-upload", ADD),
        ("document-version-change", EDIT),
        ("document-upload", {**ADD, "title": "Dach"}),
    ):
        assert (await run.call("call_operation", {"name": name, "input": given}))["ok"]

    assert [(card["title"], card["change"]) for card in registry.snapshot()] == [
        ("Bauherrengespräch", "made"),
        ("Dach", "made"),
    ]


def _rows(emitted) -> list[Any]:
    return [step for step in emitted.steps if step.kind == "action"]


async def test_the_step_names_the_page_while_it_is_made_and_opens_it_afterwards(server, registry, emitted) -> None:
    server.append(answered(page()))

    await workspace.run_call("document-upload", ADD)

    running, finished = _rows(emitted)
    assert (running.status, running.target, running.title, running.document_id) == (
        "running",
        "wiki-add",
        "Bauherrengespräch",
        None,
    )
    assert (finished.status, finished.title, finished.document_id) == ("ok", "Bauherrengespräch", PAGE_ID)


async def test_the_steps_that_read_and_change_a_page_lead_to_it(server, registry, emitted) -> None:
    server.extend([answered(page()), saved()])

    await workspace.run_call("document-read", READ)
    await workspace.run_call("document-version-change", EDIT)

    _, read, changing, changed = _rows(emitted)
    assert (read.title, read.document_id) == ("Bauherrengespräch", PAGE_ID)
    assert (changing.title, changing.document_id) == ("Bauherrengespräch", PAGE_ID)
    assert (changed.target, changed.title, changed.document_id) == ("wiki-edit", "Bauherrengespräch", PAGE_ID)


async def test_a_page_that_was_made_is_not_counted_as_a_list(server, registry, emitted) -> None:
    server.append(answered(page()))

    await workspace.run_call("document-upload", ADD)

    counts = [step.counts for step in emitted.steps if step.kind == "action"][-1]
    assert counts is None or counts.items is None


async def test_a_step_that_made_nothing_leads_nowhere(server, registry, emitted) -> None:
    server.append(REFUSED)

    await workspace.run_call("document-upload", ADD)

    finished = _rows(emitted)[-1]
    assert (finished.status, finished.title, finished.document_id) == ("error", "Bauherrengespräch", None)


ORIGIN = "https://app.example.com"
HREF = f"/app/projects/{PROJECT_ID}/files?doc={PAGE_ID}"


async def test_the_address_of_a_page_stays_a_link_in_the_answer(server, registry) -> None:
    server.append(answered({**page(), "url": f"{ORIGIN}{HREF}"}))

    with collecting_facts() as facts:
        await workspace.run_call("document-upload", ADD)

    handed = HandedLinks()
    handed.add(facts.links)
    text = f"Das steht in [Bauherrengespräch]({ORIGIN}{HREF})."
    assert sanitize_report(text, handed).sanitized_report == text


@pytest.mark.parametrize(
    "structured",
    [
        pytest.param({"page": {**page(), "markdown": f"[Dach]({ORIGIN}/app/x)"}}, id="a link in the page's own text"),
        pytest.param({"documents": [{"id": PAGE_ID, "url": "https://elsewhere.example/plan"}]}, id="outside the app"),
        pytest.param({"documents": [{"id": PAGE_ID, "url": "javascript:alert(1)//app/"}]}, id="not an address"),
        pytest.param({"documents": [{"id": PAGE_ID, "url": "https://[app/app/"}]}, id="a broken address"),
        pytest.param({"documents": [{"id": PAGE_ID, "url": None}]}, id="no link"),
        pytest.param(None, id="no answer"),
    ],
)
def test_only_where_a_row_opens_in_the_app_is_handed_on(structured) -> None:
    assert app_links_in(structured) == []


def test_every_row_of_a_list_opens() -> None:
    rows = [{"id": str(at), "url": f"{ORIGIN}/app/office-shelf?doc={at}"} for at in range(3)]

    assert app_links_in({"documents": rows}) == [row["url"] for row in rows]


def test_the_model_cannot_write_a_page_card_itself() -> None:
    assert validate_cards([{"type": "page", "document_id": PAGE_ID, "change": "made", "title": "Dach"}]) == []
