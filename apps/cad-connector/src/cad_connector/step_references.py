import re
from collections.abc import Callable, Mapping
from typing import Any

from cad_connector.step_schema import REFERENCE, is_reference
from cad_connector.wire import CallFailed

PART = re.compile(r"\.?([^.\[\]]+)|\[(\d+)\]")
Found = Callable[[int, str], Any]


def referred_to(value: Any) -> set[int]:
    """The steps whose answers a value names, by their places in the change, counted from 0."""
    if is_reference(value):
        return {value[REFERENCE]["commandIndex"]}
    inner = value.values() if isinstance(value, dict) else value if isinstance(value, list) else ()
    return {number for one in inner for number in referred_to(one)}


def with_references(value: Any, found: Found) -> Any:
    if is_reference(value):
        return found(value[REFERENCE]["commandIndex"], value[REFERENCE]["path"])
    if isinstance(value, dict):
        return {name: with_references(one, found) for name, one in value.items()}
    return [with_references(one, found) for one in value] if isinstance(value, list) else value


def refuse_wrong_references(said: str, number: int, value: Any) -> None:
    if is_reference(value):
        given = value[REFERENCE]
        fits = isinstance(given, dict) and set(given) == {"commandIndex", "path"} and isinstance(given["path"], str)
        if not fits or type(given["commandIndex"]) is not int or not 0 <= given["commandIndex"] < number:
            raise CallFailed(
                "invalid",
                f"{said}: resultOf takes {{commandIndex, path}}, where commandIndex is an earlier step counted from 0.",
            )
        return
    for one in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        refuse_wrong_references(said, number, one)


def at_path(answers: Mapping[int, dict], number: int, path: str) -> Any:
    found: Any = answers[number]
    for name, place in PART.findall(path):
        try:
            found = found[int(place)] if place else found[name]
        except (LookupError, TypeError) as error:
            raise CallFailed(
                "invalid", f"The answer of step {number + 1} has no {path}. It has {', '.join(answers[number])}."
            ) from error
    return found
