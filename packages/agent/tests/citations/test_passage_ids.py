from __future__ import annotations

import pytest

from agent.citations.entries import SourceEntry
from agent.citations.passage_ids import STRAY_NUMBER_REASON
from agent.citations.passage_ids import UNKNOWN_PASSAGE_REASON
from agent.citations.passage_ids import StreamedIds
from agent.citations.passage_ids import label_passages
from agent.citations.registry import SourceRegistry
from agent.citations.session import _registry_from_cached_entries
from agent.citations.verification import resolve_source_line
from agent.citations.verification import verify_citations
from agent.common.answer_markdown_stream import held_marker_tail
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.core.answer_pipeline import _cited_sources
from agent.observability.answer_scores import passage_id_scores

STAIRS = "Die lichte Durchgangshoehe von Treppen muss mindestens 2,10 m betragen."
RAILS = "Gelaender sind ab einer Absturzhoehe von 60 cm erforderlich."


def _passage(key: str, text: str, *, title: str | None = None, clause: str | None = None) -> SourceEntry:
    return SourceEntry(
        citation_key=key,
        title=title,
        chunk_text=text,
        clause=clause,
        collection="base_corpus",
        source_type="knowledge_layer",
        doc_class="law",
    )


def _two_passages_on_one_page() -> tuple[SourceRegistry, str, str]:
    registry = SourceRegistry()
    stairs = registry.add_passage(_passage("OIB-RL-4.pdf, p.12", STAIRS, clause="5.1"))
    rails = registry.add_passage(_passage("OIB-RL-4.pdf, p.12", RAILS, clause="5.2"))
    return registry, stairs, rails


def test_ids_are_unique_in_the_registry_and_a_passage_read_again_keeps_its_id():
    registry, stairs, rails = _two_passages_on_one_page()

    assert (stairs, rails) == ("S1", "S2")
    assert registry.add_passage(_passage("OIB-RL-4.pdf, p.12", STAIRS, clause="5.1")) == "S1"
    assert registry.add_passage(SourceEntry(url="https://ris.bka.gv.at/x", title="Bauordnung")) == "S3"
    (held,) = registry.all_sources()[:1]
    assert registry.passage("S1").held is registry.passage("S2").held is held, "one page, one registry entry"


def test_two_passages_on_one_page_bind_each_its_own_passage():
    registry, _, _ = _two_passages_on_one_page()

    verified = verify_citations("Treppen 2,10 m [S1]. Gelaender ab 60 cm [S2].", registry, check_locus=True)

    assert verified.verified_report.startswith("Treppen 2,10 m [1]. Gelaender ab 60 cm [2].")
    cited = _cited_sources(verified.valid_citations, registry)
    assert [(source.number, source.entry.chunk_text, source.entry.clause) for source in cited] == [
        (1, STAIRS, "5.1"),
        (2, RAILS, "5.2"),
    ]
    assert verified.bound == {1: "S1", 2: "S2"} and verified.cited_by_id


def test_two_editions_with_one_title_bind_by_id_where_the_title_line_cannot():
    registry = SourceRegistry()
    old = registry.add_passage(_passage("oib-rl-2-2019.pdf, p.5", "Fassung 2019.", title="OIB-Richtlinie 2"))
    new = registry.add_passage(_passage("oib-rl-2-2023.pdf, p.5", "Fassung 2023.", title="OIB-Richtlinie 2"))

    assert resolve_source_line("OIB-Richtlinie 2, S. 5", registry).reason is not None, "the title alone is ambiguous"
    verified = verify_citations(f"Es gilt die Fassung 2023 [{new}], nicht 2019.", registry)

    (source,) = _cited_sources(verified.valid_citations, registry)
    assert source.entry.citation_key == "oib-rl-2-2023.pdf, p.5" and old == "S1"
    assert "- [1] [KB] oib-rl-2-2023.pdf, p.5" in verified.verified_report


def test_an_id_in_a_sources_line_resolves_before_any_text_form():
    registry, _, rails = _two_passages_on_one_page()

    source = resolve_source_line(f"[{rails}] something the model wrote", registry)

    assert source.passage == rails and source.citation_key == "OIB-RL-4.pdf, p.12"


def test_an_unknown_id_and_a_stray_number_are_dropped_and_reported():
    registry, _, _ = _two_passages_on_one_page()

    verified = verify_citations("Treppen 2,10 m [S1] [S9]. Gelaender [3].\n\n**Quellen:**\n- [3] x.pdf", registry)

    assert verified.verified_report.startswith("Treppen 2,10 m [1]. Gelaender.")
    assert "x.pdf" not in verified.verified_report, "the model's own list is not read when it cites by id"
    assert verified.unknown_passage_ids == ["S9"]
    reasons = [(c["number"], c["reason"]) for c in verified.removed_citations]
    assert (None, UNKNOWN_PASSAGE_REASON) in reasons and (3, STRAY_NUMBER_REASON) in reasons
    form, unknown = passage_id_scores(verified.cited_by_id, 1, verified.unknown_passage_ids)
    assert (form.name, form.value) == ("citation-form", "passage_id")
    assert (unknown.name, unknown.value, unknown.comment) == ("citation-ids-unknown", 1.0, "S9")


def test_an_answer_with_only_unknown_ids_keeps_no_citation():
    verified = verify_citations("Treppen 2,10 m [S4].", SourceRegistry(), drop_unresolved=True)

    assert verified.verified_report == "Treppen 2,10 m."
    assert verified.unknown_passage_ids == ["S4"]


def test_an_answer_in_the_old_form_still_verifies():
    registry, _, _ = _two_passages_on_one_page()

    verified = verify_citations("Treppen 2,10 m [1].\n\n**Quellen:**\n- [1] OIB-RL-4.pdf, p.12", registry)

    assert [c["citation_key"] for c in verified.valid_citations] == ["OIB-RL-4.pdf, p.12"]
    assert not verified.cited_by_id and verified.bound == {}
    assert passage_id_scores(False, 1, [])[0].value == "written_list"


def test_numbers_follow_the_first_appearance_of_each_id():
    registry = SourceRegistry()
    for n in range(1, 4):
        registry.add_passage(_passage(f"doc{n}.pdf, p.1", f"Text {n}."))

    verified = verify_citations("Erst [S3], dann [S1, S3], zuletzt [S2][S3].", registry)

    body, _, listed = verified.verified_report.partition("\n\n")
    assert body == "Erst [1], dann [2][1], zuletzt [3][1]."
    assert listed.splitlines() == [
        "## Quellen",
        "- [1] [KB] doc3.pdf, p.1",
        "- [2] [KB] doc1.pdf, p.1",
        "- [3] [KB] doc2.pdf, p.1",
    ]


def test_an_english_answer_gets_an_english_heading():
    registry, _, _ = _two_passages_on_one_page()

    verified = verify_citations("The clear height of a stair must be at least 2.10 m [S1].", registry)

    assert "\n\n## Sources\n- [1] " in verified.verified_report


def test_a_quote_patch_pass_keeps_the_binding_of_the_first():
    registry, _, rails = _two_passages_on_one_page()
    first = verify_citations(f"Gelaender ab 60 cm [{rails}].", registry)

    again = verify_citations(first.verified_report, registry, bound=first.bound)

    (source,) = _cited_sources(again.valid_citations, registry)
    assert source.entry.chunk_text == RAILS


def test_a_rendered_result_is_labelled_by_id_in_place_of_its_per_call_number():
    hits = tuple(
        GroundingHit(
            citation_key="OIB-RL-4.pdf, p.12",
            file_name="OIB-RL-4.pdf",
            page=12,
            shelf="base",
            collection="base_corpus",
            doc_class="law",
            display_title="OIB-Richtlinie 4",
            folder_path=None,
            clause=clause,
            score=0.9,
            content_type="text",
            provenance=None,
            stored_image_index=None,
            status_note=None,
            body=body,
        )
        for clause, body in (("5.1", STAIRS), ("5.2", RAILS))
    )
    text = render_grounding_block(GroundingBlock(preamble="", degraded_banner="", hits=hits, lanes=(), tool="k"))
    entries = [_passage("OIB-RL-4.pdf, p.12", body) for body in (STAIRS, RAILS)]

    labelled = label_passages(text, list(zip(entries, ["S4", "S5"], strict=True)))

    assert "\n[1] " not in labelled
    assert labelled.index("\n[S4] 5.1, p.12\n") < labelled.index(STAIRS) < labelled.index("\n[S5] 5.2, p.12\n")


def test_a_web_result_is_labelled_before_its_record_and_anything_else_gets_a_footer():
    web = '<Document href="https://example.org/a">\n<title>\nA\n</title>\nText\n</Document>'
    entry = SourceEntry(url="https://example.org/a", title="A")

    assert label_passages(web, [(entry, "S2")]).startswith('[S2]\n<Document href="https://example.org/a">')
    assert label_passages("free text", [(entry, "S2")]).endswith("Cite by id: [S2] https://example.org/a\n")


def test_the_ids_survive_the_registry_cache():
    import dataclasses

    registry, _, _ = _two_passages_on_one_page()
    passages = [{"id": p.id, "entry": dataclasses.asdict(p.entry)} for p in registry.passages()]
    cached = [*(dataclasses.asdict(entry) for entry in registry._all), {"passages": passages}]

    restored = _registry_from_cached_entries(cached)

    assert restored.passage("S2").entry.chunk_text == RAILS
    assert restored.add_passage(_passage("other.pdf, p.1", "Neu.")) == "S3"


def test_a_streamed_id_is_numbered_as_the_settle_will_and_a_partial_one_is_held():
    registry, _, _ = _two_passages_on_one_page()
    streamed = StreamedIds(registry)

    assert streamed("Treppen [S2], Gelaender [S9] und [S1]") == "Treppen [1], Gelaender und [2]"
    assert streamed(" wieder [S2].") == " wieder [1]."
    assert held_marker_tail("Treppen [S1") == 3 and held_marker_tail("Treppen [S1, S") == 6


@pytest.mark.parametrize(
    ("written", "numbered"),
    [
        ("[S1–S3]", "[1][2][3]"),
        ("[S1-S3, S1]", "[1][2][3]"),
        ("[S1, Seite 3]", "[1]"),
        ("[S2, S. 14]", "[1]"),
        ("[S1 und S2]", "[1][2]"),
        ("[^S1]", "[1]"),
        ("[S1-S900]", "[1]"),
    ],
)
def test_every_way_a_model_writes_ids_reaches_the_reader_as_numbers(written, numbered):
    registry, _, _ = _two_passages_on_one_page()
    registry.add_passage(_passage("OIB-RL-4.pdf, p.13", "Handlauf ab 85 cm."))

    verified = verify_citations(f"Treppen 2,10 m {written}.", registry)

    assert verified.verified_report.startswith(f"Treppen 2,10 m {numbered}.")
    assert StreamedIds(registry)(f"Treppen 2,10 m {written}.") == f"Treppen 2,10 m {numbered}."


def test_text_below_a_written_source_list_stays_in_the_answer():
    registry, _, _ = _two_passages_on_one_page()

    text = (
        "Treppen 2,10 m [S1].\n\n## Referenzen\n\nDrei Schulen.\n\n"
        "## Quellen\n- [S1] OIB\n\n## Offen\n\nDie Breite fehlt."
    )
    report = verify_citations(text, registry).verified_report

    assert "## Referenzen\n\nDrei Schulen." in report and "## Offen\n\nDie Breite fehlt." in report
    assert "- [S1] OIB" not in report
