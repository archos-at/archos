from __future__ import annotations

import io

import pytest
from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
from openpyxl import Workbook

from agent.drawings import room_match
from agent.drawings import room_schedule
from agent.drawings.room_schedule import RawTable
from agent.drawings.room_stamps import plan_rooms
from agent.drawings.room_stamps import read_stamp
from agent.knowledge.room_schedule_files import PlanFile
from agent.knowledge.room_schedule_files import ScheduleFile
from agent.knowledge.room_schedule_files import compare_files

STAMPS = [
    (100, 700, ["1.01", "Büro", "NF 12,40 m²", "Boden: Parkett"]),
    (300, 700, ["1.02 Besprechung", "24,00 m²", "Boden: Linoleum"]),
    (500, 700, ["1.03", "Abst.", "4,52 m²"]),
    (700, 700, ["1.04", "WC D", "3,10 m²", "Fliesen"]),
    (100, 400, ["1.05", "Flur"]),
    (300, 400, ["1.06", "Teeküche", "8,00 m²"]),
    (500, 400, ["Lager", "6,20 m²"]),
]

SCHEDULE = [
    ["Raumbuch Bürohaus", "", "", ""],
    ["Raum-Nr.", "Raumbezeichnung", "NF [m²]", "Bodenbelag"],
    ["1.01", "Büro", "12,42", "Parkett"],
    ["1-02", "Besprechungsraum", "24,00", "Parkett"],
    ["1.03", "Abstellraum", "4,50", ""],
    ["1.04", "WC Damen", "3,40", "Fliesen"],
    ["1.05", "Flur", "18,00", "Estrich"],
    ["1.07", "Archiv", "11,00", ""],
    ["", "Lager", "6,20", ""],
    ["Summe", "", "87,52", ""],
]


def _plan_page(stamps=STAMPS) -> SheetPage:
    page = SheetPage()
    for x, y, lines in stamps:
        for index, line in enumerate(lines):
            page.text(x, y - 10 * index, line, size=8)
    return page


def _xlsx(rows) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    for row in rows:
        sheet.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _by_number(result: dict) -> dict:
    return {pair["row"]["number"] or pair["row"]["name"]: pair for pair in result["rooms"]}


class TestStamps:
    def test_a_stamp_reads_number_name_area_and_finish(self):
        parts = read_stamp(["1.01", "Büro", "NF 12,40 m²", "Boden: Parkett"])

        assert (parts.number, parts.name, parts.area, parts.finish) == ("1.01", "Büro", 12.4, "Parkett")

    def test_number_and_name_on_one_line_either_way(self):
        assert (read_stamp(["1.02 Besprechung"]).number, read_stamp(["1.02 Besprechung"]).name) == (
            "1.02",
            "Besprechung",
        )
        assert (read_stamp(["Küche 0.12"]).number, read_stamp(["Küche 0.12"]).name) == ("0.12", "Küche")

    def test_heights_and_levels_are_neither_name_nor_number(self):
        parts = read_stamp(["Wohnen", "LH 2,60", "±0,00", "U: 14,20 m", "24,50 m²"])

        assert (parts.number, parts.name, parts.area) == (None, "Wohnen", 24.5)

    def test_stamps_on_a_sheet_carry_page_and_place(self):
        rooms = plan_rooms(sheet_of(_plan_page()), page=2, source="plan")

        first = next(room for room in rooms if room.number == "1.01")
        assert first.page == 2 and first.source == "plan"
        assert 0 < first.box[0] < 0.2 and first.box[2] > 0 and first.lines[0] == "1.01"
        assert next(room for room in rooms if room.number == "1.05").area is None


class TestHeader:
    @pytest.mark.parametrize(
        ("titles", "expected"),
        [
            (["Raum-Nr.", "Bezeichnung", "Fläche m²", "Boden"], {"number": 0, "name": 1, "area": 2, "finish": 3}),
            (["Room No.", "Room name", "Area", "Floor finish"], {"number": 0, "name": 1, "area": 2, "finish": 3}),
            (["Raum", "Nutzung", "NGF"], {"number": 0, "name": 1, "area": 2}),
            (["Nr", "Raum", "Soll-Fläche", "NF Ist"], {"number": 0, "name": 1, "area": 3}),
        ],
    )
    def test_columns_are_found_by_their_titles(self, titles, expected):
        header = room_schedule.find_header(RawTable(None, ((1, ("Projekt", "")), (2, tuple(titles)))))

        assert header is not None and header.row == 2 and header.columns == expected

    def test_a_bare_room_column_holding_names_is_the_name(self):
        table = RawTable(None, ((1, ("Raum", "Fläche")), (2, ("Büro", "12,00")), (3, ("Flur", "8,00"))))
        header = room_schedule.find_header(table)
        rows = room_schedule.schedule_rows(table, header)

        assert [(row.number, row.name, row.area) for row in rows] == [(None, "Büro", 12.0), (None, "Flur", 8.0)]

    def test_no_header_is_none(self):
        assert room_schedule.find_header(RawTable(None, ((1, ("a", "b")), (2, ("1", "2"))))) is None


class TestMatching:
    @pytest.mark.parametrize(("one", "two"), [("1.04", "1-04"), ("1.04", "1.4"), ("01.04", "1 04"), ("E.04", "E04")])
    def test_room_numbers_compare_by_their_parts(self, one, two):
        assert room_match.number_key(one) == room_match.number_key(two)

    def test_different_numbers_differ(self):
        assert room_match.number_key("1.04") != room_match.number_key("1.40")

    @pytest.mark.parametrize(
        ("one", "two"),
        [("Abst.", "Abstellraum"), ("WC D", "WC Damen"), ("büro", "BÜRO"), ("Besprechung", "Besprechungsraum")],
    )
    def test_names_tolerate_case_and_abbreviations(self, one, two):
        assert room_match.same_text(one, two)

    def test_other_names_differ(self):
        assert not room_match.same_text("Büro 1", "Büro 2")
        assert not room_match.same_text("Flur", "Küche")

    def test_area_tolerance_is_half_a_percent_or_five_hundredths(self):
        assert room_match.area_tolerance(4.0) == pytest.approx(0.05)
        assert room_match.area_tolerance(100.0) == pytest.approx(0.5)


class TestCompareFiles:
    @pytest.fixture
    def result(self) -> dict:
        plan = PlanFile("plan-1", build_sheet_pdf([_plan_page()]))
        return compare_files([plan], ScheduleFile("list-1", "Raumbuch.xlsx", _xlsx(SCHEDULE)))

    def test_counts(self, result):
        assert result["counts"] == {
            "matches": 3,
            "differs": 2,
            "undecided": 1,
            "only_in_plan": 1,
            "only_in_schedule": 1,
        }

    def test_each_matched_room_says_per_column(self, result):
        rooms = _by_number(result)

        assert rooms["1.01"]["status"] == "matches" and rooms["1.01"]["checks"]["area"] == "matches"
        assert rooms["1-02"]["checks"]["finish"] == "differs" and rooms["1-02"]["checks"]["name"] == "matches"
        assert rooms["1.04"]["checks"]["area"] == "differs" and rooms["1.04"]["area_difference"] == pytest.approx(-0.3)
        assert rooms["1.03"]["status"] == "matches"
        assert rooms["Lager"]["matched_by"] == "name"

    def test_a_stamp_without_area_is_undecided(self, result):
        flur = _by_number(result)["1.05"]

        assert flur["status"] == "undecided" and flur["checks"]["area"] == "undecided"
        assert flur["plan"]["area"] is None

    def test_rooms_on_one_side_only(self, result):
        assert [room["number"] for room in result["only_in_plan"]] == ["1.06"]
        assert [row["number"] for row in result["only_in_schedule"]] == ["1.07"]
        assert result["only_in_schedule"][0]["row"] == 8

    def test_the_columns_compared_are_named(self, result):
        assert result["columns"] == {
            "number": "Raum-Nr.",
            "name": "Raumbezeichnung",
            "area": "NF [m²]",
            "finish": "Bodenbelag",
        }
        assert result["tolerance"] == {"share": 0.005, "floor_m2": 0.05}

    def test_a_csv_with_semicolons_reads_like_the_sheet(self):
        text = "\n".join(";".join(row) for row in SCHEDULE).encode("cp1252")
        plan = PlanFile("plan-1", build_sheet_pdf([_plan_page()]))

        result = compare_files([plan], ScheduleFile("list-1", "raumbuch.csv", text))

        assert result["counts"]["differs"] == 2 and result["counts"]["matches"] == 3

    def test_a_table_printed_in_a_pdf_reads_like_the_sheet(self):
        page = SheetPage()
        for line, row in enumerate(SCHEDULE[1:]):
            for column, cell in enumerate(row):
                if cell:
                    page.text(80 + 140 * column, 780 - 14 * line, cell, size=8)
        plan = PlanFile("plan-1", build_sheet_pdf([_plan_page()]))

        result = compare_files([plan], ScheduleFile("list-1", "raumbuch.pdf", build_sheet_pdf([page])))

        assert result["counts"]["differs"] == 2 and result["only_in_schedule"][0]["page"] == 1

    def test_what_could_not_be_read_is_named(self):
        unprinted = _plan_page([(100, 700, ("1.01", "Büro")), (300, 700, ("1.02", "Flur"))])
        plan = PlanFile("plan-1", build_sheet_pdf([_plan_page(), SheetPage(), unprinted]), pages=(1, 2, 3, 9))

        result = compare_files([plan], ScheduleFile("list-1", "liste.xlsx", _xlsx([["a", "b"], ["1", "2"]])))

        reasons = {(entry["source"], entry["page"], entry["reason"]) for entry in result["unread"]}
        assert ("plan-1", 2, "no_stamps") in reasons and ("plan-1", 9, "page_missing") in reasons
        assert ("plan-1", 3, "no_printed_areas") in reasons and ("plan-1", 3, "no_stamps") not in reasons
        assert ("list-1", None, "no_header") in reasons
        assert result["rooms"] == [] and result["only_in_plan"] == []

    def test_a_number_twice_in_the_list_is_named_not_guessed(self):
        rows = [*SCHEDULE[:3], ["1.01", "Büro", "12,40", "Parkett"]]
        plan = PlanFile("plan-1", build_sheet_pdf([_plan_page()]))

        result = compare_files([plan], ScheduleFile("list-1", "r.xlsx", _xlsx(rows)))

        assert [item["number"] for item in result["ambiguous"]] == ["1.01"]
        assert len(result["ambiguous"][0]["rows"]) == 2
