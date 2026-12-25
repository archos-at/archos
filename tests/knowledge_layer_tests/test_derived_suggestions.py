from __future__ import annotations

import pytest
from knowledge_layer import revision_suggestions as revisions
from knowledge_layer.browse import file_rows
from knowledge_layer.browse.rows import revision_marks

from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import FileInfo
from agent.knowledge.schema import FileStatus
from agent_host.routes.documents import _attach_derived_suggestions
from agent_host.routes.documents import _merge_summaries


def _row(name, facts=None, **kwargs) -> AvailableDocument:
    return AvailableDocument(file_name=name, summary="Beschreibung.", revision_facts=facts, **kwargs)


B, C = "Grundriss_EG_Index_B.pdf", "Grundriss_EG_Index_C.pdf"


class TestByTheFileNames:
    def test_every_member_but_the_first_replaces_the_one_before_it(self):
        rows = [_row("Grundriss_EG_Index_A.pdf"), _row(B), _row(C)]

        derived = revisions.derive_suggestions(rows)

        assert set(derived) == {B, C}
        assert derived[B]["of"] == "Grundriss_EG_Index_A.pdf"
        assert derived[C] == {
            "of": B,
            "confidence": 0.9,
            "reason": "Index/Datum im Dateinamen: Index C nach Index B",
            "basis": "name",
        }

    def test_the_date_orders_drawings_without_an_index(self):
        rows = [_row(f"Statik_{day}.pdf", tags=["Detail"]) for day in ("2026-05-01", "2026-08-14")]
        derived = revisions.derive_suggestions(rows)
        assert derived["Statik_2026-08-14.pdf"]["of"] == "Statik_2026-05-01.pdf"
        assert derived["Statik_2026-08-14.pdf"]["reason"] == "Index/Datum im Dateinamen: 14.08.2026 nach 01.05.2026"

    def test_one_state_twice_or_two_formats_are_no_series(self):
        assert revisions.derive_suggestions([_row("a_Index_B.pdf"), _row("a_Index_B.PDF")]) == {}
        assert revisions.derive_suggestions([_row("a_Index_B.pdf"), _row("a_Index_C.dwg")]) == {}

    def test_a_pair_a_person_dismissed_is_skipped(self):
        dismissed = {"of": B, "confidence": 0.9, "reason": "x", "basis": "name", "dismissed": True}
        assert revisions.derive_suggestions([_row(B), _row(C, revision_suggestion=dismissed)]) == {}

    def test_a_dismissal_of_another_pair_does_not_block(self):
        elsewhere = {"of": "Anderes.pdf", "confidence": 0.9, "reason": "x", "basis": "name", "dismissed": True}
        derived = revisions.derive_suggestions([_row(B), _row(C, revision_suggestion=elsewhere)])
        assert derived[C]["of"] == B

    def test_a_stored_open_suggestion_speaks_for_the_file(self):
        stored = {"of": "Entwurf.pdf", "confidence": 0.8, "reason": "x", "basis": "content", "dismissed": False}
        assert revisions.derive_suggestions([_row(B), _row(C, revision_suggestion=stored)]) == {}

    def test_a_linked_pair_is_skipped(self):
        assert revisions.derive_suggestions([_row(B, superseded_by=C), _row(C, supersedes=[B])]) == {}

    def test_an_older_member_already_replaced_by_another_is_passed_over(self):
        rows = [
            _row("Grundriss_EG_Index_A.pdf"),
            _row(B, superseded_by="Sonst.pdf"),
            _row(C),
        ]
        assert revisions.derive_suggestions(rows)[C]["of"] == "Grundriss_EG_Index_A.pdf"

    def test_a_sheet_older_than_a_replaced_one_is_still_older(self):
        assert revisions.derive_suggestions([_row(B), _row(C, superseded_by="Neu.pdf")])[C]["of"] == B


class TestByTheTitleBlocks:
    def test_the_same_number_with_a_later_index_suggests_by_title_block_whatever_the_names(self):
        rows = [
            _row("Zeichnung 7.pdf", {"document_number": "A-101", "revision": "B"}),
            _row("Zeichnung 7 neu.pdf", {"document_number": "A 101", "revision": "C"}),
        ]

        derived = revisions.derive_suggestions(rows)

        assert list(derived) == ["Zeichnung 7 neu.pdf"]
        assert derived["Zeichnung 7 neu.pdf"]["basis"] == "title_block"
        assert derived["Zeichnung 7 neu.pdf"]["of"] == "Zeichnung 7.pdf"
        assert derived["Zeichnung 7 neu.pdf"]["confidence"] == 0.95
        assert "Index C statt B" in derived["Zeichnung 7 neu.pdf"]["reason"]

    def test_the_sheets_beat_the_names(self):
        rows = [
            _row(C, {"document_number": "A-101", "revision": "B"}),
            _row(B, {"document_number": "A-101", "revision": "C"}),
        ]
        derived = revisions.derive_suggestions(rows)
        assert list(derived) == [B] and derived[B]["of"] == C and derived[B]["basis"] == "title_block"

    def test_an_index_on_one_side_only_is_asked_with_its_doubt(self):
        rows = [
            _row("a.pdf", {"document_number": "A-101"}),
            _row("b.pdf", {"document_number": "A-101", "revision": "B"}),
        ]
        assert revisions.derive_suggestions(rows)["b.pdf"]["doubts"] == ["order"]

    def test_the_same_state_twice_is_a_copy(self):
        facts = {"document_number": "A-101", "revision": "B"}
        assert revisions.derive_suggestions([_row("a.pdf", facts), _row("b.pdf", facts)]) == {}

    def test_a_dismissed_or_linked_pair_is_skipped(self):
        older = {"document_number": "A-101", "revision": "B"}
        newer = {"document_number": "A-101", "revision": "C"}
        dismissed = {"of": "alt.pdf", "confidence": 0.9, "reason": "x", "basis": "title_block", "dismissed": True}
        assert (
            revisions.derive_suggestions(
                [_row("alt.pdf", older), _row("neu.pdf", newer, revision_suggestion=dismissed)]
            )
            == {}
        )
        assert (
            revisions.derive_suggestions([_row("alt.pdf", older, superseded_by="neu.pdf"), _row("neu.pdf", newer)])
            == {}
        )

    def test_a_namesake_in_another_folder_is_never_a_revision(self):
        rows = [
            _row("Plan.pdf", {"document_number": "A-101", "revision": "B"}, document_id="doc-eg"),
            _row("Plan.pdf", {"document_number": "A-101", "revision": "C"}, document_id="doc-og"),
        ]

        assert revisions.derive_suggestions(rows) == {}

    def test_it_covers_the_file_so_the_name_reading_does_not_speak_twice(self):
        rows = [
            _row(B, {"document_number": "A-101", "revision": "B"}),
            _row(C, {"document_number": "A-101", "revision": "C"}),
        ]
        assert revisions.derive_suggestions(rows)[C]["basis"] == "title_block"


def _file(name: str) -> FileInfo:
    return FileInfo(file_id=name, file_name=name, collection_name="proj_a", status=FileStatus.SUCCESS)


def _sheet(index, name=None, number="201", title="Dachdraufsicht", **kwargs) -> AvailableDocument:
    facts = {"document_number": number, "title": title, **({"revision": index} if index else {})}
    return _row(name or f"{number}_Dach_{index}.pdf", facts, **kwargs)


def _chain(rows) -> dict[str, tuple[str, tuple[str, ...]]]:
    return {pair.older.file_name: (pair.newer.file_name, pair.doubts) for pair in revisions.derive_successors(rows)}


class TestTheNextNewerOfEverySheet:
    def test_the_order_of_upload_does_not_matter(self):
        a, b, c = (_sheet(index, added_at=day) for index, day in (("A", "3"), ("B", "2"), ("C", "1")))
        expected = {"201_Dach_A.pdf": ("201_Dach_B.pdf", ()), "201_Dach_B.pdf": ("201_Dach_C.pdf", ())}
        for order in ([a, b, c], [c, a, b], [b, c, a]):
            assert _chain(order) == expected

    def test_a_chain_with_one_link_missing_still_names_the_open_one(self):
        b = _sheet("B", superseded_by="201_Dach_C.pdf")
        assert _chain([_sheet("A"), b, _sheet("C")]) == {"201_Dach_A.pdf": ("201_Dach_B.pdf", ())}
        a = _sheet("A", superseded_by="201_Dach_C.pdf")
        assert _chain([a, _sheet("B"), _sheet("C")]) == {"201_Dach_B.pdf": ("201_Dach_C.pdf", ())}

    def test_numbers_order_as_numbers(self):
        chain = _chain([_sheet("10"), _sheet("2"), _sheet("1")])
        assert chain == {"201_Dach_1.pdf": ("201_Dach_2.pdf", ()), "201_Dach_2.pdf": ("201_Dach_10.pdf", ())}

    def test_a_letter_and_a_number_have_no_order_unless_a_date_gives_one(self):
        chain = _chain([_sheet("B", added_at="1"), _sheet("2", added_at="2")])
        assert chain == {"201_Dach_B.pdf": ("201_Dach_2.pdf", ("order",))}
        dated = [_sheet("B"), _sheet("2")]
        dated[0].revision_facts["revision_date"], dated[1].revision_facts["revision_date"] = "2026-05-01", "2026-04-01"
        assert _chain(dated) == {"201_Dach_2.pdf": ("201_Dach_B.pdf", ())}

    def test_one_number_in_two_disciplines_is_a_doubt_not_a_revision(self):
        titled = [_sheet("A", "501_a.pdf", "501", "Grundriss EG"), _sheet("B", "501_b.pdf", "501", "Schalungsplan")]
        assert _chain(titled) == {"501_a.pdf": ("501_b.pdf", ("title",))}
        named = [_sheet("A", "Architektur_501.pdf", "501", "Decke"), _sheet("B", "Statik_501.pdf", "501", "Decke")]
        assert _chain(named) == {"Architektur_501.pdf": ("Statik_501.pdf", ("name",))}

    def test_another_building_and_another_number_are_doubts(self):
        here, there = {"place": {"address": "Beispielgasse 1"}}, {"place": {"address": "Musterweg 7"}}
        assert _chain([_sheet("A", dossier=here), _sheet("B", dossier=there)])["201_Dach_A.pdf"][1] == ("place",)
        rows = [_row(B, {"document_number": "A-101"}), _row(C, {"document_number": "A-102"})]
        assert _chain(rows) == {B: (C, ("number",))}

    def test_a_name_that_says_the_opposite_of_the_title_block_is_a_doubt(self):
        rows = [
            _row(C, {"document_number": "A-101", "revision": "B"}),
            _row(B, {"document_number": "A-101", "revision": "C"}),
        ]
        assert _chain(rows) == {C: (B, ("index",))}

    def test_what_a_person_said_outranks_what_was_read(self):
        a = _sheet("A")
        c = _sheet("C", superseded_by="201_Dach_A.pdf")
        assert _chain([a, c]) == {}
        refused = {"of": "201_Dach_A.pdf", "confidence": 0.9, "reason": "x", "basis": "name", "dismissed": True}
        assert _chain([a, _sheet("B", revision_suggestion=refused)]) == {}


MINUTES = [f"2026-01-{day}_Baubesprechung.pdf" for day in (10, 17, 24, 31)]


class TestADateAloneIsNoRevision:
    @pytest.mark.parametrize(
        ("names", "about"),
        [
            (MINUTES, {}),
            (MINUTES, {"tags": ["Sonstiges"], "facts": {"title": "Baubesprechung"}}),
            (["Rechnung_2026-01-10.pdf", "Rechnung_2026-02-10.pdf"], {"tags": ["Vertrag"]}),
            (["Foto_2026-01-10.jpg", "Foto_2026-01-17.jpg"], {"tags": ["Foto"]}),
            (["ÖNORM B 1600 2017-04-01.pdf", "ÖNORM B 1600 2023-08-01.pdf"], {"tags": ["Norm/Richtlinie"]}),
            (["EG_2026-01-10.pdf", "EG_2026-01-17.pdf"], {}),
        ],
        ids=["minutes", "read minutes", "invoices", "photos", "a norm", "plans not read yet"],
    )
    def test_says_nothing_of_what_is_not_known_to_be_a_drawing(self, names, about):
        rows = [_row(name, collection="p", **about) for name in names]
        assert revisions.derive_successors(rows) == []
        listed = file_rows(rows)
        assert [row.newer_read for row in listed] == [None] * len(names)
        assert revision_marks(listed) == ({}, {})

    @pytest.mark.parametrize(
        "about",
        [
            {"tags": ["Grundriss"]},
            {"dossier": {"document_type": "construction_drawing"}},
            {"facts": {"document_number": "A-101"}},
        ],
        ids=["by its kind", "by its document type", "by its title block"],
    )
    def test_orders_what_is_known_to_be_a_drawing(self, about):
        assert _chain([_row("EG_2026-01-10.pdf", **about), _row("EG_2026-01-17.pdf", **about)]) == {
            "EG_2026-01-10.pdf": ("EG_2026-01-17.pdf", ())
        }

    def test_waits_until_both_plans_are_read(self):
        assert _chain([_row("EG_2026-01-10.pdf", tags=["Grundriss"]), _row("EG_2026-01-17.pdf")]) == {}

    def test_an_index_in_the_name_stays_a_reason_for_every_kind(self):
        rows = [_row(f"Protokoll Rev {number} 2026-01-1{number}.pdf", tags=["Sonstiges"]) for number in (1, 2)]
        assert _chain(rows) == {rows[0].file_name: (rows[1].file_name, ())}

    def test_a_judgement_stored_of_two_minutes_is_not_repeated(self):
        judged = {"of": MINUTES[0], "confidence": 0.8, "reason": "x", "basis": "name", "dismissed": False}
        rows = [_row(MINUTES[0]), _row(MINUTES[1], revision_suggestion=judged)]
        files = [_file(row.file_name) for row in rows]
        _merge_summaries(files, rows)
        _attach_derived_suggestions(files, rows)
        assert [(file.revision_suggestion, file.newer_suggestion) for file in files] == [(None, None)] * 2

    def test_the_agent_is_told_nothing_of_a_newer_norm_even_by_an_index(self):
        rows = [_row(name, tags=["Norm/Richtlinie"]) for name in ("Richtlinie Index A.pdf", "Richtlinie Index B.pdf")]
        assert revisions.newer_reads(rows) == {}
        assert revisions.newer_reads([_row(row.file_name, shelf="base") for row in rows]) == {}


def test_the_agent_hears_of_the_newest_sheet_not_of_the_next_one():
    b, c = _sheet("B"), _sheet("C")
    assert {key: read.file_name for key, read in revisions.newer_reads([_sheet("A"), b, c]).items()} == {
        "201_Dach_A.pdf": "201_Dach_C.pdf",
        "201_Dach_B.pdf": "201_Dach_C.pdf",
    }
    confirmed = _sheet("B", superseded_by="201_Dach_C.pdf")
    assert revisions.newer_reads([_sheet("A"), confirmed, c])["201_Dach_A.pdf"].file_name == "201_Dach_C.pdf"


def test_a_large_collection_compares_states_not_every_pair_of_sheets(monkeypatch):
    compared = 0
    compare = revisions._compare_printed

    def counted(first, second):
        nonlocal compared
        compared += 1
        return compare(first, second)

    monkeypatch.setattr(revisions, "_compare_printed", counted)
    rows = [_sheet(str(number), f"{number}.pdf", "A-101") for number in range(1, 1000)]
    assert len(revisions.derive_successors(rows)) == 998
    assert compared < 5 * len(rows)


class TestInTheListing:
    def test_a_suggestion_stored_before_the_sheet_between_was_read_gives_way(self):
        early = {
            "of": "201_Dach_A.pdf",
            "confidence": 0.95,
            "reason": "x",
            "basis": "title_block",
            "dismissed": False,
        }
        rows = [_sheet("A"), _sheet("B"), _sheet("C", revision_suggestion=early)]
        files = [_file(row.file_name) for row in rows]
        _merge_summaries(files, rows)
        _attach_derived_suggestions(files, rows)
        assert files[2].revision_suggestion["of"] == "201_Dach_B.pdf"
        assert [file.newer_suggestion and file.newer_suggestion["by"] for file in files] == [
            "201_Dach_B.pdf",
            "201_Dach_C.pdf",
            None,
        ]

    def test_a_judged_suggestion_reaches_the_older_document_as_a_doubt(self):
        judged = {"of": "Bericht.pdf", "confidence": 0.8, "reason": "x", "basis": "content", "dismissed": False}
        rows = [_row("Bericht.pdf"), _row("Bericht neu.pdf", revision_suggestion=judged)]
        files = [_file(row.file_name) for row in rows]
        _merge_summaries(files, rows)
        _attach_derived_suggestions(files, rows)
        assert files[0].newer_suggestion["by"] == "Bericht neu.pdf"
        assert files[0].newer_suggestion["doubts"] == ["reading"]

    def test_a_file_without_a_stored_suggestion_gets_the_derived_one(self):
        files = [_file(B), _file(C)]

        rows = [_row(B), _row(C)]
        _merge_summaries(files, rows)
        _attach_derived_suggestions(files, rows)

        assert files[0].revision_suggestion is None
        assert files[1].revision_suggestion == {
            "of": B,
            "confidence": 0.9,
            "reason": "Index/Datum im Dateinamen: Index C nach Index B",
            "basis": "name",
        }

    def test_a_stored_suggestion_is_the_one_sent(self):
        stored = {"of": B, "confidence": 0.77, "reason": "Gespeichert.", "basis": "content", "dismissed": False}
        files = [_file(B), _file(C)]
        rows = [_row(B), _row(C, revision_suggestion=stored)]
        _merge_summaries(files, rows)
        _attach_derived_suggestions(files, rows)
        assert files[1].revision_suggestion["reason"] == "Gespeichert."


def test_a_suggestion_for_a_document_with_an_id_is_keyed_by_that_id():
    rows = [_row(B, document_id="doc-b"), _row(C, document_id="doc-c")]

    assert list(revisions.derive_suggestions(rows)) == ["doc-c"]


def test_a_derived_suggestion_names_the_older_document_by_id_beside_its_name():
    rows = [_row(B, document_id="doc-b"), _row(C, document_id="doc-c")]

    suggestion = revisions.derive_suggestions(rows)["doc-c"]

    assert (suggestion["of"], suggestion["of_id"]) == (B, "doc-b")


def test_an_older_document_without_an_id_is_named_alone():
    assert "of_id" not in revisions.derive_suggestions([_row(B), _row(C)])[C]


def test_a_refusal_by_id_keeps_the_older_namesake_out():
    refused = {"of": B, "of_id": "doc-b", "dismissed": True, "confidence": 0.9, "reason": "", "basis": "name"}
    rows = [_row(B, document_id="doc-b"), _row(C, document_id="doc-c", revision_suggestion=refused)]

    assert revisions.derive_suggestions(rows) == {}
