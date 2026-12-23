from types import SimpleNamespace
from unittest.mock import AsyncMock
from unittest.mock import MagicMock

import pytest
from agent_testing.passages import passages
from knowledge_layer import register as register_module
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import knowledge_retrieval
from knowledge_layer.search import SUFFICIENT
from knowledge_layer.search import SufficiencyVerdict
from knowledge_layer.search import _parse_verdict
from knowledge_layer.search import coverage_gap
from knowledge_layer.search import decisions as decisions_module
from knowledge_layer.search import judge_sufficiency
from knowledge_layer.search import requery as requery_module
from knowledge_layer.search import requery_notice
from knowledge_layer.search import results as results_module

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.passage_excerpts import printing_excerpts
from agent.common.retrieval_settings import reset_retrieval_settings_cache
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType


class _FakeLLM:
    def __init__(self, reply: str):
        self.reply = reply
        self.calls: list = []

    async def ainvoke(self, messages):
        self.calls.append(messages)
        return SimpleNamespace(content=self.reply)


class _RaisingLLM:
    async def ainvoke(self, messages):
        raise RuntimeError("provider down")


def _chunk(text: str, chunk_id: str = "c1"):
    return Chunk(
        chunk_id=chunk_id,
        content=text,
        file_name="oib-rl_4.pdf",
        page_number=3,
        score=0.5,
        display_citation="oib-rl_4.pdf p.3",
        content_type="text",
    )


class TestParseVerdict:
    def test_reads_the_contract(self):
        verdict = _parse_verdict(
            '{"sufficient": false, "queries": ["Gehweglänge Fluchtweg", "Fluchtweglänge Gebäudeklasse 4"]}',
            original_query="wie lang darf der Fluchtweg sein",
            max_queries=2,
        )
        assert verdict == SufficiencyVerdict(
            sufficient=False, queries=["Gehweglänge Fluchtweg", "Fluchtweglänge Gebäudeklasse 4"]
        )
        assert verdict.wants_requery

    def test_tolerates_a_fence_and_prose_around_the_object(self):
        raw = 'Here you go:\n```json\n{"sufficient": true, "queries": []}\n```\nHope that helps'
        assert _parse_verdict(raw, original_query="q", max_queries=2) == SufficiencyVerdict(sufficient=True)

    def test_drops_the_original_query_duplicates_blanks_and_non_strings(self):
        verdict = _parse_verdict(
            '{"sufficient": false, "queries": ["  Fluchtweg  GK4 ", "fluchtweg gk4", "", 7, "Gehweglänge"]}',
            original_query="Fluchtweg GK4",
            max_queries=4,
        )
        assert verdict is not None
        assert verdict.queries == ["Gehweglänge"]

    def test_caps_at_max_queries(self):
        verdict = _parse_verdict('{"sufficient": false, "queries": ["a", "b", "c"]}', original_query="q", max_queries=2)
        assert verdict is not None
        assert verdict.queries == ["a", "b"]

    @pytest.mark.parametrize(
        "raw",
        ["not json", "[]", '{"queries": []}', '{"sufficient": "yes"}', '{"sufficient": 1}'],
    )
    def test_refuses_anything_that_is_not_the_contract(self, raw):
        assert _parse_verdict(raw, original_query="q", max_queries=2) is None


class TestJudgeSufficiency:
    async def test_unset_llm_is_sufficient_without_a_call(self):
        assert await judge_sufficiency(None, "q", [_chunk("x")], max_queries=2) is SUFFICIENT

    async def test_returns_the_models_verdict(self):
        llm = _FakeLLM('{"sufficient": false, "queries": ["Gehweglänge"]}')

        verdict = await judge_sufficiency(llm, "Fluchtweg", [_chunk("Brandabschnitt …")], max_queries=2)

        assert verdict.wants_requery
        assert verdict.queries == ["Gehweglänge"]
        system, user = llm.calls[0]
        assert "Fluchtweg" in user[1]
        assert "at most 2" in user[1]

    async def test_an_empty_pool_still_asks_for_alternatives(self):
        llm = _FakeLLM('{"sufficient": false, "queries": ["Gehweglänge"]}')

        verdict = await judge_sufficiency(llm, "Fluchtweg", [], max_queries=2)

        assert verdict.wants_requery
        assert "Candidates: none" in llm.calls[0][1][1]

    async def test_a_provider_error_is_sufficient(self):
        assert await judge_sufficiency(_RaisingLLM(), "q", [_chunk("x")], max_queries=2) is SUFFICIENT

    async def test_a_reply_off_contract_is_sufficient(self):
        assert await judge_sufficiency(_FakeLLM("no idea"), "q", [_chunk("x")], max_queries=2) is SUFFICIENT

    async def test_a_timeout_is_sufficient(self):
        import asyncio

        class _Slow:
            async def ainvoke(self, messages):
                await asyncio.sleep(0.2)
                return SimpleNamespace(content='{"sufficient": false, "queries": ["x"]}')

        assert await judge_sufficiency(_Slow(), "q", [], max_queries=2, timeout_seconds=0.01) is SUFFICIENT


class _FakeResult:
    def __init__(self, chunks):
        self.chunks = chunks
        self.success = True
        self.backend = "fake"

    def model_copy(self, update=None):
        clone = _FakeResult(list(self.chunks))
        for key, value in (update or {}).items():
            setattr(clone, key, value)
        return clone


class _FakeRetriever:
    backend_name = "fake"

    def __init__(self, answers: dict[str, list]):
        self.answers = answers
        self.retrieve_calls: list[dict] = []

    async def retrieve(self, query, collection_name, top_k, filters=None):
        self.retrieve_calls.append({"query": query, "collection": collection_name})
        return _FakeResult(list(self.answers.get(query, [])))


def _grounding(
    merged, query, notice="", trailer="", preamble_note="", opened_files=frozenset(), coverage_gap=None, searched=()
):
    gap = f"GAP[{coverage_gap}]" if coverage_gap else ""
    return (
        notice + gap + preamble_note + ("|".join(chunk.chunk_id for chunk in merged.chunks) or "no results") + trailer
    )


_NOTICE_MARK = "Note: the search was widened by"


def _body(out: str) -> str:
    return out.split("\n\n", 1)[1] if out.startswith(_NOTICE_MARK) else out


@pytest.fixture
def loop_harness(monkeypatch):
    def install(retriever, judge):
        monkeypatch.setattr(register_module, "_get_retriever", lambda config: retriever)
        monkeypatch.setattr(register_module, "_initialize_ingestor", lambda config, llm: None)
        monkeypatch.setattr(results_module, "format_results", _grounding)
        monkeypatch.setattr("agent.knowledge.factory.configure_summary_db", lambda url: None)
        monkeypatch.setattr("agent.knowledge.norm_store.configure_norm_store", lambda url: None)
        monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
        reset_retrieval_settings_cache()

        async def _resolve(_builder, name):
            return judge

        monkeypatch.setattr("agent.common.get_langchain_llm", _resolve)

    return install


def _config(**overrides) -> KnowledgeRetrievalConfig:
    return KnowledgeRetrievalConfig(
        collection_name="base_corpus",
        include_base_collection=True,
        include_session_collection=False,
        generate_summary=False,
        top_k=8,
        max_chunks_per_document=0,
        **overrides,
    )


async def _search(config, query="Fluchtweg GK4", **scope):
    async with knowledge_retrieval(config, MagicMock()) as info:
        return await info.single_fn(info.input_schema(query=query, **scope))


class TestRetrievalLoop:
    async def test_no_judge_configured_is_one_shot(self, loop_harness):
        retriever = _FakeRetriever({"Fluchtweg GK4": [_chunk("a", "a")]})
        loop_harness(retriever, None)

        out = await _search(_config())

        assert [call["query"] for call in retriever.retrieve_calls] == ["Fluchtweg GK4"]
        assert out == "a"

    async def test_a_sufficient_pool_is_one_shot(self, loop_harness):
        retriever = _FakeRetriever({"Fluchtweg GK4": [_chunk("a", "a")]})
        loop_harness(retriever, _FakeLLM('{"sufficient": true, "queries": []}'))

        out = await _search(_config(requery_llm="judge"))

        assert [call["query"] for call in retriever.retrieve_calls] == ["Fluchtweg GK4"]
        assert out == "a"

    async def test_an_insufficient_pool_fans_out_and_fuses(self, loop_harness):
        shared = _chunk("shared", "shared")
        retriever = _FakeRetriever(
            {
                "Fluchtweg GK4": [shared],
                "Gehweglänge Gebäudeklasse 4": [_chunk("new", "new"), shared],
            }
        )
        loop_harness(retriever, _FakeLLM('{"sufficient": false, "queries": ["Gehweglänge Gebäudeklasse 4"]}'))

        out = _body(await _search(_config(requery_llm="judge", requery_max_queries=2)))

        assert [call["query"] for call in retriever.retrieve_calls] == ["Fluchtweg GK4", "Gehweglänge Gebäudeklasse 4"]
        assert set(out.split("|")) == {"shared", "new"}
        assert out.count("shared") == 1
        assert out.split("|")[0] == "shared"

    async def test_a_file_scoped_search_is_never_widened(self, loop_harness):
        retriever = _FakeRetriever({"Fluchtweg GK4": [_chunk("a", "a")]})
        judge = _FakeLLM('{"sufficient": false, "queries": ["Gehweglänge"]}')
        loop_harness(retriever, judge)

        out = await _search(_config(requery_llm="judge"), file_name="oib-rl_4.pdf")

        assert [call["query"] for call in retriever.retrieve_calls] == ["Fluchtweg GK4"]
        assert out == "a"

    async def test_an_empty_first_pool_is_rescued_by_the_loop(self, loop_harness):
        retriever = _FakeRetriever({"Gehweglänge": [_chunk("found", "found")]})
        loop_harness(retriever, _FakeLLM('{"sufficient": false, "queries": ["Gehweglänge"]}'))

        out = await _search(_config(requery_llm="judge"))

        assert _body(out) == "found"

    async def test_a_failing_judge_keeps_the_first_pool(self, loop_harness):
        retriever = _FakeRetriever({"Fluchtweg GK4": [_chunk("a", "a")]})
        loop_harness(retriever, _RaisingLLM())

        out = await _search(_config(requery_llm="judge"))

        assert len(retriever.retrieve_calls) == 1
        assert out == "a"


class TestTheNoticeTheModelReads:
    def test_the_line_names_every_alternative_formulation(self):
        notice = requery_notice(["Gehweglänge Gebäudeklasse 4", "Fluchtweglänge GK4"])
        assert notice.startswith("Note: the search was widened by 2 reformulations (")
        assert "„Gehweglänge Gebäudeklasse 4“" in notice
        assert "„Fluchtweglänge GK4“" in notice
        assert "because the first hits did not cover the question." in notice
        assert notice.endswith("\n\n"), "the notice is a LEADING line, not part of the first excerpt"

    async def test_a_one_shot_search_carries_no_notice(self, loop_harness):
        retriever = _FakeRetriever({"Fluchtweg GK4": [_chunk("a", "a")]})
        loop_harness(retriever, _FakeLLM('{"sufficient": true, "queries": []}'))

        out = await _search(_config(requery_llm="judge"))

        assert _NOTICE_MARK not in out
        assert out == "a"

    async def test_a_widened_search_leads_with_the_notice(self, loop_harness):
        retriever = _FakeRetriever(
            {"Fluchtweg GK4": [_chunk("a", "a")], "Gehweglänge Gebäudeklasse 4": [_chunk("b", "b")]}
        )
        loop_harness(retriever, _FakeLLM('{"sufficient": false, "queries": ["Gehweglänge Gebäudeklasse 4"]}'))

        out = await _search(_config(requery_llm="judge"))

        assert out.startswith(_NOTICE_MARK)
        assert "„Gehweglänge Gebäudeklasse 4“" in out
        assert _body(out).split("|")[0] in {"a", "b"}

    async def test_a_widened_search_that_still_finds_nothing_says_so_too(self, loop_harness):
        retriever = _FakeRetriever({})
        loop_harness(retriever, _FakeLLM('{"sufficient": false, "queries": ["Gehweglänge"]}'))

        out = await _search(_config(requery_llm="judge"))

        assert out.startswith(_NOTICE_MARK)


class TestLaneToolScope:
    async def test_the_renderer_sees_the_tool_that_called_it(self, loop_harness, monkeypatch):
        from agent.common.turn_status import current_lane_tool

        seen: list[str | None] = []

        def _spy(
            merged,
            query,
            notice="",
            trailer="",
            preamble_note="",
            opened_files=frozenset(),
            coverage_gap=None,
            searched=(),
        ):
            seen.append(current_lane_tool())
            return _grounding(merged, query, notice, trailer, preamble_note, opened_files, coverage_gap, searched)

        retriever = _FakeRetriever({"Fluchtweg GK4": [_chunk("a", "a")]})
        loop_harness(retriever, None)
        monkeypatch.setattr(results_module, "format_results", _spy)

        await _search(_config())

        assert seen == ["knowledge_search"]

    async def test_the_scope_does_not_outlive_the_search(self, loop_harness):
        from agent.common.turn_status import current_lane_tool

        loop_harness(_FakeRetriever({"Fluchtweg GK4": [_chunk("a", "a")]}), None)

        await _search(_config())

        assert current_lane_tool() is None


class _Decider:
    def __init__(self, *rounds):
        self.rounds = list(rounds)
        self.calls: list[dict] = []

    def noul(self, instructions, *, true, false):
        return {"type": "noul", "instructions": instructions}

    async def decide_many(self, states, questions, **_):
        from agent.common.decisions import Decision

        self.calls.append({"count": len(states), "questions": set(questions)})
        p = self.rounds[min(len(self.calls), len(self.rounds)) - 1]
        if p is None:
            return [None] * len(states)
        return [Decision(answers={key: {"type": "noul", "noul": p} for key in questions}) for _ in states]


def _pool(prefix: str, count: int) -> list:
    return [_chunk(f"{prefix}{i}", f"{prefix}{i}") for i in range(count)]


class TestACommentaryAndItsRule:
    RULE, NOTES = "edition:rl2", "edition:rl2-notes"

    def _hit(self, name: str, edition: str, clause: str = "5.1.1") -> Chunk:
        return Chunk(
            chunk_id=name,
            content=name,
            score=0.8,
            file_name=f"{edition}.pdf",
            display_citation=name,
            content_type=ContentType.TEXT,
            metadata={"knowledge_edition_id": edition, "clause_id": clause},
        )

    @pytest.fixture
    def stored(self, loop_harness):
        retriever = _FakeRetriever({"Fluchtweg GK4": [self._hit("notes", self.NOTES)]})
        retriever.fetch = AsyncMock(return_value=[self._hit("rule", self.RULE)])
        loop_harness(retriever, None)
        uses = (
            EditionUse(work_id="work:rl2", edition_id=self.RULE, role="binding", via="territory"),
            EditionUse(
                work_id="work:rl2-notes",
                edition_id=self.NOTES,
                role="interpretation",
                via="none",
                related_edition_id=self.RULE,
            ),
        )
        set_turn_knowledge_context(KnowledgeContext(gate="core", uses=uses, retrieval_countries=frozenset({"AT"})))
        yield retriever
        set_turn_knowledge_context(None)

    async def test_a_search_shows_the_rule_before_the_commentary_it_found(self, stored):
        assert await _search(_config()) == "rule|notes"

    async def test_a_rule_past_its_documents_share_still_stands_before_its_commentary(self, stored):
        rule, notes = self._hit("rule", self.RULE), self._hit("notes", self.NOTES)
        stored.answers["Fluchtweg GK4"] = [self._hit("other rule", self.RULE, "7.1"), notes, rule]
        capped = _config().model_copy(update={"top_k": 2, "max_chunks_per_document": 1})
        assert await _search(capped) == "other rule|rule|notes"

    async def test_an_asked_limit_counts_the_rule_and_drops_the_last_passage_for_it(self, stored):
        stored.answers["Fluchtweg GK4"] = [self._hit("notes", self.NOTES), self._hit("other rule", self.RULE, "7.1")]
        assert await _search(_config()) == "rule|notes|other rule"
        assert await _search(_config(), limit=2) == "rule|notes"

    async def test_a_search_grouped_by_document_shows_one_hit_of_each(self, stored):
        await _search(_config(), group_by="document")
        stored.fetch.assert_not_awaited()

    async def test_a_search_narrowed_to_a_kind_of_document_stays_inside_it(self, stored):
        assert await _search(_config(), document_type="permit") == "notes"
        stored.fetch.assert_not_awaited()


class TestTheCoverageSignal:
    WIDEN = '{"sufficient": false, "queries": ["Gehweglänge Gebäudeklasse 4"]}'

    def _retriever(self):
        return _FakeRetriever({"Fluchtweg GK4": _pool("a", 5), "Gehweglänge Gebäudeklasse 4": _pool("b", 3)})

    async def test_an_unanswered_pool_says_why_and_stays_whole(self, loop_harness, monkeypatch):
        decider = _Decider(0.1, 0.2)
        monkeypatch.setattr(decisions_module, "_client", lambda: decider)
        loop_harness(self._retriever(), _FakeLLM(self.WIDEN))

        out = _body(await _search(_config(requery_llm="judge", requery_decider="jev")))

        gap, _, rest = out.partition("]")
        assert gap.startswith("GAP[none of the 8 shown passages") and "even after reformulating the search" in gap
        assert len(rest.split("|")) == 8
        assert decider.calls[-1] == {"count": 8, "questions": {"answers", "fits"}}

    @pytest.mark.parametrize(("answered", "with_text"), [(0.2, 0), (0.8, 2)])
    async def test_an_unanswered_pool_prints_places_and_no_text_though_some_was_asked(
        self, loop_harness, monkeypatch, answered, with_text
    ):
        decider = _Decider(0.1, answered)
        monkeypatch.setattr(decisions_module, "_client", lambda: decider)
        real = results_module.format_results
        said = [_chunk(f"Passage {number} says one whole sentence.", f"c{number}") for number in range(8)]
        loop_harness(_FakeRetriever({"Fluchtweg GK4": said}), _FakeLLM(self.WIDEN))
        monkeypatch.setattr(results_module, "format_results", real)

        with printing_excerpts(2):
            out = await _search(_config(requery_llm="judge", requery_decider="jev"))

        assert len(passages(out)) == 8 and out.count("says one whole sentence.") == with_text
        assert ("Coverage: insufficient" in out) is (with_text == 0)

    async def test_a_widened_pool_that_now_answers_is_delivered_whole(self, loop_harness, monkeypatch):
        decider = _Decider(0.1, 0.8)
        monkeypatch.setattr(decisions_module, "_client", lambda: decider)
        loop_harness(self._retriever(), _FakeLLM(self.WIDEN))

        out = _body(await _search(_config(requery_llm="judge", requery_decider="jev")))

        assert "GAP[" not in out and len(out.split("|")) == 8

    async def test_a_coverage_decision_that_did_not_run_claims_nothing(self, loop_harness, monkeypatch):
        decider = _Decider(0.1, None)
        monkeypatch.setattr(decisions_module, "_client", lambda: decider)
        loop_harness(self._retriever(), _FakeLLM(self.WIDEN))

        out = _body(await _search(_config(requery_llm="judge", requery_decider="jev")))

        assert "GAP[" not in out and len(out.split("|")) == 8

    async def test_a_head_the_decider_finds_answered_is_never_rechecked(self, loop_harness, monkeypatch):
        decider = _Decider(0.9)
        monkeypatch.setattr(decisions_module, "_client", lambda: decider)
        loop_harness(self._retriever(), _FakeLLM(self.WIDEN))

        out = await _search(_config(requery_llm="judge", requery_decider="jev"))

        assert "GAP[" not in out and len(decider.calls) == 1

    async def test_the_llm_decider_claims_nothing(self, loop_harness, monkeypatch):
        decider = _Decider(0.1)
        monkeypatch.setattr(decisions_module, "_client", lambda: decider)
        loop_harness(self._retriever(), _FakeLLM(self.WIDEN))

        out = _body(await _search(_config(requery_llm="judge")))

        assert "GAP[" not in out and decider.calls == []

    async def test_a_pinned_file_is_never_judged_for_coverage(self, loop_harness, monkeypatch):
        decider = _Decider(0.1)
        monkeypatch.setattr(decisions_module, "_client", lambda: decider)
        loop_harness(self._retriever(), _FakeLLM(self.WIDEN))

        out = await _search(_config(requery_llm="judge", requery_decider="jev"), file_name="oib-rl_4.pdf")

        assert "GAP[" not in out and decider.calls == []


class TestTheCoverageGate:
    CONFIG = SimpleNamespace(requery_decider="jev", decision_sufficiency_threshold=0.55)

    @pytest.mark.parametrize(
        ("verdict", "pool"),
        [
            (None, _FakeResult([object()])),  # family overview, pinned file, skipped judge
            (SUFFICIENT, _FakeResult([object()])),
            (SufficiencyVerdict(sufficient=False), SimpleNamespace(success=True, error_message="partial", chunks=[1])),
            (SufficiencyVerdict(sufficient=False), SimpleNamespace(success=False, error_message=None, chunks=[1])),
            (SufficiencyVerdict(sufficient=False), _FakeResult([])),
        ],
    )
    async def test_it_does_not_ask(self, verdict, pool, monkeypatch):
        async def _never(*args, **kwargs):
            raise AssertionError("coverage asked")

        monkeypatch.setattr(requery_module, "judge_coverage", _never)
        assert await coverage_gap("q", pool, verdict, self.CONFIG, widened=False) is None

    def test_the_real_renderer_states_the_gap_and_stops_calling_the_hits_relevant(self):
        from knowledge_layer.search import format_results

        from agent.common.passage_print import PDF_PAGES_NOTE
        from agent.common.quoted_lines import QUOTE_NOTE

        result = SimpleNamespace(success=True, error_message=None, chunks=[_chunk("nah", "a")])
        rendered = format_results(result, "q", coverage_gap="kein Beleg")
        assert rendered.startswith(
            "1 passage in 1 document; none of the judged ones answers the question.\n"
            "Coverage: insufficient — kein Beleg. Open a place listed here that fits"
        )
        assert format_results(result, "q").startswith(
            f"1 passage in 1 document, best first.\n{QUOTE_NOTE}\n{PDF_PAGES_NOTE}\n\ndocument "
        )


class TestTheSearchRetrieverHandle:
    async def test_teardown_clears_the_warm_up_handle(self, loop_harness):
        from agent.knowledge import factory

        retriever = _FakeRetriever({})
        loop_harness(retriever, None)

        async with knowledge_retrieval(_config(), MagicMock()):
            assert factory._SEARCH_RETRIEVER is retriever

        assert factory._SEARCH_RETRIEVER is None

    async def test_teardown_leaves_a_later_tools_handle(self, loop_harness, monkeypatch):
        from agent.knowledge import factory

        monkeypatch.setattr(factory, "_SEARCH_RETRIEVER", None)
        loop_harness(_FakeRetriever({}), None)
        later = object()

        async with knowledge_retrieval(_config(), MagicMock()):
            factory.set_search_retriever(later)

        assert factory._SEARCH_RETRIEVER is later
