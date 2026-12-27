import pytest

from agent.common.answer_dialect import validate_dialect
from agent.common.answer_places import MAX_ANSWER_PLACES
from agent.common.answer_places import AnswerPlace
from agent.common.answer_places import answer_places
from agent.common.answer_places import read_place


def test_a_box_is_its_page_and_its_shares():
    place = read_place("A", "page=2 x=0.412 y=0.22 w=0.05 h=0.04")
    assert place == AnswerPlace("A", 2, region=(0.412, 0.22, 0.05, 0.04))


def test_a_point_has_no_size_and_a_named_document_keeps_its_name():
    place = read_place("b", 'page=1 x=0.43 y=0.24 doc="Schnitt A-A.pdf"')
    assert place == AnswerPlace("B", 1, point=(0.43, 0.24), document="Schnitt A-A.pdf")


@pytest.mark.parametrize(
    ("label", "written"),
    [
        ("AB", "page=1 x=0.1 y=0.1"),
        ("1", "page=1 x=0.1 y=0.1"),
        ("A", "x=0.1 y=0.1"),
        ("A", "page=0 x=0.1 y=0.1"),
        ("A", "page=1 x=1.2 y=0.1"),
        ("A", "page=1 x=0.9 y=0.1 w=0.2 h=0.1"),
        ("A", "page=1 x=0.1 y=0.1 w=0 h=0.1"),
        ("A", "page=1 x=0.1 y=0.1 w=0.1"),
        ("A", "page=1 x=nan y=0.1"),
        ("A", None),
    ],
)
def test_what_names_no_place_on_a_page_is_no_place(label, written):
    assert read_place(label, written) is None


def test_the_places_are_read_in_the_order_written_and_a_letter_keeps_its_first_place():
    text = (
        "Die Tür :place[A]{page=2 x=0.1 y=0.2 w=0.05 h=0.1} ist T30, die zweite :place[B]{page=2 x=0.6 y=0.2} "
        "nicht. Bei :place[A] fehlt der Schließer; :place[A]{page=3 x=0.5 y=0.5} zählt nicht."
    )
    places = answer_places(text)
    assert [(place.letter, place.page) for place in places] == [("A", 2), ("B", 2)]
    assert places[0].region == (0.1, 0.2, 0.05, 0.1) and places[1].point == (0.6, 0.2)


def test_a_place_in_code_is_quoted_not_named():
    text = (
        "```\n:place[A]{page=1 x=0.1 y=0.1}\n```\nSo: `:place[B]{page=1 x=0.2 y=0.2}` und :place[C]{page=1 x=0.3 y=0.3}"
    )
    assert [place.letter for place in answer_places(text)] == ["C"]


def test_an_answer_names_at_most_twelve_places():
    letters = "ABCDEFGHIJKLMNOP"
    text = " ".join(f":place[{letter}]{{page=1 x=0.{index:02d} y=0.5}}" for index, letter in enumerate(letters))
    assert len(answer_places(text)) == MAX_ANSWER_PLACES


class TestTheDialectKeepsOnlyNamedPlaces:
    def test_a_place_and_its_mention_again_stay_as_written(self):
        text = "Die Tür :place[A]{page=2 x=0.1 y=0.2 w=0.05 h=0.1} ist T30; :place[A] hat keinen Schließer."
        result = validate_dialect(text, "direct")
        assert result.text == text and result.repairs == []

    def test_a_letter_with_no_place_is_left_as_its_letter(self):
        result = validate_dialect("Siehe :place[C] und :place[D]{page=1 x=3 y=0.1}.", "direct")
        assert result.text == "Siehe C und D."
        assert [repair["repair"] for repair in result.repairs] == ["place_unread", "place_unread"]


def test_a_place_that_carries_its_name_reads_like_one_without():
    named = answer_places('the door to flat 2 :place[A]{name="door to flat 2" page=2 x=0.43 y=0.24}')
    assert named == answer_places("the door to flat 2 :place[A]{page=2 x=0.43 y=0.24}")
