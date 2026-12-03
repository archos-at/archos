from __future__ import annotations

from agent.drawings.sheet_diff import Change
from agent.drawings.sheet_diff import FigureChange
from agent.knowledge import revision_head


def _text(before: str, after: str, x: float, y: float) -> Change:
    span = (x, y, x + 2.0, y + 2.5)
    figure = FigureChange(kind="changed", before=before, after=after, at=(x, y), span=span)
    return Change(kind="changed", box=span, box_before=span, removed_mm=0.0, added_mm=0.0, figures=(figure,))


DATE = _text("15.10.2026", "20.11.2026", 300.0, 280.0)


class TestABareIndexLetter:
    def test_one_in_the_title_blocks_column_is_its_index(self):
        places = revision_head.split([DATE, _text("B", "C", 300.0, 262.0)])

        assert places.drawing == ()
        assert places.head is not None
        assert revision_head.words(places.head) == "Title block changed: index B → C"

    def test_an_axis_letter_far_from_the_title_block_stays_a_place_of_its_own(self):
        axis = _text("B", "C", 40.0, 20.0)

        places = revision_head.split([DATE, axis])

        assert places.drawing == (axis,)
        assert revision_head.words(places.head) == "Title block changed"

    def test_without_a_date_or_index_a_bare_letter_makes_no_title_block(self):
        letter = _text("B", "C", 300.0, 262.0)

        assert revision_head.split([letter]) == revision_head.Places((letter,), None)


def _one_side(text: str, x: float, y: float, *, newer: bool) -> FigureChange:
    span = (x - 4.0, y - 4.0, x + 4.0, y + 4.0)
    before, after = (None, text) if newer else (text, None)
    return FigureChange(kind="added" if newer else "removed", before=before, after=after, at=(x, y), span=span)


def _head(*figures: FigureChange) -> Change:
    box = (0.0, 0.0, 1.0, 1.0)
    return Change(kind="changed", box=box, box_before=box, removed_mm=0.0, added_mm=0.0, figures=figures)


class TestAnIndexInItsOwnCell:
    def test_the_letter_beside_its_label_is_the_newer_index(self):
        head = _head(
            _one_side("Rev. 2", 210.0, 782.0, newer=False),
            _one_side("Index:", 840.0, 735.0, newer=True),
            _one_side("C", 904.0, 735.0, newer=True),
            _one_side("EG", 904.0, 752.0, newer=True),
        )

        assert revision_head.words(head) == "Title block changed: index 2 → C"

    def test_a_letter_far_from_the_label_is_not_read_as_the_index(self):
        head = _head(
            _one_side("Rev. 2", 210.0, 782.0, newer=False),
            _one_side("Index:", 840.0, 735.0, newer=True),
            _one_side("C", 1100.0, 735.0, newer=True),
        )

        assert revision_head.words(head) == "Title block changed: index 2"
