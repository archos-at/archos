from __future__ import annotations

from agent_testing.deep_chat import ScriptedChatModel
from agent_testing.deep_chat import deep_harness
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.citations.session import get_session_registry
from agent.citations.session import get_turn_captures
from agent.citations.session import record_turn_capture
from agent.citations.session import reset_session_registry
from agent.citations.session import set_session_registry
from agent.common import licensed_recall
from agent.common import licensed_text
from agent.common import prompt_caching
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import render_grounding_block
from agent.common.licensed_text import LicenceTerms
from agent.common.licensed_text import current_capture
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import deep_ask_user_tool
from agent.core.deep.context import current_turn_context
from agent.core.deep.middleware import grounding as grounding_mod
from agent.core.deep.resume import Reply
from agent.core.deep.resume import bind_reply
from agent.core.deep.resume import reset_reply

PASSAGE = "Tabelle 7 – Mindesthöhen: | Zeile 07 | Absturzhöhe bis 23,7 m | Mindesthöhe 111 cm | Öffnung 12 cm |"
TERMS = LicenceTerms(licence_class="licensed", quote_max_chars=120, ai_processing=True)
COLLECTION = "office-org-a"


def _licensed_block() -> str:
    hit = GroundingHit(
        citation_key="oenorm_b_1600.pdf, p.12",
        file_name="oenorm_b_1600.pdf",
        page=12,
        shelf="office_shelf",
        collection=COLLECTION,
        doc_class=None,
        display_title="ÖNORM B 1600",
        folder_path=None,
        clause="4.3",
        score=0.9,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body=PASSAGE,
        body_truncated=False,
        licence=TERMS,
    )
    token = begin_grounding_capture(licensed_text=True)
    try:
        return render_grounding_block(
            GroundingBlock(preamble="Found 1 result.", degraded_banner="", hits=(hit,), lanes=(), tool="norm_search")
        )
    finally:
        end_grounding_capture(token)


STORED = _licensed_block()


@tool(description="Search the norms.")
def norm_search(query: str) -> str:
    return STORED


def _bound() -> dict:
    capture = current_capture()
    return {
        "deep_turn": current_turn_context() is not None,
        "registry": get_session_registry() is not None,
        "stable_prefix": prompt_caching._STABLE_PREFIX.get() is not None,
        "full_results": grounding_mod._held.get() is not None,
        "licensed_capture": capture is not None,
        "passage_recalled": capture is not None and any(body == PASSAGE for body, _ in capture.passages.values()),
    }


async def test_a_resume_turn_rebinds_every_turn_binding_and_recalls_licensed_text(monkeypatch):
    monkeypatch.setattr(licensed_recall, "_sources", lambda *_args, **_kw: (TERMS, [PASSAGE]))
    monkeypatch.setattr(licensed_recall, "_scope", lambda: frozenset({COLLECTION}))
    monkeypatch.setattr(licensed_text, "mark_licensed_turn", lambda: None)
    monkeypatch.setattr(licensed_recall, "mark_licensed_turn", lambda: None)
    ask = {"question": "Welche Absturzhöhe?", "options": ["bis 12 m", "über 12 m"]}
    model = ScriptedChatModel(
        script=[
            AIMessage(content="", tool_calls=[{"name": "norm_search", "args": {"query": "Geländer"}, "id": "n1"}]),
            AIMessage(content="", tool_calls=[{"name": ASK_USER, "args": ask, "id": "a1"}]),
            AIMessage(content="Bei über 12 m gilt 111 cm."),
        ],
        observe=_bound,
    )
    chat = deep_harness(model, [norm_search, deep_ask_user_tool])

    asked = await chat.turn("Wie hoch muss das Geländer sein?", thread_id="conv-resume", licensed_text_allowed=True)
    pending = asked.state.pending_interaction
    assert pending is not None and pending["text"] == ask["question"]
    assert asked.result.pending_interaction is not None

    token = bind_reply(Reply(interaction_id=pending["interaction_id"], text="über 12 m"))
    try:
        answered = await chat.turn("über 12 m", thread_id="conv-resume", licensed_text_allowed=True)
    finally:
        reset_reply(token)

    assert answered.result.text == "Bei über 12 m gilt 111 cm."
    assert answered.state.pending_interaction is None
    resumed = model.observed[-1]
    assert resumed == {key: True for key in resumed}, "the resumed leg runs with every per-turn binding"
    reply = next(m for m in answered.state.messages if isinstance(m, ToolMessage) and m.tool_call_id == "a1")
    assert "über 12 m" in str(reply.content)


async def test_a_licensed_reference_from_an_earlier_turn_is_read_again_on_the_next_turn(monkeypatch):
    monkeypatch.setattr(licensed_recall, "_sources", lambda *_args, **_kw: (TERMS, [PASSAGE]))
    monkeypatch.setattr(licensed_recall, "_scope", lambda: frozenset({COLLECTION}))
    monkeypatch.setattr(licensed_text, "mark_licensed_turn", lambda: None)
    monkeypatch.setattr(licensed_recall, "mark_licensed_turn", lambda: None)
    model = ScriptedChatModel(
        script=[
            AIMessage(content="", tool_calls=[{"name": "norm_search", "args": {"query": "Geländer"}, "id": "n1"}]),
            AIMessage(content="111 cm."),
            AIMessage(content="Bei Zeile 07 ja."),
        ],
        observe=_bound,
    )
    chat = deep_harness(model, [norm_search])

    await chat.turn("Wie hoch muss das Geländer sein?", thread_id="conv-next", licensed_text_allowed=True)
    await chat.turn("Und bei Zeile 07?", thread_id="conv-next", licensed_text_allowed=True)

    assert PASSAGE not in str(model.requests[2]), "the checkpoint holds the reference, never the passage"
    assert model.observed[2]["passage_recalled"], "the next turn reads the earlier passage again from its document"


@tool(description="Search the shelf.")
def knowledge_search(query: str) -> str:
    entry = SourceEntry(citation_key=f"{query}.pdf, p.1", title=query, chunk_text=query, collection="c")
    passage_id = get_session_registry().add_passage(entry)
    record_turn_capture([entry])
    return f"[{passage_id}] {query}"


async def _asked_then(said: str):
    ask = {"question": "Welche?", "options": ["Nord", "Süd"]}
    model = ScriptedChatModel(
        script=[
            AIMessage(content="", tool_calls=[{"name": "knowledge_search", "args": {"query": "Konzept"}, "id": "k1"}]),
            AIMessage(
                content="",
                tool_calls=[{"name": ASK_USER, "args": ask, "id": "a1"}],
            ),
            AIMessage(content="Nur eine Antwort."),
        ],
        observe=lambda: [entry.title for entry in get_turn_captures()],
    )
    chat = deep_harness(model, [knowledge_search, deep_ask_user_tool])
    session = set_session_registry(SourceRegistry())
    try:
        asked = await chat.turn("Wie breit?", thread_id="conv-ledger")
        interaction = asked.state.pending_interaction["interaction_id"]
        token = bind_reply(Reply(interaction, said))
        try:
            return model, asked, await chat.turn(said, thread_id="conv-ledger")
        finally:
            reset_reply(token)
    finally:
        reset_session_registry(session)


async def test_an_answer_after_a_question_counts_only_its_own_rounds_and_keeps_what_was_read():
    model, asked, answered = await _asked_then("Nord")

    assert asked.state.retrieval_ledger
    assert not answered.state.retrieval_ledger
    assert model.observed[-1] == ["Konzept"], "the passage read before the question still grounds the answer"
