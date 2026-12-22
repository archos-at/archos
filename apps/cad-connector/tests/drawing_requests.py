from change_requests import change

REWRITE_LABELS, PLACE_LABELS = "elements_modify_labels", "elements_create_labels"
REWRITE_DIMENSIONS = "elements_modify_associative_dimensions"
PLACE_DIMENSIONS = "elements_create_associative_dimensions"
RENAME = "navigator_rename_navigator_item"


NOTE = "Was hier in der Zeichnung geschieht."


def one_step(command: str, params: dict) -> dict:
    return change(steps=({"command": command, "params": params, "note": NOTE},))


def rewriting(*labels: tuple[str, str]) -> dict:
    items = [{"elementId": {"guid": guid}, "text": text} for guid, text in labels]
    return one_step(REWRITE_LABELS, {"labelsWithDetails": items})


def placing(*parents: str, **given) -> dict:
    items = [{"parentElementId": {"guid": guid}, **given} for guid in parents]
    return one_step(PLACE_LABELS, {"labelsData": items})


def placing_each(*parents: str, **given) -> dict:
    return change(steps=tuple(step for one in parents for step in placing(one, **given)["steps"]))


def texting(guid: str, **text) -> dict:
    items = [{"elementId": {"guid": guid}, "witnessPointTexts": [text]}]
    return one_step(REWRITE_DIMENSIONS, {"dimensionsWithDetails": items})


def measuring(*points: tuple[float, str | None], floor: int = 0) -> dict:
    witness = [{"coordinate": {"x": x, "y": 0}} | ({"elementId": {"guid": guid}} if guid else {}) for x, guid in points]
    place = {"referencePoint": {"x": 0, "y": -2}, "direction": {"x": 1, "y": 0}, "floorIndex": floor}
    return one_step(PLACE_DIMENSIONS, {"dimensionsData": [{**place, "witnessPoints": witness}]})


def renaming(*layouts: tuple[str, dict], note: str = NOTE) -> dict:
    named = [{"navigatorItemId": {"guid": guid}, **names} for guid, names in layouts]
    return change(steps=tuple({"command": RENAME, "params": one, "note": note} for one in named))
