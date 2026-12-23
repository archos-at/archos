from cad_connector.model_copy import APPLIED_SECONDS, CALM_SECONDS, ModelCopy, Moment
from cad_connector.model_sharing import PIECE_BYTES, Outbox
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


def test_the_first_copy_is_worth_a_state_once_everything_is_read():
    copy = ModelCopy()
    copy.list_all(rows(A="Wall", B="Wall"))
    copy.keep(piece("A"))
    copy.stands_on("frame")
    assert (copy.hash, copy.moment(LONG_CALM)) == (None, None)
    copy.keep(piece("B"))
    assert copy.moment(0) == Moment("opened")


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


def test_saving_is_a_moment_only_when_something_changed_since_the_last_state():
    copy = settled(piece("A"))
    copy.note_saved(1.0)
    copy.note_saved(2.0)
    copy.touch(["A"], now=100)
    read(copy, A=piece("A", name="new"))
    assert copy.moment(101) is None
    copy.note_saved(3.0)
    assert copy.moment(101) == Moment("saved")


def test_an_applied_change_gives_its_title_to_what_it_changed_and_not_to_later_work():
    copy = settled(piece("A"))
    copy.note_applied("Fenster in der Südwand", ["A"], now=100)
    read(copy, A=piece("A", name="new"))
    assert copy.moment(101) == Moment("change", "Fenster in der Südwand")
    assert copy.moment(101 + APPLIED_SECONDS) == Moment("calm")
    copy.was_told(copy.hash)
    copy.touch(["A"], now=110)
    read(copy, A=piece("A", name="newer"))
    assert copy.moment(111) is None


def test_what_meets_a_changed_element_is_read_again_where_it_was_and_where_it_is_now():
    copy = settled(
        piece("DOOR", "Door", 0),
        piece("OLD", at=1),
        piece("NEW", at=21),
        piece("FAR", at=50),
        piece("CHAIR", "Object", 0),
    )
    copy.touch(["DOOR"], now=0)
    copy.keep(piece("DOOR", "Door", 20))
    assert {*copy.to_read} == {"OLD", "NEW"}
    copy.keep(piece("OLD", at=1.5))
    assert {*copy.to_read} == {"NEW"}
    copy.keep(piece("NEW", at=21))
    copy.remove(["NEW"], now=0)
    assert {*copy.to_read} == {"DOOR"}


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


def test_what_the_project_no_longer_has_is_read_and_sent_again():
    copy = settled(piece("A"), piece("B", at=30))
    copy.read_again([copy.known["B"].hash])
    assert [*copy.to_read] == ["B"]


def test_an_element_too_large_to_send_goes_without_its_shape():
    huge = piece("A")
    huge["bodies"][0]["points"] = [1_000_000_000] * (PIECE_BYTES // 10)
    outbox = Outbox()
    assert outbox.put(huge)["bodies"] == []
    assert sum(map(len, outbox.pieces.values())) < 1000


def test_a_slice_holds_one_kind_so_that_a_slow_one_never_rides_on_a_quick_one():
    copy = ModelCopy()
    copy.list_all(rows(BEAM="Beam", OTHER="Beam", HILL="Mesh"))
    assert (copy.next_kind, copy.next_to_read(40)) == ("Beam", ["BEAM", "OTHER"])
    copy.remove(["BEAM", "OTHER"], 1)
    assert (copy.next_kind, copy.next_to_read(40)) == ("Mesh", ["HILL"])
    copy.touch(["NEW"], 2)
    assert copy.next_to_read(40) == ["NEW"]


def test_what_changes_while_it_is_being_read_is_read_once_more():
    copy = settled(piece("A"), piece("B", at=30))
    copy.touch(["A", "B"], now=1)
    assert copy.next_to_read(40) == ["A", "B"]
    copy.touch(["b"], now=2)
    assert copy.being_read == {"A"}
    assert copy.next_to_read(40) == ["B", "A"]
    assert copy.being_read == {"A", "B"}
