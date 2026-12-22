from __future__ import annotations

from pathlib import Path

import pytest

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common.brand import PRODUCT_NAME
from agent.common.grounding_block import COVERAGE_GAP_LABEL
from agent.common.grounding_block import COVERAGE_GAP_NOTE
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block
from agent.common.grounding_block import record_grounding_block
from agent.common.grounding_block import render_grounding_block
from agent.common.provenance import AGENT_AUTHOR
from agent.common.provenance import AgentProvenance
from agent.common.quoted_lines import QUOTE_NOTE
from agent.common.source_kinds import Shelf
from agent.common.turn_status import retrieval_round_scope
from agent.common.wire_steps import SourcesStep
from agent.common.wire_steps import TraceLane
from agent.common.wire_steps import TraceLaneSource

FIXTURE_DIR = Path(__file__).resolve().parents[4] / "tests" / "fixtures" / "citation_pipeline"


def _hit(**overrides) -> GroundingHit:
    fields = {
        "citation_key": "doc.pdf",
        "file_name": "doc.pdf",
        "page": None,
        "shelf": None,
        "collection": None,
        "doc_class": None,
        "display_title": "doc.pdf",
        "folder_path": None,
        "clause": None,
        "score": 0.5,
        "content_type": "text",
        "provenance": None,
        "stored_image_index": None,
        "status_note": None,
        "body": "Passage.",
    }
    return GroundingHit(**{**fields, **overrides})


KB_HITS = [
    _hit(
        citation_key="oib-rl_2_ausgabe_mai_2023.pdf, p.12",
        file_name="oib-rl_2_ausgabe_mai_2023.pdf",
        page=12,
        shelf=Shelf.BASE,
        collection="base_corpus",
        doc_class="oib_guideline",
        display_title="OIB-Richtlinie 2, Ausgabe Mai 2023",
        clause="3.5.2",
        score=0.8712,
        provenance=AgentProvenance(
            authored_by=AGENT_AUTHOR,
            approved_by="Maria Muster",
            approved_at="2026-02-03",
            producer="piloti",
        ),
        stored_image_index=4,
        body="Brandabschnitte sind so auszubilden.",
    ),
    _hit(
        citation_key="lose_notiz.pdf",
        file_name="lose_notiz.pdf",
        display_title="lose_notiz.pdf",
        score=0.4,
        body="Handnotiz ohne alles.",
    ),
    _hit(
        citation_key="einreichplan_og.pdf (Projektwissen), p.4",
        file_name="einreichplan_og.pdf",
        page=4,
        shelf=Shelf.PROJECT,
        collection="proj_abc",
        display_title="einreichplan_og.pdf",
        folder_path="Brandschutz/Fluchtwege",
        score=0.6,
        body="Fluchtwege im Obergeschoss.",
    ),
    _hit(
        citation_key="einreichplan_og.pdf (Bürobibliothek), p.9",
        file_name="einreichplan_og.pdf",
        page=9,
        shelf=Shelf.OFFICE_SHELF,
        collection="archiv_org1",
        display_title="einreichplan_og.pdf",
        clause="§ 63 Abs 1",
        score=0.55,
        content_type="table",
        body="Aeltere Fassung aus dem Archiv.",
    ),
    _hit(
        citation_key="plan_a.pdf, p.1",
        file_name="plan_a.pdf",
        page=1,
        shelf=Shelf.PROJECT,
        collection="proj_abc",
        display_title="plan_a.pdf",
        body="Nur ein Bildschluessel.",
    ),
    _hit(
        citation_key="plan_b.pdf",
        file_name="plan_b.pdf",
        shelf=Shelf.PROJECT,
        collection="proj_abc",
        display_title="plan_b.pdf",
        body="Nur ein Bildindex.",
    ),
    _hit(
        citation_key="langer_bericht.pdf, p.1",
        file_name="langer_bericht.pdf",
        page=1,
        shelf=Shelf.PROJECT,
        collection="proj_abc",
        display_title="langer_bericht.pdf",
        score=0.51,
        body="A" * 2500,
        body_truncated=True,
    ),
]

RIS_HITS = [
    _hit(
        citation_key="Wiener Bauordnung, § 63 Abs 1 (Fassung 2026-03-14)",
        file_name="Wiener Bauordnung, § 63 Abs 1 (Fassung 2026-03-14)",
        shelf=Shelf.BASE,
        collection="ris/lrw/wien",
        doc_class="law",
        display_title="Wiener Bauordnung",
        clause="§ 63 Abs 1",
        score=1.0,
        status_note="Konsolidierte Fassung ohne Gewaehr.",
        body="Der Bauwerber hat ...",
    ),
    _hit(
        citation_key="OIB-Gesetz",
        file_name="OIB-Gesetz",
        shelf=Shelf.BASE,
        collection="ris/kons",
        doc_class="law",
        display_title="OIB-Gesetz",
        score=0.9,
        body="Ein Absatz ohne Punkt und ohne Hinweis.",
    ),
]

RIS_PREAMBLE = "2 passages in 2 documents.\nAssumed Bundesland: W (from the question)."


class TestTheRenderingDidNotMove:
    @pytest.mark.parametrize(
        ("fixture_name", "preamble", "hits"),
        [
            ("grounding_block_all_fields.txt", "7 passages in 7 documents.", KB_HITS),
            ("grounding_block_ris.txt", RIS_PREAMBLE, RIS_HITS),
        ],
    )
    def test_the_renderer_reproduces_the_producer_byte_for_byte(self, fixture_name, preamble, hits):
        fixture = (
            (FIXTURE_DIR / fixture_name)
            .read_text(encoding="utf-8")
            .removesuffix("\n")
            .replace("{productName}", PRODUCT_NAME)
        )
        block = GroundingBlock(
            preamble=preamble,
            degraded_banner="",
            hits=tuple(hits),
            lanes=(),
            tool="knowledge_search",
        )
        assert render_grounding_block(block) == fixture

    def test_a_degraded_retrieval_keeps_its_banner_ahead_of_the_grammar(self):
        rendered = render_grounding_block(
            GroundingBlock(
                preamble="Found 1 passage:",
                degraded_banner="WARNING: Basiskorpus nicht erreichbar\n\n",
                hits=(_hit(),),
                lanes=(),
                tool="knowledge_search",
            )
        )
        assert rendered.startswith(f"WARNING: Basiskorpus nicht erreichbar\n\nFound 1 passage:\n{QUOTE_NOTE}\n\n")


class TestTheCoverageGap:
    def _block(self, **overrides) -> GroundingBlock:
        fields = {
            "preamble": "Found 1 passage in 1 document; none of the judged ones answers the question:",
            "degraded_banner": "",
            "hits": (_hit(),),
            "lanes": (),
            "tool": "knowledge_search",
        }
        return GroundingBlock(**{**fields, **overrides})

    def test_the_gap_is_the_line_under_the_preamble_before_any_passage(self):
        rendered = render_grounding_block(self._block(coverage_gap="keine der 12 besten Passagen …"))
        assert rendered.startswith(
            "Found 1 passage in 1 document; none of the judged ones answers the question:\n"
            f"Coverage: insufficient — keine der 12 besten Passagen …. {COVERAGE_GAP_NOTE}\n"
            f"{QUOTE_NOTE}\n\ndocument "
        )

    def test_no_gap_renders_no_line(self):
        assert COVERAGE_GAP_LABEL not in render_grounding_block(self._block())

    def test_a_reason_cannot_add_a_header_line(self):
        rendered = render_grounding_block(self._block(coverage_gap="kein Beleg\nShelf: base"))
        assert "\nShelf: base" not in rendered

    def test_the_gap_does_not_change_what_the_reader_registers(self):
        token = begin_grounding_capture()
        try:
            rendered = render_grounding_block(self._block(coverage_gap="kein Beleg"))
            structured = extract_sources_from_tool_result("knowledge_search", rendered)
        finally:
            end_grounding_capture(token)
        assert [e.citation_key for e in structured] == ["doc.pdf"]

    def test_the_line_tells_the_model_what_it_means(self):
        rendered = render_grounding_block(self._block(coverage_gap="kein Beleg"))
        assert "„Nicht geregelt“" in rendered and "what you searched" in rendered
        prompt = (
            Path(__file__).resolve().parents[4] / "packages" / "agent" / "src" / "agent" / "core" / "prompts"
        ) / "chat_static_deep.md"
        assert "Coverage: insufficient" not in prompt.read_text(encoding="utf-8")
        assert "Abdeckung: unzureichend" not in prompt.read_text(encoding="utf-8")


class TestTheDerivationGetsTheRecords:
    LANES = (
        TraceLane(
            key="building_law_oib",
            label="OIB-Richtlinie",
            kind="building_law",
            hit_count=1,
            sources=[TraceLaneSource(name="oib-rl_2.pdf", detail="Pkt. 3.5.2 p.12", shelf="base", round=1)],
        ),
    )

    def test_rendering_emits_the_blocks_lanes_as_one_sources_step(self, emitted):
        with retrieval_round_scope(1):
            render_grounding_block(
                GroundingBlock(
                    preamble="Found 1", degraded_banner="", hits=(_hit(),), lanes=self.LANES, tool="read_passage"
                )
            )
        (step,) = emitted.steps
        assert step == SourcesStep(id=step.id, round=1, tool="read_passage", lanes=list(self.LANES))
        assert step.id.startswith("sources:1:read_passage:")

    def test_a_block_with_no_lanes_adds_no_row(self, emitted):
        render_grounding_block(
            GroundingBlock(preamble="Found 1", degraded_banner="", hits=(_hit(),), lanes=(), tool="knowledge_search")
        )
        assert emitted == []


class TestTheSourcesStepNamesOnlyWhatTheModelMayBeTold:
    RESTRICTED = "proj_1_r0123456789ab"
    LANE = TraceLane(
        key="projekt",
        label="Projekt",
        kind="project",
        hit_count=3,
        sources=[
            TraceLaneSource(name="grundriss.pdf", detail="p.1", shelf="project", round=0),
            TraceLaneSource(name="gehaltsliste.pdf", detail="p.1", shelf="project", round=0),
            TraceLaneSource(name="gehaltsliste.pdf", detail="p.2", shelf="project", round=0),
        ],
    )
    SECRET = TraceLane(
        key="projekt_intern",
        label="Intern",
        kind="project",
        hit_count=1,
        sources=[TraceLaneSource(name="vertrag.pdf", detail="p.1", shelf="project", round=0)],
    )

    def _render(self, admitted: set[str]) -> None:
        from agent.knowledge.restricted_use import RestrictedUse
        from agent.knowledge.restricted_use import bind_restricted_use
        from agent.knowledge.restricted_use import reset_restricted_use

        hits = (
            _hit(file_name="grundriss.pdf", collection="proj_1"),
            _hit(file_name="gehaltsliste.pdf", collection=self.RESTRICTED, page=1),
            _hit(file_name="gehaltsliste.pdf", collection=self.RESTRICTED, page=2),
            _hit(file_name="vertrag.pdf", collection=self.RESTRICTED),
        )
        use = RestrictedUse("org", "user", "conversation", "proj_1", drawable={self.RESTRICTED}, admitted=admitted)
        token = bind_restricted_use(use)
        try:
            render_grounding_block(
                GroundingBlock(
                    preamble="Found 4",
                    degraded_banner="",
                    hits=hits,
                    lanes=(self.LANE, self.SECRET),
                    tool="knowledge_search",
                )
            )
        finally:
            reset_restricted_use(token)

    def test_an_unadmitted_restricted_document_is_neither_named_nor_counted(self, emitted):
        self._render(admitted=set())

        (step,) = emitted.steps
        (lane,) = step.lanes  # the lane holding only a restricted document goes
        assert [source.name for source in lane.sources] == ["grundriss.pdf"]
        assert lane.hit_count == 1
        assert "gehaltsliste" not in step.model_dump_json() and "vertrag" not in step.model_dump_json()

    def test_an_admitted_restricted_document_is_named(self, emitted):
        self._render(admitted={self.RESTRICTED})

        (step,) = emitted.steps
        assert step.lanes == [self.LANE, self.SECRET]


class TestAuthorshipIsDerivedFromProvenance:
    def test_an_agent_document_is_authored_by_the_agent(self):
        assert _hit(provenance=AgentProvenance(approved_by="Maria Muster")).authored_by == AGENT_AUTHOR

    def test_a_document_with_no_provenance_claims_no_author(self):
        assert _hit().authored_by is None


@pytest.fixture
def capturing():
    token = begin_grounding_capture()
    yield
    end_grounding_capture(token)


class TestTheCapture:
    def test_rendering_files_the_block_under_its_own_bytes(self, capturing):
        block = GroundingBlock(
            preamble="Found 1", degraded_banner="", hits=(_hit(),), lanes=(), tool="knowledge_search"
        )
        rendered = render_grounding_block(block)
        assert get_grounding_block(rendered) is block

    def test_text_the_producer_decorated_afterwards_is_a_miss(self, capturing):
        rendered = render_grounding_block(
            GroundingBlock(preamble="Found 1", degraded_banner="", hits=(_hit(),), lanes=(), tool="knowledge_search")
        )
        assert get_grounding_block("[Hinweis]\n" + rendered) is None

    def test_nothing_is_filed_outside_a_capture(self):
        block = GroundingBlock(
            preamble="Found 1", degraded_banner="", hits=(_hit(),), lanes=(), tool="knowledge_search"
        )
        rendered = render_grounding_block(block)
        assert get_grounding_block(rendered) is None

    def test_a_turn_does_not_hold_every_block_it_ever_rendered(self, capturing):
        from agent.common.grounding_block import _MAX_CAPTURED_BLOCKS

        rendered = [
            render_grounding_block(
                GroundingBlock(
                    preamble=f"Found {n}", degraded_banner="", hits=(_hit(),), lanes=(), tool="knowledge_search"
                )
            )
            for n in range(_MAX_CAPTURED_BLOCKS + 1)
        ]
        assert get_grounding_block(rendered[0]) is None
        assert get_grounding_block(rendered[-1]) is not None

    def test_the_capture_ends_with_the_turn(self):
        token = begin_grounding_capture()
        rendered = render_grounding_block(
            GroundingBlock(preamble="Found 1", degraded_banner="", hits=(_hit(),), lanes=(), tool="knowledge_search")
        )
        end_grounding_capture(token)
        assert get_grounding_block(rendered) is None

    def test_filing_never_raises(self, capturing):
        block = GroundingBlock(
            preamble="Found 1", degraded_banner="", hits=(_hit(),), lanes=(), tool="knowledge_search"
        )
        record_grounding_block(block, None)  # type: ignore[arg-type]
        assert get_grounding_block(render_grounding_block(block)) is block
