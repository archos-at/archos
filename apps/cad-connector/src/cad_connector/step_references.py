import re
from collections.abc import Callable, Iterator, Mapping, Sequence
from typing import Any

from cad_connector.command_answers import answer_paths, answers_at
from cad_connector.command_policy import command_policy
from cad_connector.step_schema import REFERENCE, is_reference
from cad_connector.wire import CallFailed, Step

PART = re.compile(r"\.?([^.\[\]]+)|\[(\d+)\]")
ANSWERS_NAMED = 20
Found = Callable[[int, str], Any]


def referred_to(value: Any) -> set[int]:
    """The steps whose answers a value names, by their places in the change, counted from 0."""
    return {one["commandIndex"] for one in _references(value)}


def with_references(value: Any, found: Found) -> Any:
    if is_reference(value):
        return found(value[REFERENCE]["commandIndex"], value[REFERENCE]["path"])
    if isinstance(value, dict):
        return {name: with_references(one, found) for name, one in value.items()}
    return [with_references(one, found) for one in value] if isinstance(value, list) else value


def refuse_wrong_references(steps: Sequence[Step]) -> None:
    for number, step in enumerate(steps):
        for given in _references(step.params):
            said = f"Step {number + 1}, {step.command}"
            fits = isinstance(given, dict) and set(given) == {"commandIndex", "path"} and isinstance(given["path"], str)
            if not fits or type(given["commandIndex"]) is not int or not 0 <= given["commandIndex"] < number:
                raise CallFailed(
                    "invalid",
                    f"{said}: resultOf takes {{commandIndex, path}}, where commandIndex is an earlier step counted "
                    "from 0.",
                )
            _refuse_unanswered(said, given["commandIndex"], steps[given["commandIndex"]].command, given["path"])


def _references(value: Any) -> Iterator[Any]:
    if is_reference(value):
        yield value[REFERENCE]
        return
    for one in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        yield from _references(one)


def _refuse_unanswered(said: str, number: int, name: str, path: str) -> None:
    command = command_policy().commands.get(name)
    if command is None or answers_at(command.title, path, command.official):
        return
    known = ", ".join(answer_paths(command.title, command.official)[:ANSWERS_NAMED]) or "nothing a later step can name"
    raise CallFailed("invalid", f"{said}: step {number + 1}, {name}, does not answer {path}. It answers {known}.")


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
