from __future__ import annotations

from pathlib import Path

import pytest
from knowledge_layer.ingest import office_extractors

openpyxl = pytest.importorskip("openpyxl")


def _room_schedule(path: Path) -> Path:
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = "Raumbuch EG"
    sheet.append(["Raumbuch Wohnhaus – Erdgeschoss"])
    sheet.append([])
    sheet.append(["Raum-Nr.", "Bezeichnung", "NF m²"])
    sheet.append(["0.01", "Wohnen", 30.69])
    sheet.append(["0.02", "Küche", 18.5])
    sheet.append([])
    sheet.append(["0.03", "Schlafen", 20.98])
    workbook.save(path)
    return path


def _text(path: Path) -> str:
    [(_title, text, _extra)] = office_extractors._extract_xlsx(str(path))
    return text


class TestASheetNamesEachRowAsTheSpreadsheetNumbersIt:
    def test_each_row_carries_its_spreadsheet_row_number(self, tmp_path: Path) -> None:
        text = _text(_room_schedule(tmp_path / "Raumbuch.xlsx"))

        assert "| 5 | 0.02 | Küche | 18.5 |" in text
        assert "| 7 | 0.03 | Schlafen | 20.98 |" in text

    def test_a_title_above_the_table_is_no_header_and_no_row(self, tmp_path: Path) -> None:
        text = _text(_room_schedule(tmp_path / "Raumbuch.xlsx"))

        assert "| Row | Raum-Nr. | Bezeichnung | NF m² |" in text
        assert "Raumbuch Wohnhaus – Erdgeschoss\n\n| Row |" in text
        assert text.startswith("Tabellenblatt „Raumbuch EG“, Zeilen 4-7")

    def test_a_sheet_that_starts_with_its_header_keeps_it(self, tmp_path: Path) -> None:
        workbook = openpyxl.Workbook()
        workbook.active.append(["Nr.", "Raum"])
        workbook.active.append(["1", "Bad"])
        workbook.save(tmp_path / "plain.xlsx")

        text = _text(tmp_path / "plain.xlsx")

        assert "| Row | Nr. | Raum |\n|---|---|---|\n| 2 | 1 | Bad |" in text
