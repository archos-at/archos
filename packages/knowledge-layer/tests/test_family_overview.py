from __future__ import annotations

import importlib
from functools import partial
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.register import knowledge_retrieval
from knowledge_layer_testing.family_corpus import FAMILY_QUERY
from knowledge_layer_testing.family_corpus import MEMBERS
from knowledge_layer_testing.family_corpus import citations
from knowledge_layer_testing.family_corpus import clause_chunk
from knowledge_layer_testing.family_corpus import family_search
from knowledge_layer_testing.family_corpus import install_corpus
from knowledge_layer_testing.family_corpus import outline_file
from knowledge_layer_testing.family_corpus import ranked_hits
from knowledge_layer_testing.family_corpus import search_config

from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block
from agent.common.norm_registry import oib_families
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType

rp = importlib.import_module("knowledge_layer.read_passage.tool")

TOPIC_QUERY = "Fluchtweglänge GK 4 in der OIB 2"


@pytest.fixture(autouse=True)
def _capturing():
    token = begin_grounding_capture()
    yield
    end_grounding_capture(token)


@pytest.fixture
def corpus(monkeypatch):
    return partial(install_corpus, monkeypatch)


class TestTheFamilyIsTheAnswer:
    async def test_every_part_is_a_hit_and_no_ranked_passage_rides_beside_them(self, corpus):
        corpus(MEMBERS)

        out = await family_search()

        assert citations(out) == [f"{MEMBERS[number]}, p.2" for number in ("2", "2.1", "2.2", "2.3")]

    async def test_a_corpus_named_by_hash_is_read_by_its_stored_title(self, corpus):
        released = {
            "2": "oib-rl-2-2023-text-80c174ce27a0.pdf",
            "2.1": "oib-rl-2-1-2023-text-5d18b01a22e0.pdf",
            "2.2": "oib-rl-2-2-2023-text-0a1b2c3d4e5f.pdf",
            "2.3": "oib-rl-2-3-2023-text-7e88e3f95ee1.pdf",
        }
        corpus(
            released,
            stored={
                name: ("oib_guideline", f"OIB-Richtlinie {number}, Ausgabe Mai 2023")
                for number, name in released.items()
            },
        )

        out = await family_search("OIB 2")

        assert citations(out)[:4] == [f"{released[number]}, p.2" for number in ("2", "2.1", "2.2", "2.3")]
        assert "OIB-Richtlinie 2: 4 parts (2, 2.1, 2.2, 2.3)" in out

    async def test_the_newest_edition_of_a_part_is_its_hit_and_the_other_one_line(self, corpus):
        editions = {
            "2": "oib-rl-2-2019-text-aaaaaaaaaaaa.pdf",
            "2.1": "oib-rl-2-1-2019-text-bbbbbbbbbbbb.pdf",
            "2.1 (2023)": "oib-rl-2-1-2023-text-cccccccccccc.pdf",
            "2 (2023)": "oib-rl-2-2023-text-dddddddddddd.pdf",
        }
        titles = {
            "oib-rl-2-2019-text-aaaaaaaaaaaa.pdf": ("oib_guideline", "OIB-Richtlinie 2, Ausgabe April 2019"),
            "oib-rl-2-1-2019-text-bbbbbbbbbbbb.pdf": ("oib_guideline", "OIB-Richtlinie 2.1, Ausgabe April 2019"),
            "oib-rl-2-1-2023-text-cccccccccccc.pdf": ("oib_guideline", "OIB-Richtlinie 2.1, Ausgabe Mai 2023"),
            "oib-rl-2-2023-text-dddddddddddd.pdf": ("oib_guideline", "OIB-Richtlinie 2, Ausgabe Mai 2023"),
        }
        corpus(editions, stored=titles)

        out = await family_search("OIB 2")

        assert citations(out) == [
            "oib-rl-2-2023-text-dddddddddddd.pdf, p.2",
            "oib-rl-2-1-2023-text-cccccccccccc.pdf, p.2",
        ]
        assert "OIB-Richtlinie 2: 2 parts (2, 2.1). [1] to [2] are Punkt 0 of the newest edition" in out
        assert out.count("\nContents of ") == 2
        assert out.count('\nOther edition: document "OIB-Richtlinie 2, Ausgabe April 2019"') == 1
        assert out.count('\nOther edition: document "OIB-Richtlinie 2.1, Ausgabe April 2019"') == 1

    async def test_a_member_hit_is_its_scope_passage(self, corpus):
        corpus(MEMBERS)

        out = await family_search()

        assert "Teil 2.2 gilt für …" in out
        assert "\n[1] 0, p.2\n" in out

    async def test_the_preamble_names_the_family_and_counts_its_parts(self, corpus):
        corpus(MEMBERS)

        out = await family_search()

        assert "OIB-Richtlinie 2: 4 parts (2, 2.1, 2.2, 2.3)." in out
        assert "[1] to [4] are Punkt 0 of the newest edition" in out

    async def test_the_preamble_says_the_parts_are_open(self, corpus):
        corpus(MEMBERS)

        out = await family_search()

        assert "at the end, its contents to the last Punkt" in out
        assert 'One clause: call-operation {"name":"passage-read"' in out

    async def test_a_part_the_corpus_lacks_is_never_claimed(self, corpus):
        corpus({"2": MEMBERS["2"], "2.1": MEMBERS["2.1"]})

        out = await family_search()

        assert "OIB-Richtlinie 2: 2 parts (2, 2.1)." in out
        assert citations(out)[:2] == [f"{MEMBERS['2']}, p.2", f"{MEMBERS['2.1']}, p.2"]
        assert 'Contents of "OIB-Richtlinie 2.3' not in out

    async def test_a_member_the_store_cannot_read_drops_out(self, corpus):
        store = corpus(MEMBERS)
        store.outlines[MEMBERS["2.2"]] = []

        out = await family_search()

        assert "OIB-Richtlinie 2: 3 parts (2, 2.1, 2.3)." in out
        assert MEMBERS["2.2"] not in out


class TestTheMembersAreOpened:
    @staticmethod
    async def _captured(query: str) -> list[dict]:
        from agent.common.turn_status import begin_lane_capture
        from agent.common.turn_status import end_lane_capture
        from agent.common.turn_status import get_lane_captures

        token = begin_lane_capture()
        try:
            await family_search(query)
            return get_lane_captures()
        finally:
            end_lane_capture(token)

    async def test_a_member_s_hits_carry_the_locator_stamp(self, corpus):
        corpus(MEMBERS)

        hits = await self._captured(FAMILY_QUERY)

        members = {name for name in MEMBERS.values()}
        stamped = {hit["name"]: hit.get("tool") for hit in hits if hit["name"] in members}
        assert stamped and set(stamped.values()) == {"read_passage"}

    async def test_an_ordinary_search_stamps_nothing_as_opened(self, corpus):
        corpus(MEMBERS)

        hits = await self._captured(TOPIC_QUERY)

        assert hits and {hit.get("tool") for hit in hits} == {"knowledge_search"}


class TestWhereMembershipComesFrom:
    async def test_the_turn_s_own_inventory_answers_without_a_store_read(self, corpus, monkeypatch):
        from agent.knowledge.inventory import set_norm_families
        from agent.knowledge.inventory import set_turn_documents

        store = corpus(MEMBERS)
        listed: list[str] = []

        async def _listing(collection: str):
            listed.append(collection)
            return []

        monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _listing)
        set_norm_families(oib_families(MEMBERS.values()))
        set_turn_documents([SimpleNamespace(file_name=name, shelf="base") for name in MEMBERS.values()])
        try:
            out = await family_search()
        finally:
            set_norm_families(None)
            set_turn_documents(None)

        assert listed == []
        assert "OIB-Richtlinie 2: 4 parts (2, 2.1, 2.2, 2.3)." in out
        assert len([call for call in store.calls if outline_file(call["filters"])]) == 4


class TestTheOneTrailer:
    async def test_one_outline_per_member_under_its_own_title(self, corpus):
        corpus(MEMBERS)

        out = await family_search()

        assert out.count("\nContents of ") == 4
        assert '\nContents of "OIB-Richtlinie 2.3, Ausgabe Mai 2023", Punkte 0 to 2, the last on p.4:\n' in out

    async def test_the_instruction_is_stated_once(self, corpus):
        corpus(MEMBERS)

        out = await family_search()

        assert out.count(rp._OUTLINE_NOTE) == 1

    async def test_the_index_lists_chapters_and_not_sub_clauses(self, corpus):
        corpus(MEMBERS)

        out = await family_search()
        index = out.split("\nContents of ", 1)[1]

        assert "\n> 2 Anforderungen, p.4\n" in index
        assert "2.1 Abstände" not in index

    async def test_the_trailer_follows_the_passages(self, corpus):
        corpus(MEMBERS)

        out = await family_search()

        assert out.rindex("\n[4] ") < out.index("\nContents of ")


class TestTheBlockIsStillOneRecordSet:
    async def test_the_whole_block_is_found_by_its_own_bytes(self, corpus):
        corpus(MEMBERS)

        assert get_grounding_block(await family_search()) is not None

    async def test_the_lane_fan_out_carries_every_member(self, corpus):
        corpus(MEMBERS)

        (lane,) = get_grounding_block(await family_search()).lanes

        assert [source.name for source in lane.sources][:4] == list(MEMBERS.values())
        assert [source.detail for source in lane.sources][:4] == ["Pkt. 0 p.2"] * 4

    async def test_a_ranked_hit_is_left_out_of_the_lanes_too(self, corpus):
        corpus(MEMBERS)

        details = [source.detail for source in get_grounding_block(await family_search()).lanes[0].sources]

        assert details == ["Pkt. 0 p.2"] * 4


class TestTheOrdinarySearchIsUntouched:
    async def test_a_topic_question_gets_passages_and_no_family(self, corpus):
        store = corpus(MEMBERS)

        out = await family_search(TOPIC_QUERY)

        assert "what they apply to" not in out
        assert "Contents of" not in out
        assert citations(out) == [f"{MEMBERS['2']}, p.12", f"{MEMBERS['2.3']}, p.5"]
        assert [call for call in store.calls if outline_file(call["filters"])] == []

    async def test_a_file_scoped_search_is_the_opposite_request(self, corpus):
        store = corpus(MEMBERS)

        out = await family_search(FAMILY_QUERY, file_name=MEMBERS["2"])

        assert "what they apply to" not in out
        assert [call for call in store.calls if outline_file(call["filters"])] == []

    async def test_a_folder_scoped_search_is_too(self, corpus):
        store = corpus(MEMBERS)

        await family_search(FAMILY_QUERY, folder="Brandschutz")

        assert [call for call in store.calls if outline_file(call["filters"])] == []

    async def test_a_failed_fan_out_is_reported_as_a_failure(self, corpus):
        store = corpus(MEMBERS)
        store.search_error = "Retrieval failed: Collection 'base_corpus' embedding mismatch: e5 vs nv-embed"

        out = await family_search()

        assert out.startswith("Knowledge retrieval failed:")
        assert "what they apply to" not in out

    async def test_a_corpus_without_the_family_answers_as_it_always_did(self, corpus):
        store = corpus({"3": "oib-rl_3_ausgabe_mai_2023.pdf"})

        out = await family_search()

        assert "what they apply to" not in out
        assert [call for call in store.calls if outline_file(call["filters"])] == []


class TestAnOverviewThatFailsSaysSo:
    @staticmethod
    def _broken(monkeypatch) -> None:
        async def _raise(entries, family_key):
            raise RuntimeError("outline store down")

        monkeypatch.setattr(rp, "family_overview", _raise)

    async def test_the_ranked_passages_still_answer(self, corpus, monkeypatch):
        corpus(MEMBERS)
        self._broken(monkeypatch)

        out = await family_search()

        assert citations(out) == [f"{MEMBERS['2']}, p.12", f"{MEMBERS['2.3']}, p.5"]
        assert "what they apply to" not in out
        assert "Contents of" not in out

    async def test_the_notice_says_the_overview_was_lost(self, corpus, monkeypatch):
        corpus(MEMBERS)
        self._broken(monkeypatch)

        out = await family_search()

        assert out.startswith("Note: the overview of the parts of OIB-Richtlinie 2 could not be built")
        assert "each part opens on its own by its file name" in out

    async def test_a_search_that_names_no_family_carries_no_notice(self, corpus):
        corpus(MEMBERS)

        out = await family_search(TOPIC_QUERY)

        assert "overview" not in out

    async def test_a_listed_family_with_no_readable_part_is_a_lost_overview(self, corpus):
        store = corpus(MEMBERS)
        for file_name in MEMBERS.values():
            store.outlines[file_name] = []

        out = await family_search()

        assert out.startswith("Note: the overview of the parts of OIB-Richtlinie 2 could not be built")
        assert citations(out) == [f"{MEMBERS['2']}, p.12", f"{MEMBERS['2.3']}, p.5"]


class TestOneRoundNotFive:
    async def test_the_members_are_read_in_one_gathered_round(self, corpus):
        store = corpus(MEMBERS)

        await family_search()

        outline_calls = [call for call in store.calls if outline_file(call["filters"])]
        assert sorted(outline_file(call["filters"]) for call in outline_calls) == sorted(MEMBERS.values())
        assert all(call["top_k"] == rp._MAX_OUTLINE_CHUNKS for call in outline_calls)

    async def test_a_scope_passage_the_search_also_ranked_is_not_repeated(self, corpus):
        corpus(MEMBERS, ranked=[clause_chunk(MEMBERS["2"], "0", 1, "Vorbemerkungen", 2, content="Teil 2 gilt für …")])

        out = await family_search()

        assert citations(out).count(f"{MEMBERS['2']}, p.2") == 1


def _ranked_many() -> list[Chunk]:
    return [
        clause_chunk(MEMBERS["2"], f"3.{i}", 2, f"Abschnitt {i}", 10 + i, content=f"Passage {i} …")
        for i in range(1, 11)
    ]


class TestTheOverviewIsNotBuriedInRankedHits:
    async def test_no_ranked_passage_rides_beside_the_overview(self, corpus):
        corpus(MEMBERS, ranked=_ranked_many())

        out = await family_search()

        assert citations(out) == [f"{MEMBERS[number]}, p.2" for number in ("2", "2.1", "2.2", "2.3")]

    async def test_the_span_says_how_the_members_were_read(self, corpus, monkeypatch):
        store = corpus(MEMBERS, ranked=_ranked_many())
        span: dict = {}

        def _capture(*, tool_name, search_input, picks):
            span.update(search_input)

        monkeypatch.setattr("agent.observability.retrieval_trace.emit_retrieval_span", _capture)
        await family_search()
        assert span["family_read"] == "retrieve"

        async def _fetch(collection_name, filters, limit, order_by=None):
            return [chunk.model_copy(deep=True) for chunk in store.outlines.get(outline_file(filters), [])]

        store.fetch = _fetch
        span.clear()
        out = await family_search()
        assert span["family_read"] == "fetch"
        assert citations(out)[:4] == [f"{MEMBERS[number]}, p.2" for number in ("2", "2.1", "2.2", "2.3")]

    async def test_an_ordinary_search_keeps_its_full_budget(self, corpus):
        corpus(MEMBERS, ranked=_ranked_many())

        out = await family_search(query=TOPIC_QUERY)

        assert len(citations(out)) == 8


class TestAnOverviewQuestionIsNotJudged:
    async def test_the_requery_judge_never_runs_on_a_family_query(self, corpus, monkeypatch):
        corpus(MEMBERS)
        calls: list = []

        class _Judge:
            async def ainvoke(self, *args, **kwargs):
                calls.append(args)
                return SimpleNamespace(content='{"sufficient": false, "queries": ["andere Frage"]}')

        async def _resolve(_builder, _name):
            return _Judge()

        monkeypatch.setattr("agent.common.get_langchain_llm", _resolve)
        span: dict = {}

        def _capture(*, tool_name, search_input, picks):
            span.update(search_input)

        monkeypatch.setattr("agent.observability.retrieval_trace.emit_retrieval_span", _capture)
        async with knowledge_retrieval(search_config(requery_llm="judge"), MagicMock()) as info:
            out = await info.single_fn(info.input_schema(query=FAMILY_QUERY))

        assert calls == []
        assert "rewordings" not in out
        assert span["requery_skipped"] == "family"
        assert span["requery_fired"] is False

    @staticmethod
    def _judge(monkeypatch) -> list:
        calls: list = []

        class _Judge:
            async def ainvoke(self, *args, **kwargs):
                calls.append(args)
                return SimpleNamespace(content='{"sufficient": true, "queries": []}')

        async def _resolve(_builder, _name):
            return _Judge()

        monkeypatch.setattr("agent.common.get_langchain_llm", _resolve)
        return calls

    async def test_a_corpus_without_the_family_keeps_the_judge(self, corpus, monkeypatch):
        corpus({"3": "oib-rl_3_ausgabe_mai_2023.pdf"})
        calls = self._judge(monkeypatch)

        async with knowledge_retrieval(search_config(requery_llm="judge"), MagicMock()) as info:
            await info.single_fn(info.input_schema(query=FAMILY_QUERY))

        assert len(calls) == 1

    async def test_an_overview_that_failed_open_keeps_the_judge(self, corpus, monkeypatch):
        corpus(MEMBERS)
        TestAnOverviewThatFailsSaysSo._broken(monkeypatch)
        calls = self._judge(monkeypatch)

        async with knowledge_retrieval(search_config(requery_llm="judge"), MagicMock()) as info:
            await info.single_fn(info.input_schema(query=FAMILY_QUERY))

        assert len(calls) == 1


def test_a_member_title_is_the_stored_one_before_any_file_name_guess():
    from knowledge_layer.read_passage.family import _member_title

    assert _member_title("oib-rl-2-3-text-b0617800e09a.pdf", "OIB-Richtlinie 2.3, Ausgabe 2023") == (
        "OIB-Richtlinie 2.3, Ausgabe 2023"
    )
    assert _member_title("oib-rl_2.3_ausgabe_mai_2023.pdf") == "OIB-Richtlinie 2.3, Ausgabe Mai 2023"


class TestEveryHeadingOfEveryPartIsListed:
    async def test_four_parts_with_thirteen_points_each_lose_none_and_carry_no_preview(self, corpus):
        files = {
            f"{part}/{year}": f"oib-rl-{part.replace('.', '-')}-{year}-text-{i:012d}.pdf"
            for i, (part, year) in enumerate(
                (part, year) for part in ("2", "2.1", "2.2", "2.3") for year in ("2023", "2019")
            )
        }
        stored = {
            name: ("oib_guideline", f"OIB-Richtlinie {key.split('/')[0]}, Ausgabe {key.split('/')[1]}")
            for key, name in files.items()
        }
        store = corpus(files, stored=stored)
        for name in files.values():
            store.outlines[name] = [
                clause_chunk(name, str(n), 1, f"Titel {n}", 4, content=f"Vorschau {n}") for n in range(13)
            ]

        out = await family_search("OIB 2")

        assert out.count("\n> 12 Titel 12, p.4\n") == 4
        assert out.count("Punkte 0 to 12, the last on p.4:") == 4
        assert "more clauses not listed" not in out
        assert "— Vorschau" not in out


class TestAHollowPassageNeverLeadsTheRankedHits:
    async def test_a_breadcrumb_only_passage_follows_the_real_ones_and_is_still_returned(self, corpus):
        hollow = clause_chunk(
            MEMBERS["2.3"], "OIB-RICHTLINIEN › MAI 2023", 1, "", 1, content="OIB-RICHTLINIEN › MAI 2023"
        )
        corpus(MEMBERS, ranked=[hollow, *ranked_hits()])

        out = await family_search(TOPIC_QUERY)

        cited = citations(out)
        assert f"{MEMBERS['2.3']}, p.1" in cited
        assert cited.index(f"{MEMBERS['2.3']}, p.1") == len(cited) - 1


class TestACoverDrawingNeverLeadsTheRankedHits:
    async def test_a_drawing_follows_the_text_that_scores_as_well_and_is_still_returned(self, corpus):
        drawing = clause_chunk(MEMBERS["2.3"], "Zeichnung", 1, "", 1, content="[DRAWING] Logo")
        drawing.content_type = ContentType.DRAWING
        corpus(MEMBERS, ranked=[drawing, *ranked_hits()])

        out = await family_search(TOPIC_QUERY)

        cited = citations(out)
        assert f"{MEMBERS['2.3']}, p.1" in cited
        assert cited.index(f"{MEMBERS['2.3']}, p.1") == len(cited) - 1

    async def test_a_drawing_that_scores_clearly_higher_keeps_the_lead(self, corpus):
        drawing = clause_chunk(MEMBERS["2.3"], "Zeichnung", 1, "", 1, content="[DRAWING] Grundriss")
        drawing.content_type = ContentType.DRAWING
        drawing.score = 0.99
        corpus(MEMBERS, ranked=[drawing, *ranked_hits()])

        out = await family_search(TOPIC_QUERY)

        assert citations(out)[0] == f"{MEMBERS['2.3']}, p.1"
