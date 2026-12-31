import json

from cad_connector.calls import never_too_large
from cad_connector.wire import RESULT_BYTES, Applied

ROWS = [{"guid": f"{at}", "after": "x" * 1000} for at in range(1000)]
TRAIL = {"name": "ARCHOS: Türen", "before": {}, "after": {}}


def answer(changes: int = 0, also: int = 0, trail: int = 0) -> dict:
    applied = Applied(changes=[], verified=1, unverified=0, undo_name="ARCHOS: Türen", take_back="whole", stays=[])
    marks = {f"{at}": "x" * 1000 for at in range(trail * 1000)}
    return applied.model_dump(by_alias=True) | {
        "changes": ROWS * changes,
        "alsoChanged": ROWS * also,
        "trail": TRAIL | {"before": marks},
    }


def size(found: dict) -> int:
    return len(json.dumps(found, ensure_ascii=False).encode())


def test_an_answer_that_fits_is_sent_whole():
    whole = answer(changes=1)
    assert never_too_large(whole, "Türen") == whole


def test_what_the_workspace_has_from_the_preview_goes_first_and_the_way_back_stays():
    whole = answer(changes=1, trail=1)
    found = never_too_large(whole, "Türen")
    assert size(whole) > RESULT_BYTES >= size(found)
    assert found == whole | {"changes": []}


def test_what_changed_besides_goes_before_the_way_back():
    found = never_too_large(answer(changes=1, also=2, trail=1), "Türen")
    assert (found["changes"], found["alsoChanged"], len(found["trail"]["before"])) == ([], [], 1000)


def test_a_way_back_that_is_too_long_itself_is_not_promised():
    found = never_too_large(answer(changes=1, trail=3), "Türen")
    assert size(found) <= RESULT_BYTES
    assert ("trail" in found, found["takeBack"], found["stays"], found["verified"]) == (False, "not", ["Türen"], 1)
