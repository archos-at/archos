import re
from collections.abc import Iterable, Mapping
from typing import Any

from cad_connector.created_elements import TYPES
from cad_connector.element_pieces import BUILT, FURNISHED
from cad_connector.wire import CallFailed

FOR_ONE_KIND = re.compile(r"^(?P<verb>Modify|Recreate)(?P<elements>\w+)$")
CHANGED_BY_EITHER = frozenset({"Door", "Window"})


def kinds_taken(title: str) -> frozenset[str]:
    """The kinds of element a command is for, by its name; none where it is for any kind or for no element."""
    found = FOR_ONE_KIND.match(title)
    if found is None:
        return frozenset()
    kind = TYPES.get(found["elements"], found["elements"].removesuffix("s"))
    if kind not in (*BUILT, *FURNISHED):
        return frozenset()
    return CHANGED_BY_EITHER if found["verb"] == "Modify" and kind in CHANGED_BY_EITHER else frozenset({kind})


def refuse_other_kinds(said: str, title: str, named: Iterable[tuple[str, str]]) -> None:
    """Archicad refuses most of these only in the real run, and writes into the wrong fields of others unasked."""
    taken = kinds_taken(title)
    others = [f"{kind} {label}" for kind, label in named if taken and kind not in taken]
    if others:
        raise CallFailed("invalid", f"{said} is for {' and '.join(sorted(taken))}, not for {', '.join(others[:5])}.")


def refuse_naming_nothing(said: str, params: Mapping[str, Any]) -> None:
    if params and all(one == [] for one in params.values()):
        raise CallFailed("invalid", f"{said}: {', '.join(params)} is empty, so the step does nothing. Leave it out.")
