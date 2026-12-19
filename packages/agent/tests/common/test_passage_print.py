from __future__ import annotations

import json

import pytest
from agent_testing.passages import Passage
from agent_testing.passages import passages

from agent.common.door_calls import door_call
from agent.common.edition_bindings import EditionBindings
from agent.common.edition_notes import edition_note
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import SourceProject
from agent.common.grounding_block import render_grounding_block
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import door_editions
from agent.common.knowledge_context import get_turn_knowledge_context
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.passage_excerpts import TEXT_BUDGET_CHARS
from agent.common.passage_excerpts import printing_excerpts
from agent.common.passage_print import LAW_GOES_ON_NOTE
from agent.common.passage_print import LETTERING_NOTE
from agent.common.passage_print import OTHER_EDITION_NOTE
from agent.common.passage_print import PDF_PAGES_NOTE
from agent.common.passage_print import UNKNOWN_PLACE_NOTE
from agent.common.passage_print import UNMARKED_EDITION_NOTE
from agent.common.quoted_lines import QUOTE_NOTE
from agent.common.source_kinds import Shelf
from agent.common.source_records import SourceRegion
from agent.common.source_records import SourceVersion

EDITION = "OIB-Richtlinie 2, Ausgabe Mai 2023: binding in Wien (this project's site); also binding in Tirol"
TITLE = "OIB-Richtlinie 2, Ausgabe Mai 2023"


def _hit(page: int | None = 3, **overrides) -> GroundingHit:
    fields = {
        "citation_key": f"oib-rl_2.pdf, p.{page}",
        "file_name": "oib-rl_2.pdf",
        "page": page,
        "shelf": Shelf.BASE,
        "collection": "base_at",
        "doc_class": "oib_guideline",
        "display_title": TITLE,
        "folder_path": None,
        "clause": f"3.{page}",
        "score": 0.0,
        "content_type": "text",
        "provenance": None,
        "stored_image_index": None,
        "status_note": EDITION,
        "body": f"Text of page {page}.",
        "document_id": "doc-1",
    }
    return GroundingHit(**{**fields, **overrides})


def _other(page: int) -> GroundingHit:
    return _hit(page, display_title="OIB-Richtlinie 4", document_id="doc-2", file_name="oib-rl_4.pdf")


def _office(**overrides) -> GroundingHit:
    fields = {"shelf": Shelf.PROJECT, "collection": "proj_abc", "doc_class": None, "status_note": None, "clause": None}
    return _hit(**{**fields, "display_title": "Plan.pdf", "file_name": "Plan.pdf", **overrides})


def _text(*hits: GroundingHit, excerpts: int | None = None) -> str:
    with printing_excerpts(excerpts):
        return render_grounding_block(
            GroundingBlock(preamble="Found.", degraded_banner="", hits=hits, lanes=(), tool="knowledge_search")
        )


def _document_lines(text: str) -> list[str]:
    return [line for line in text.split("\n") if line.startswith("document ")]


class TestADocumentIsStatedOnce:
    def test_its_passages_stand_together_under_one_line_and_keep_their_rank(self):
        text = _text(_hit(3), _other(1), _hit(4))
        assert len(_document_lines(text)) == 2
        assert [(p.label, p.document_id, p.place) for p in passages(text)] == [
            ("1", "doc-1", "3.3, p.3"),
            ("2", "doc-2", "3.1, p.1"),
            ("3", "doc-1", "3.4, p.4"),
        ]

    def test_the_line_says_where_the_edition_binds_without_the_title_twice(self):
        (line,) = _document_lines(_text(_hit()))
        assert line == f'document doc-1 "{TITLE}", binding in Wien; also binding in Tirol'

    def test_the_site_stands_in_the_head_once(self):
        assert _text(_hit(3), _hit(4)).startswith(
            f"Found.\nPlace: Wien, this project's site.\n{QUOTE_NOTE}\n{PDF_PAGES_NOTE}\n\ndocument"
        )

    def test_a_guideline_without_a_curated_edition_says_so(self):
        assert UNMARKED_EDITION_NOTE in _document_lines(_text(_hit(status_note=None)))[0]

    def test_a_change_list_says_what_it_is_against_and_that_its_colour_marks_are_lost(self):
        editions = tuple(
            EditionBindings(edition_id=f"oib-rl-2-{year}", label=label, corpus_files=(name,))
            for year, label, name in (
                (2019, "Ausgabe April 2019", "oib-rl-2-brandschutz-2019.pdf"),
                (2023, "Ausgabe Mai 2023", "oib-rl_2_ausgabe_mai_2023.pdf"),
                (2015, "Ausgabe März 2015", "oib-rl-6-energieeinsparung-und-waermeschutz-2015.pdf"),
            )
        )
        title = "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"
        changes = _hit(
            status_note=None,
            doc_class="oib_amendment",
            file_name="aenderungen_oib-rl_2_ausgabe_mai_2023.pdf",
            display_title=title,
        )
        with door_editions(editions):
            (line,) = _document_lines(_text(changes))
        assert line == (
            f'document doc-1 "{title}", a change list against Ausgabe April 2019, not law; the PDF marks content '
            "changes in blue and editorial ones in green, and the marks are not in this text"
        )

    def test_a_change_list_without_the_edition_before_in_reach_still_says_what_it_is(self):
        changes = _hit(
            status_note=None, doc_class=None, file_name="aenderungen_oib-rl_2_leitfaden_ausgabe_mai_2023.pdf"
        )
        (line,) = _document_lines(_text(changes))
        assert "a change list against the edition before, not law;" in line
        assert UNMARKED_EDITION_NOTE not in line

    def test_a_second_change_list_refers_to_the_first_ones_status(self):
        names = ("aenderungen_oib-rl_3_ausgabe_mai_2023.pdf", "aenderungen_oib-rl_4_ausgabe_mai_2023.pdf")
        hits = [
            _hit(page, status_note=None, file_name=name, display_title=name, document_id=f"doc-{page}")
            for page, name in enumerate(names, 3)
        ]
        lines = _document_lines(_text(*hits))
        assert "a change list against the edition before" in lines[0]
        assert lines[1] == f'document doc-4 "{names[1]}", status as at [1]'

    def test_two_documents_with_one_title_stay_two(self):
        assert [p.document_id for p in passages(_text(_hit(3), _hit(3, document_id="doc-9"), _hit(4)))] == [
            "doc-1",
            "doc-9",
            "doc-1",
        ]

    def test_a_long_legal_note_is_printed_once_and_then_referred_to(self):
        note = "Legal status: konsolidierte Fassung, not legally binding. " + "x" * 300
        law = {"status_note": note, "document_id": None}
        text = _text(_hit(None, display_title="BO", **law), _hit(None, display_title="WGarG", **law))
        assert text.count("x" * 300) == 1
        assert "\nLegal status: as at [1]\n" in text

    def test_a_long_binding_status_is_printed_once_and_then_only_referred_to(self):
        status = "binding in Wien through WBTV since 2024-02-23; also binding in " + ", ".join(
            f"Land {number} through Verordnung {number} since 2025-0{number}-01" for number in range(1, 7)
        )
        texts = [_hit(None, display_title=f"OIB-Richtlinie {part}", status_note=status) for part in ("2", "2.1", "2.2")]
        text = _text(*texts)
        assert text.count(status) == 1
        assert text.count("\nstatus as at [1]\n") == 2

    def test_an_office_file_states_its_path_kind_version_and_project(self):
        project = SourceProject(id="p1", name="Haus A", status="active")
        version = SourceVersion(id="v-9", number=2)
        hit = _office(path="/project/Plan.pdf.md", doc_class="plan", version=version, project=project)
        (line,) = _document_lines(_text(hit))
        assert line == (
            'document doc-1 "Plan.pdf", path "/project/Plan.pdf.md", plan, version 2, project p1 "Haus A" (active)'
        )

    def test_a_mail_says_it_is_one_and_the_unsorted_class_says_nothing(self):
        (line,) = _document_lines(_text(_office(source_format="mail", doc_class="other")))
        assert line == 'document doc-1 "Plan.pdf", project file, mail'

    def test_only_a_restricted_collection_is_named(self):
        restricted = "proj_haus_r0123456789ab"
        assert "collection" not in _text(_office())
        assert f", collection {restricted}" in _text(_office(collection=restricted))


class TestThePlace:
    @pytest.mark.parametrize(
        ("fields", "place"),
        [
            ({"page_end": 5}, "3.3, pp.3–5"),
            ({"page_end": 3}, "3.3, p.3"),
            ({"page_end": 2}, "3.3, p.3"),
            ({"clause": "Tabelle 2a", "content_type": "table"}, "Tabelle 2a, p.3, table"),
            ({"clause": "§ 63 Abs 1", "page": None}, "§ 63 Abs 1"),
            ({"clause": "§ 63", "page": None}, "§ 63"),
            ({"clause": None, "page": None}, "whole text"),
            ({"clause": "Flucht, [2] und Rettung"}, '"Flucht, [2] und Rettung", p.3'),
        ],
    )
    def test_it_names_clause_page_and_kind(self, fields, place):
        assert passages(_text(_hit(**fields)))[0].place == place

    def test_a_region_is_numbers_beside_the_text_and_its_label_in_the_list(self):
        region = SourceRegion(box=(0.1, 0.2, 0.5, 0.6), label="Schnitt A-A")
        text = _text(_hit(3, regions=(region,)), _hit(4, regions=(region,)), excerpts=1)
        assert passages(text)[0].place == '3.3, p.3, region [0.1, 0.2, 0.4, 0.4] "Schnitt A-A"'
        assert passages(text)[1].place == '3.4 p.4 "Schnitt A-A"'


class TestTheRestIsListedByPlace:
    HITS = (_hit(3), _other(1), _hit(4), _other(2), _hit(5))

    def test_only_the_asked_hits_carry_text_and_every_hit_keeps_its_number(self):
        read = passages(_text(*self.HITS, excerpts=1))
        assert [(p.label, p.body is not None) for p in read] == [
            ("1", True),
            ("2", False),
            ("3", False),
            ("4", False),
            ("5", False),
        ]

    def test_a_document_with_text_says_also_and_one_without_says_at(self):
        text = _text(*self.HITS, excerpts=1) + "\n"
        assert "\nalso [3] 3.4 p.4, [5] 3.5 p.5\n" in text and "\nat [2] 3.1 p.1, [4] 3.2 p.2\n" in text

    def test_the_head_counts_them_and_no_call_leads_away_from_the_best_hit(self):
        text = _text(*self.HITS, excerpts=1)
        assert "\nText for 1, the rest by place (excerpts sets how many). " in text
        assert "call-operation" not in text

    def test_the_one_call_reads_the_best_hits_clause_on_and_names_where(self):
        hits = (_hit(3), _other(1), _hit(4, clause="3.3.1"), _hit(5, clause="3.3"))
        call = _text(*hits, excerpts=1).rsplit("\nRead [1] on from [3] 3.3.1 p.4: call-operation ", 1)[1]
        assert json.loads(call) == {"name": "passage-read", "input": {"document": "doc-1", "page": 4}}

    def test_with_no_text_the_call_opens_the_best_hit_by_its_place(self):
        call = _text(*self.HITS, excerpts=0).rsplit("\nText of [1] 3.3 p.3: call-operation ", 1)[1]
        assert json.loads(call) == {"name": "passage-read", "input": {"document": "doc-1", "page": 3}}

    def test_a_listed_drawing_gives_its_place_and_kind_without_its_caption(self):
        caption = SourceRegion(box=(0.1, 0.2, 0.5, 0.6), label="Abbildung 26: gemeinsame Fluchtwege bei Wohnungen")
        drawing = _hit(4, clause=None, content_type="drawing", regions=(caption,))
        table = _hit(5, clause=None, content_type="table", regions=(caption,))
        text = _text(_hit(3), drawing, table, excerpts=1)
        assert text.endswith(
            '\nalso [2] p.4 drawing, [3] p.5 table "Abbildung 26: gemeinsame Fluchtwege bei Wohnungen"'
        )

    def test_a_clause_that_leads_into_its_table_brings_the_table_with_text(self):
        lead = _hit(3, clause="7.1.4", body="7.1.4 Für Brandabschnitte von Ställen gilt")
        table = _hit(3, clause="7.1.4", content_type="table", body="| Fläche | 2.400 m² |")
        read = passages(_text(lead, table, _hit(5), excerpts=1))
        assert [(p.label, p.body is not None) for p in read] == [("1", True), ("2", True), ("3", False)]

    def test_the_pieces_before_a_lead_in_bring_it_and_its_table_with_text(self):
        start = _hit(3, clause="7.1.4", body="7.1.4 Für Ställe gelten die folgenden Bestimmungen.")
        lead = _hit(3, clause="7.1.4", body="Für die Größe der Brandabschnitte gilt")
        table = _hit(3, clause="7.1.4", content_type="table", body="| Fläche | 2.400 m² |")
        read = passages(_text(start, lead, table, _hit(5), excerpts=1))
        assert [p.body is not None for p in read] == [True, True, True, False]

    def test_a_clause_that_ends_its_sentence_brings_nothing(self):
        done = _hit(3, clause="7.1.4", body="7.1.4 Es gilt Tabelle 2.")
        table = _hit(3, clause="7.1.4", content_type="table", body="| Fläche | 2.400 m² |")
        assert [p.body is not None for p in passages(_text(done, table, excerpts=1))] == [True, False]

    def test_a_caller_that_asks_nothing_gets_every_text_and_no_call(self):
        text = _text(*self.HITS)
        assert all(p.body for p in passages(text)) and "call-operation" not in text

    def test_no_text_at_all_lists_everything(self):
        assert [p.body for p in passages(_text(*self.HITS, excerpts=0))] == [None] * 5

    def test_the_texts_share_a_budget_and_a_cut_one_says_so(self):
        longs = [
            "\n".join(f"Zeile {page}.{number} mit einem ganzen Satz." for number in range(3_000)) for page in (4, 5)
        ]
        text = _text(_hit(3), _hit(4, body=longs[0]), _hit(5, body=longs[1]))
        read = passages(text)
        assert read[0].body == "Text of page 3." and len(text) < TEXT_BUDGET_CHARS + 2_000
        assert all("(cut to fit: " in p.notes[0] for p in read[1:])
        assert all(p.body is not None and long.startswith(p.body) for p, long in zip(read[1:], longs, strict=True))


class TestTheText:
    def _only(self, **fields) -> Passage:
        return passages(_text(_hit(**fields)))[0]

    def test_a_heading_the_place_already_gives_is_left_out(self):
        head = "3 Brandabschnitte › 3.3\n\n"
        assert self._only(body=f"{head}Der Text.", repeated_head=len(head)).body == "Der Text."

    def test_a_passage_that_goes_on_names_the_call_that_reads_all_of_it(self):
        call = door_call("passage-read", document="doc-1", page=3)
        assert self._only(body_truncated=True).notes == (f"(the passage goes on, all of it: {call})",)

    def test_an_office_file_without_an_id_is_read_on_by_its_name(self):
        [passage] = passages(_text(_office(body_truncated=True, document_id=None)))
        call = door_call("passage-read", document="Plan.pdf", page=3)
        assert passage.notes == (f"(the passage goes on, all of it: {call})",)

    def test_a_law_passage_without_a_document_only_says_it_goes_on(self):
        assert self._only(body_truncated=True, document_id=None).notes == (LAW_GOES_ON_NOTE,)

    def test_a_heading_scanned_from_a_logo_is_left_out_of_the_place(self):
        text = _text(_hit(clause="Oia -Richtlinien › Begriffsbestimmungen"))
        assert '[1] "Begriffsbestimmungen", p.3' in text and "Oia" not in text

    def test_a_passage_without_text_says_so(self):
        assert "\n(no text)" in _text(_hit(body="\n\n"))

    def test_a_table_stays_a_table_line_by_line(self):
        table = "| GK | Wände |\n| --- | --- |\n| GK 1 | R 30 |\n\n| GK 2 | R 60 \\| REI 60 |"
        text = _text(_hit(body=table, content_type="table"))
        assert "> | GK | Wände |\n> | --- | --- |\n> | GK 1 | R 30 |\n>\n> | GK 2 | R 60 \\| REI 60 |" in text
        assert self._only(body=table, content_type="table").body == table

    def test_lettering_inside_a_figure_is_left_out_and_the_note_names_the_way_to_see_it(self):
        body = "\n".join(
            [
                "Der gemeinsame Fluchtweg darf höchstens 15 m lang sein, gemessen ab der Wohnungstüre.",
                "BE 1",
                "TOP 2",
                "Gang",
                "15 m",
                "x1",
                "Abbildung 25: gemeinsame Fluchtwege bei Wohnungen",
            ]
        )
        read = self._only(body=body)
        assert read.body is not None and "TOP 2" not in read.body and "Abbildung 25" in read.body
        assert read.notes == (LETTERING_NOTE,)


class TestThePlaceOfTheQuestion:
    @pytest.fixture
    def bound(self):
        before = get_turn_knowledge_context()
        yield set_turn_knowledge_context
        set_turn_knowledge_context(before)

    NOTE = "OIB-Richtlinie 2, Ausgabe Mai 2023: binding in Wien, Tirol"

    def test_without_a_place_the_head_says_why_no_edition_is_marked(self, bound):
        bound(KnowledgeContext(gate="site_unknown"))
        assert f"\n{UNKNOWN_PLACE_NOTE}\n" in _text(_hit(status_note=self.NOTE))

    def test_office_files_alone_say_nothing_of_editions(self, bound):
        bound(KnowledgeContext(gate="site_unknown"))
        assert UNKNOWN_PLACE_NOTE not in _text(_office())

    def test_with_a_place_the_head_does_not_claim_it_is_unknown(self, bound):
        use = EditionUse(work_id="w2", edition_id="e2", role="binding", via="adoption", designation="OIB")
        bound(KnowledgeContext(gate="full", site_places=("Wien",), uses=(use,)))
        assert UNKNOWN_PLACE_NOTE not in _text(_hit(status_note=self.NOTE))

    def test_a_land_named_in_the_question_is_the_place_and_another_edition_is_marked_as_lacking(self, bound):
        editions = (
            EditionBindings(edition_id="rl-2-2019", label="Ausgabe April 2019", corpus_files=("rl-2-2019.pdf",)),
            EditionBindings(edition_id="rl-2-2023", label="Ausgabe Mai 2023", corpus_files=("rl-2-2023.pdf",)),
        )
        use = EditionUse(
            work_id="rl-2", edition_id="rl-2-2019", role="binding", via="territory", edition_label="Ausgabe April 2019"
        )
        bound(
            KnowledgeContext(
                gate="full", site_places=("Steiermark",), site_basis="question", uses=(use,), editions=editions
            )
        )
        binding = _hit(3, status_note=edition_note("rl-2-2019", None, base=True), document_id="doc-2019")
        other = _hit(4, status_note=edition_note("rl-2-2023", None, base=True), document_id="doc-2023")
        text = _text(other, binding)
        assert text.startswith(f"Found.\nPlace: Steiermark, named in the question.\n{OTHER_EDITION_NOTE}\n")
        assert "not the edition that binds in Steiermark" in text

    def test_a_read_of_a_passage_found_for_a_named_land_reads_for_that_land(self, bound):
        use = EditionUse(work_id="w2", edition_id="e2", role="binding", via="adoption", designation="OIB")
        bound(KnowledgeContext(gate="full", site_places=("Steiermark",), site_basis="question", uses=(use,)))
        hit = _hit(status_note=edition_note("e2", None, base=True), document_id="doc-2", body_truncated=True)
        assert '{"document":"doc-2","page":3,"place":"Steiermark"}' in _text(hit)

    def test_a_read_at_the_project_s_own_place_names_no_place(self, bound):
        use = EditionUse(work_id="w2", edition_id="e2", role="binding", via="adoption", designation="OIB")
        bound(KnowledgeContext(gate="full", site_places=("Wien",), site_basis="project", uses=(use,)))
        hit = _hit(status_note=edition_note("e2", None, base=True), document_id="doc-2", body_truncated=True)
        assert '{"document":"doc-2","page":3}' in _text(hit)

    def test_a_truncated_table_s_call_and_a_change_list_s_call_carry_the_place(self, bound):
        use = EditionUse(work_id="w2", edition_id="e2", role="binding", via="adoption", designation="OIB")
        bound(KnowledgeContext(gate="full", site_places=("Steiermark",), site_basis="question", uses=(use,)))
        table = _hit(
            3,
            clause="Tabelle 2a",
            content_type="table",
            body_truncated=True,
            status_note=edition_note("e2", None, base=True),
            document_id="doc-2",
        )
        assert '{"document":"doc-2","clause":"Tabelle 2a","place":"Steiermark"}' in _text(table)
        changes = _hit(3, marked_against="Ausgabe April 2019", document_id="doc-2", status_note="")
        assert '{"document":"doc-2","changes":true,"place":"Steiermark"}' in _text(changes)

    def test_a_land_mentioned_without_asking_keeps_the_place_and_is_named(self, bound):
        use = EditionUse(work_id="w2", edition_id="e2", role="binding", via="adoption", designation="OIB")
        bound(
            KnowledgeContext(
                gate="full", site_places=("Wien",), site_basis="project", uses=(use,), places_mentioned=("Kärnten",)
            )
        )
        text = _text(_hit(status_note=edition_note("e2", None, base=True), document_id="doc-2"))
        assert "The query names Kärnten without asking about it alone as its place" in text
        assert '"place"' not in text

    def test_no_edition_of_another_place_prints_no_lacking_note(self, bound):
        use = EditionUse(work_id="w2", edition_id="e2", role="binding", via="adoption", designation="OIB")
        bound(KnowledgeContext(gate="full", site_places=("Wien",), site_basis="project", uses=(use,)))
        assert OTHER_EDITION_NOTE not in _text(_hit(status_note=edition_note("e2", None, base=True)))


def _long(name: str) -> str:
    return f"{name}: a line long enough that quoting it twice would cost the reader a whole sentence of attention."


def _of(document: str, page: int, *lines: str) -> GroundingHit:
    return _hit(page, document_id=document, file_name=f"{document}.pdf", body="\n".join(lines))


class TestALineQuotedBeforeIsNotQuotedAgain:
    SHARED = "\n".join(f"Shared line {number} that both passages carry word for word." for number in range(4))

    def test_a_run_already_quoted_names_the_passage_and_its_lines(self):
        text = _text(_of("doc-1", 3, "First.", self.SHARED), _of("doc-2", 4, self.SHARED, "Second."))
        assert text.count("Shared line 2") == 1
        assert "\n(as in [1], lines 2 to 5)\n> Second." in text

    def test_lines_apart_in_the_earlier_passage_stay_apart_and_in_their_order(self):
        first = _of("doc-1", 3, _long("A"), _long("X"), _long("B"))
        text = _text(first, _of("doc-2", 4, _long("A"), _long("B"), "New."))
        assert "\n(as in [1], line 1)\n(as in [1], line 3)\n> New." in text

    def test_a_passage_with_nothing_new_is_one_line(self):
        first = _of("doc-1", 3, _long("A"), _long("B"), _long("C"))
        second = _of("doc-2", 4, _long("D"), _long("E"))
        text = _text(first, second, _of("doc-3", 5, _long("A"), _long("B"), _long("E")))
        assert "\n(nothing new, word for word: [1] lines 1 to 2, then [2] line 2)" in text

    def test_a_reference_points_at_a_line_printed_there(self):
        first = _of("doc-1", 3, self.SHARED)
        second = _of("doc-2", 4, self.SHARED, _long("T"))
        text = _text(first, second, _of("doc-3", 5, _long("T"), "Third."))
        assert "\n(as in [2], line 1)\n> Third." in text

    def test_a_passage_of_the_same_document_is_quoted_whole(self):
        text = _text(_hit(3, body=f"First.\n{self.SHARED}"), _hit(4, body=f"{self.SHARED}\nSecond."))
        assert text.count("Shared line 2") == 2 and "as in [1]" not in text

    def test_a_short_repeat_is_quoted_again(self):
        text = _text(_of("doc-1", 3, "Same.", "First."), _of("doc-2", 4, "Same.", "Second."))
        assert text.count("Same.") == 2 and "as in [1]" not in text

    def test_a_long_status_another_document_stated_names_that_document(self):
        status = "binding in North through BTO since 2024-01-01; also binding in South through BTO, West through WTO"
        other = _hit(
            1, display_title="OIB-Richtlinie 4", document_id="doc-2", file_name="oib-rl_4.pdf", status_note=status
        )
        text = _text(_hit(3, status_note=status), other)
        first, second = _document_lines(text)
        assert status in first and second.endswith(", status as at [1]")


class TestPagesAreTheSheetsOfThePdf:
    def test_a_pdf_hit_says_its_page_is_the_pdf_page(self):
        assert f"\n{PDF_PAGES_NOTE}\n" in _text(_hit(5))

    def test_a_hit_from_another_format_says_nothing_of_pdf_pages(self):
        assert PDF_PAGES_NOTE not in _text(
            _hit(5, file_name="Baubeschreibung.docx", citation_key="Baubeschreibung.docx")
        )
