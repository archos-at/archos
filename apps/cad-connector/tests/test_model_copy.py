from cad_connector.model_copy import CALM_SECONDS, AppliedChange, ModelCopy, Moment
from cad_connector.wire import ElementRow

LONG_CALM = 10_000.0


def piece(guid: str, kind: str = "Wall", at: float = 0, name: str = "") -> dict:
    corner = round(at * 10_000)
    points = [corner, 0, 0, corner + 10_000, 0, 0, corner + 10_000, 3_000, 30_000]
    body = {"points": points, "faces": [{"surface": 0, "rings": [[0, 1, 2]]}]}
    return {"guid": guid, "type": kind, "story": 0, "elementId": name, "surfaces": ["S"], "bodies": [body]}


def rows(**kinds: str) -> list[ElementRow]:
    return [ElementRow(guid=guid, type=kind, element_id=None, story=0) for guid, kind in kinds.items()]


def read(copy: ModelCopy, **pieces: dict) -> None:
    for guid in [*copy.to_read]:
        copy.keep(pieces[guid])


def settled(*pieces: dict) -> ModelCopy:
    copy = ModelCopy()
    copy.list_all(rows(**{one["guid"]: one["type"] for one in pieces}))
    read(copy, **{one["guid"]: one for one in pieces})
    copy.stands_on("frame")
    copy.was_told(copy.hash)
    return copy


def test_furniture_is_read_last_and_what_is_no_part_of_a_building_never():
    copy = ModelCopy()
    copy.list_all(rows(CHAIR="Object", ROOM="Zone", TEXT="Text", WALL="Wall"))
    assert [*copy.to_read] == ["WALL", "ROOM", "CHAIR"]


def test_a_change_waits_for_a_calm_while_and_one_taken_back_is_none():
    copy = settled(piece("A"))
    copy.touch(["a"], now=100)
    assert copy.hash is None
    read(copy, A=piece("A", name="new"))
    assert copy.moment(100 + CALM_SECONDS - 1) is None
    assert copy.moment(100 + CALM_SECONDS) == Moment("calm")
    copy.touch(["A"], now=300)
    read(copy, A=piece("A"))
    assert copy.moment(LONG_CALM) is None


def test_a_change_names_the_state_it_leads_to_and_taken_back_no_later_one():
    copy = settled(piece("A"))
    copy.note_applied("Türen EG", ["A"], now=0)
    assert copy.moment(1) is None
    read(copy, A=piece("A", name="new"))
    assert copy.moment(2) == Moment("change", "Türen EG")
    read_back = piece("A")
    copy.touch(["A"], now=3)
    read(copy, A=read_back)
    assert copy.moment(4) is None
    copy.stands_on("frame", after=copy.applied)
    assert copy.moment(4) is None
    copy.touch(["A"], now=5)
    read(copy, A=piece("A", name="the person's own"))
    assert copy.moment(6) is None
    assert copy.moment(5 + CALM_SECONDS) == Moment("calm")


def test_a_change_no_element_shows_yet_keeps_its_name_until_the_colours_were_read():
    copy = settled(piece("A"))
    copy.note_applied("Neue Oberfläche", [], now=0)
    assert copy.moment(1) is None
    copy.stands_on("another colour", noticed_at=2)
    assert copy.moment(3) == Moment("change", "Neue Oberfläche")


def test_a_change_refused_in_its_elements_keeps_its_name_for_what_only_the_frame_shows():
    copy = settled(piece("A"))
    copy.note_applied("Norden", ["A"], now=0)
    read(copy, A=piece("A"))
    assert (copy.moment(1), copy.awaits_frame) == (None, True)
    copy.stands_on("another north", noticed_at=2, after=copy.applied)
    assert copy.moment(3) == Moment("change", "Norden")


def test_a_change_neither_elements_nor_frame_show_lends_its_name_to_nothing_later():
    copy = settled(piece("A"))
    copy.note_applied("Klassifikation", [], now=0)
    copy.stands_on("frame", after=AppliedChange("read before it", 0))
    assert copy.awaits_frame
    copy.stands_on("frame", after=copy.applied)
    assert copy.moment(1) is None
    copy.touch(["A"], now=2)
    read(copy, A=piece("A", name="the person's own"))
    assert copy.moment(3) is None


def test_after_losing_track_everything_is_read_again_and_the_same_model_is_no_news():
    copy = settled(piece("A"), piece("GONE", at=30))
    copy.start_over()
    assert copy.hash is None
    copy.list_all(rows(A="Wall"))
    read(copy, A=piece("A"))
    assert copy.elements.keys() == {"A"}
    copy = settled(piece("A"))
    copy.start_over()
    copy.list_all(rows(A="Wall"))
    read(copy, A=piece("A"))
    assert not copy.has_news


def test_what_changes_while_it_is_being_read_is_read_once_more():
    copy = settled(piece("A"), piece("B", at=30))
    copy.touch(["A", "B"], now=1)
    assert copy.next_to_read(40) == ["A", "B"]
    copy.touch(["b"], now=2)
    assert copy.being_read == {"A"}
    assert copy.next_to_read(40) == ["B", "A"]
    assert copy.being_read == {"A", "B"}


def test_a_layer_hidden_for_a_moment_is_no_news_and_one_left_hidden_is():
    copy = settled(piece("A"))
    copy.stands_on("a layer is hidden", noticed_at=500)
    assert copy.moment(500 + CALM_SECONDS - 1) is None
    assert copy.moment(500 + CALM_SECONDS) == Moment("calm")
    copy.stands_on("frame", noticed_at=700)
    assert copy.moment(LONG_CALM) is None
