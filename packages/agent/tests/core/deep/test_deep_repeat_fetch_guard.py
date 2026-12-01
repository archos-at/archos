from __future__ import annotations

import pytest
from agent_testing.deep_rounds import DeepRounds
from agent_testing.scripted_chat import ScriptedChatModel
from agent_testing.scripted_chat import batch
from agent_testing.scripted_chat import call
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

from agent.common import turn_status
from agent.common.retrieval_rounds import REPEAT_FETCH_PREFIX
from agent.common.tool_calls import FETCH_FAILED_MARKER
from agent.common.turn_status import current_retrieval_round

RAN: list[str] = []
STAMPS: list[tuple[str, int | None]] = []
FAILING: set[str] = set()


@tool(description="Search the OIB knowledge corpus.")
def knowledge_search(query: str, file_name: str | None = None) -> str:
    if query in FAILING:
        FAILING.discard(query)
        RAN.append(f"knowledge_search:{query}|{file_name or ''}:failed")
        return f"{FETCH_FAILED_MARKER} Knowledge search failed for query={query!r}. Retry once."
    RAN.append(f"knowledge_search:{query}|{file_name or ''}")
    STAMPS.append(("knowledge_search", current_retrieval_round()))
    return f"Treffer zu: {query}"


@tool(description="Open a named passage of a known document.")
def read_passage(document: str, clause: str | None = None, page: int | None = None) -> str:
    RAN.append(f"read_passage:{document}|{clause or ''}|{page or ''}")
    STAMPS.append(("read_passage", current_retrieval_round()))
    return f"Passage aus {document}"


@tool(description="Emit a UI card.")
def emit_card(kind: str) -> str:
    RAN.append(f"emit_card:{kind}")
    STAMPS.append(("emit_card", current_retrieval_round()))
    return "Karte erstellt"


_TOOLS = [knowledge_search, read_passage, emit_card]

_ANSWER = AIMessage(content="Die Antwort [1].")


@pytest.fixture(autouse=True)
def _clean_slate():
    RAN.clear()
    STAMPS.clear()
    FAILING.clear()
    turn_status._retrieval_round.set(None)
    yield
    turn_status._retrieval_round.set(None)


async def _run(*script):
    return await DeepRounds(ScriptedChatModel(script=list(script)), _TOOLS).turn()


class TestTheSecondIdenticalFetch:
    async def test_the_same_search_a_round_later_is_answered_from_the_first_result(self, emitted):
        run = await _run(
            batch(call("knowledge_search", "a", query="Fluchtweglänge GK4")),
            batch(call("knowledge_search", "b", query="Fluchtweglänge GK4")),
            _ANSWER,
        )

        assert RAN == ["knowledge_search:Fluchtweglänge GK4|"]
        assert run.answer_for("b") == f"{REPEAT_FETCH_PREFIX}\n\nTreffer zu: Fluchtweglänge GK4"
        assert run.asked() == ["a", "b"], "the repeated call stays in the transcript"
        assert [s.id for s in emitted.steps if s.id.startswith("status:retrieval")] == ["status:retrieval:0"]

    async def test_the_withheld_call_is_reported_as_its_own_technical_record(self, emitted):
        await _run(
            batch(call("read_passage", "a", document="OIB-Richtlinie 2", clause="3.5.2")),
            batch(call("read_passage", "b", document="OIB-Richtlinie 2", clause="3.5.2")),
            _ANSWER,
        )

        (record,) = [step for step in emitted.steps if step.id.startswith("status:repeat")]
        assert record.id == "status:repeat:1"
        assert (record.detail["round"], record.detail["withheld"]) == (1, 1)
        assert record.channel == turn_status.CHANNEL_TECHNICAL

    async def test_case_whitespace_and_a_trailing_dot_are_the_same_passage(self):
        run = await _run(
            batch(call("read_passage", "a", document="OIB-Richtlinie 2.pdf", clause="3.5.2.")),
            batch(call("read_passage", "b", document="  oib-richtlinie 2.PDF ", clause="3.5.2")),
            _ANSWER,
        )

        assert RAN == ["read_passage:OIB-Richtlinie 2.pdf|3.5.2.|"]
        assert run.answer_for("b") == f"{REPEAT_FETCH_PREFIX}\n\nPassage aus OIB-Richtlinie 2.pdf"

    async def test_every_call_gets_exactly_one_result(self):
        run = await _run(
            batch(call("knowledge_search", "a", query="Fluchtweg"), call("knowledge_search", "b", query="Fluchtweg")),
            batch(call("knowledge_search", "c", query="Fluchtweg"), call("knowledge_search", "d", query="Treppe")),
            _ANSWER,
        )

        assert sorted(run.answered()) == sorted(run.asked()) == ["a", "b", "c", "d"]
        assert run.answer_for("c") == f"{REPEAT_FETCH_PREFIX}\n\nTreffer zu: Fluchtweg"


class TestWhatIsNotARepeat:
    async def test_the_same_document_at_another_page_is_another_passage(self):
        await _run(
            batch(call("read_passage", "a", document="Brandschutzkonzept.pdf", page=12)),
            batch(call("read_passage", "b", document="Brandschutzkonzept.pdf", page=13)),
            batch(call("read_passage", "c", document="Brandschutzkonzept.pdf", page=12)),
            _ANSWER,
        )

        assert RAN == ["read_passage:Brandschutzkonzept.pdf||12", "read_passage:Brandschutzkonzept.pdf||13"]

    async def test_the_same_query_narrowed_to_another_file_is_another_search(self):
        await _run(
            batch(call("knowledge_search", "a", query="Fluchtweg")),
            batch(call("knowledge_search", "b", query="Fluchtweg", file_name="Brandschutz.pdf")),
            batch(call("knowledge_search", "c", query="Fluchtweg", file_name="Brandschutz.pdf")),
            _ANSWER,
        )

        assert RAN == ["knowledge_search:Fluchtweg|", "knowledge_search:Fluchtweg|Brandschutz.pdf"]

    async def test_a_tool_that_is_not_a_fetch_is_never_withheld(self):
        await _run(
            batch(call("emit_card", "a", kind="legal_basis"), call("read_passage", "p", document="OIB 2")),
            batch(call("emit_card", "b", kind="legal_basis"), call("read_passage", "q", document="OIB 2")),
            _ANSWER,
        )

        assert sorted(RAN) == ["emit_card:legal_basis", "emit_card:legal_basis", "read_passage:OIB 2||"]

    async def test_a_new_turn_fetches_again(self):
        rounds = DeepRounds(
            ScriptedChatModel(
                script=[
                    batch(call("knowledge_search", "a", query="Fluchtweg")),
                    batch(call("knowledge_search", "a2", query="Fluchtweg")),
                    _ANSWER,
                    batch(call("knowledge_search", "b", query="Fluchtweg")),
                    _ANSWER,
                ]
            ),
            _TOOLS,
        )

        await rounds.turn()
        run = await rounds.turn("Und nochmal?")

        assert RAN == ["knowledge_search:Fluchtweg|", "knowledge_search:Fluchtweg|"]
        assert run.answer_for("b") == "Treffer zu: Fluchtweg"


class TestAFailedFetchIsNotAFetch:
    async def test_the_retry_of_a_failed_search_runs(self):
        FAILING.add("Fluchtweglänge GK4")
        run = await _run(
            batch(call("knowledge_search", "a", query="Fluchtweglänge GK4")),
            batch(call("knowledge_search", "b", query="Fluchtweglänge GK4")),
            batch(call("knowledge_search", "c", query="Fluchtweglänge GK4")),
            _ANSWER,
        )

        assert RAN == ["knowledge_search:Fluchtweglänge GK4|:failed", "knowledge_search:Fluchtweglänge GK4|"]
        assert run.answer_for("b") == "Treffer zu: Fluchtweglänge GK4"
        assert run.answer_for("c") == f"{REPEAT_FETCH_PREFIX}\n\nTreffer zu: Fluchtweglänge GK4"


class TestWhatTheSurvivingCallIsFiledUnder:
    async def test_a_surviving_action_call_is_not_filed_under_the_last_search(self):
        await _run(
            batch(call("read_passage", "a", document="OIB-Richtlinie 2", clause="3.5.2")),
            batch(
                call("read_passage", "b", document="OIB-Richtlinie 2", clause="3.5.2"),
                call("emit_card", "c", kind="legal_basis"),
            ),
            _ANSWER,
        )

        assert STAMPS == [("read_passage", 0), ("emit_card", None)]

    async def test_a_round_that_still_fetches_keeps_its_own_number(self):
        await _run(
            batch(call("knowledge_search", "a", query="Fluchtweg")),
            batch(call("knowledge_search", "b", query="Fluchtweg"), call("knowledge_search", "c", query="Treppenraum")),
            _ANSWER,
        )

        assert STAMPS == [("knowledge_search", 0), ("knowledge_search", 1)]
