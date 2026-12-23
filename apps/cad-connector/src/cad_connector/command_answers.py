import re
from collections.abc import Iterator, Mapping
from functools import cache
from operator import eq

from pydantic import TypeAdapter

from cad_connector.step_schema import resolved

TELLS_NO_RESULT = ("error", "success")


@cache
def answer_paths(title: str, official: bool = False) -> tuple[str, ...] | None:
    """What a later step can name of a command's answer, as the library behind the official server types it.

    [0] stands for each entry of a list. None: the library has no type for this command."""
    from multiconn_archicad.dicts.official import commands as of_archicad
    from multiconn_archicad.dicts.tapir import commands as of_tapir

    answer = getattr(of_archicad if official else of_tapir, f"{title}Result", None)
    if answer is None:
        return () if official else None
    schema = TypeAdapter(answer).json_schema()
    return tuple(dict.fromkeys(_paths(schema, "", schema.get("$defs", {}), ())))


def _paths(schema: Mapping, path: str, definitions: Mapping, above: tuple[str, ...]) -> Iterator[str]:
    reference = schema.get("$ref")
    if reference in above:
        return
    above, schema = (*above, *([reference] if reference else ())), resolved(schema, definitions)
    inner = [(path, one) for one in schema.get("anyOf") or schema.get("oneOf") or ()]
    if "items" in schema:
        inner.append((f"{path}[0]", schema["items"]))
    for name, one in schema.get("properties", {}).items():
        if name not in TELLS_NO_RESULT:
            inner.append((f"{path}.{name}" if path else name, one))
    if path and not inner and not schema.get("properties"):
        yield path
    for at, one in inner:
        yield from _paths(one, at, definitions, above)


def answers_at(title: str, path: str, official: bool = False) -> bool:
    known, wanted = answer_paths(title, official), _parts(path)
    return known is None or any(all(map(eq, _parts(one), wanted)) for one in known)


def _parts(path: str) -> list[str]:
    return re.findall(r"[^.\[\]]+", re.sub(r"\[\d+\]", "[0]", path))
