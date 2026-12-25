from change_requests import change

REWRITE_LABELS, PLACE_LABELS = "elements_modify_labels", "elements_create_labels"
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


def renaming(*layouts: tuple[str, dict], note: str = NOTE) -> dict:
    named = [{"navigatorItemId": {"guid": guid}, **names} for guid, names in layouts]
    return change(steps=tuple({"command": RENAME, "params": one, "note": note} for one in named))
