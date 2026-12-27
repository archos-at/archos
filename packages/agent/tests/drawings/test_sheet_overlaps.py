from __future__ import annotations

from agent_testing.sheets import sheet_of
from knowledge_layer_testing.sheet_fixtures import SheetPage

from agent.drawings import sheet_overlaps


def _section() -> SheetPage:
    page = SheetPage()
    page.text(100, 700, "OK Liftüberfahrt", size=8)
    page.text(100, 690, "+15,54", size=8)
    page.text(100.5, 689.5, "+15,32", size=8)
    page.text(400, 700, "OK Attika", size=8)
    page.text(400, 690, "+15,32", size=8)
    page.text(600, 500, "Wohnen", size=8)
    return page


def test_two_labels_printed_on_one_spot_are_reported_though_they_read_as_one() -> None:
    sheet = sheet_of(_section())

    struck = sheet_overlaps.overstruck(sheet, sheet.figures)

    assert [(figure.text.startswith("+15,5"), glyphs) for figure, glyphs in struck] == [(True, 2)]


def test_two_labels_overlapping_by_half_a_line_are_reported() -> None:
    page = SheetPage()
    page.text(100, 700, "OK Dach", size=8)
    page.text(104, 697, "Schachtkopf", size=8)

    found = sheet_overlaps.overlaps(sheet_of(page).figures)

    assert [{hit.first.text, hit.second.text} for hit in found] == [{"OK Dach", "Schachtkopf"}]


def test_a_label_stacked_under_another_is_no_overlap() -> None:
    page = SheetPage()
    for line, text in enumerate(["Wohnen", "24,50 m²", "FB01"]):
        page.text(300, 600 - 9 * line, text, size=8)

    assert sheet_overlaps.overlaps(sheet_of(page).figures) == []


def test_the_listing_names_both_texts_and_where_they_lie() -> None:
    sheet = sheet_of(_section())

    listing = sheet_overlaps.text_overlaps(sheet)

    assert len(listing.quoted) == 1
    assert "read as one" in listing.quoted[0]
    assert "x=0.09" in listing.quoted[0]


def test_a_page_without_overlaps_says_how_many_it_checked() -> None:
    page = SheetPage()
    page.text(100, 700, "Wohnen", size=8)
    page.text(400, 700, "Bad", size=8)

    listing = sheet_overlaps.text_overlaps(sheet_of(page))

    assert listing.head[0].startswith("No two printed figures overlap (2 checked)")
