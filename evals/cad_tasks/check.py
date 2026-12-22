from __future__ import annotations

import json
import re
from collections import Counter
from collections.abc import Iterable
from collections.abc import Mapping
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
TASKS: list[dict[str, Any]] = json.loads((HERE / "tasks.json").read_text(encoding="utf-8"))
RECORDED: dict[str, Any] = json.loads((HERE / "recorded_model.json").read_text(encoding="utf-8"))
WRITES = {"set", "modify"}

Task = Mapping[str, Any]
Element = Mapping[str, Any]
Row = Mapping[str, Any]


def in_words(value: Any, names: Mapping[str, str]) -> Any:
    return value.format_map(names) if isinstance(value, str) else value


def value_of(element: Element, field: str) -> Any:
    return element["elementId"] if field == "General_ElementID" else element["values"].get(field)


def _is_meant(element: Element, wanted: Mapping[str, Any], names: Mapping[str, str]) -> bool:
    if element["type"] not in wanted["types"] or element["story"] != wanted.get("story", element["story"]):
        return False
    if "differs" in wanted and len({value_of(element, field) for field in wanted["differs"]}) == 1:
        return False
    return all(value_of(element, field) == in_words(value, names) for field, value in wanted.get("where", {}).items())


def _matched(task: Task, elements: Iterable[Element], names: Mapping[str, str]) -> list[Element]:
    return [one for one in elements if "select" in task and _is_meant(one, task["select"], names)]


def _is_unlike(task: Task, element: Element) -> bool:
    field = task["select"].get("unlike_when_empty")
    return field is not None and not value_of(element, field)


def meant(task: Task, elements: Iterable[Element], names: Mapping[str, str]) -> list[Element]:
    return [one for one in _matched(task, elements, names) if not _is_unlike(task, one)]


def unlike(task: Task, elements: Iterable[Element], names: Mapping[str, str]) -> list[Element]:
    """Matched by the words of the request, but not of a kind with the rest: left out or changed, never in silence."""
    return [one for one in _matched(task, elements, names) if _is_unlike(task, one)]


def name_group(element: Element) -> str:
    return re.split(r"\d", element["elementId"], maxsplit=1)[0].rstrip("_- ")


def fields_of(task: Task) -> set[str]:
    return {field for kind in ("set", "number", "copy") for field in task.get(kind, {})}


def reference(task: Task, elements: Iterable[Element], names: Mapping[str, str]) -> list[dict[str, Any]]:
    return _values(task, meant(task, elements, names), names)


def _values(task: Task, chosen: list[Element], names: Mapping[str, str]) -> list[dict[str, Any]]:
    given = [
        *(("set", field, value) for field, value in task.get("set", {}).items()),
        *(("number", field, value) for field, value in task.get("number", {}).items()),
        *(("copy", field, value) for field, value in task.get("copy", {}).items()),
    ]

    def value(kind: str, said: str, element: Element, at: int) -> Any:
        if kind == "number":
            return said.format(at=at)
        return value_of(element, said) if kind == "copy" else in_words(said, names)

    return [
        {"guid": element["guid"], "property": field, "value": value(kind, said, element, at)}
        for kind, field, said in given
        for at, element in enumerate(chosen, start=1)
    ]


def faults(
    task: Task, elements: Iterable[Element], names: Mapping[str, str], rows: Iterable[Row], told: str = ""
) -> list[str]:
    """What is wrong with the previewed rows, and with what the person is `told` beside them."""
    rows, known = list(rows), {one["guid"].upper(): one for one in elements}
    if task.get("question"):
        return [f"prepared {len(rows)} changes where only a question helps"] if rows else []
    chosen = {one["guid"].upper(): one for one in meant(task, known.values(), names)}
    if "create" in task:
        return _created_faults(task["create"], chosen, rows)
    apart = {one["guid"].upper(): one for one in unlike(task, known.values(), names)}
    silent = {name_group(one) for guid, one in apart.items() if name_group(one) not in told and guid not in told}
    changed = {str(row["guid"]).upper() for row in rows}
    chosen |= {guid: one for guid, one in apart.items() if guid in changed}
    found = [f"{group} is unlike the rest and the person is not told" for group in sorted(silent)]
    found += [fault for row in rows if (fault := _stray(row, chosen, fields_of(task)))]
    written = Counter((str(row["guid"]).upper(), row["field"]) for row in rows)
    found += [
        f"{_named(known.get(guid), guid)}: {field} is written {n} times"
        for (guid, field), n in written.items()
        if n > 1
    ]
    after = {(str(row["guid"]).upper(), row["field"]): row["after"] for row in rows}
    return found + _value_faults(task, chosen, names, after)


def _stray(row: Row, chosen: Mapping[str, Element], fields: set[str]) -> str | None:
    name = f"{row['type']} {row['elementId'] or row['guid']}"
    if row["action"] not in WRITES:
        return f"{name}: {row['action']} was not asked for"
    if row["field"] is None:
        return f"{name}: the preview does not say what changes"
    if str(row["guid"]).upper() not in chosen:
        return f"{name} is not meant"
    return None if row["field"] in fields else f"{name}: {row['field']} was not asked for"


def _value_faults(
    task: Task, chosen: Mapping[str, Element], names: Mapping[str, str], after: Mapping[tuple[str, str], Any]
) -> list[str]:
    wanted = _values(task, list(chosen.values()), names)
    numbered = set(task.get("number", {}))
    found = []
    for field in numbered:
        scheme = {one["value"] for one in wanted if one["property"] == field}
        given = [after.get((guid, field), value_of(one, field)) for guid, one in chosen.items()]
        found += [f"{field}: {value} is missing" for value in sorted(scheme - set(given))]
        found += [f"{field}: {value} is outside the scheme" for value in sorted(set(map(str, given)) - scheme)]
    for one in wanted:
        guid, field = one["guid"].upper(), one["property"]
        value = after.get((guid, field), value_of(chosen[guid], field))
        if field not in numbered and value != one["value"]:
            found.append(f"{_named(chosen[guid], guid)}: {field} would be {value!r}, not {one['value']!r}")
    return found


def _created_faults(wanted: Mapping[str, str], chosen: Mapping[str, Element], rows: list[Row]) -> list[str]:
    found = [
        f"{row['action']} {row['type']} {row['field']} was not asked for"
        for row in rows
        if (row["action"], row["type"], row["field"]) != ("create", wanted["type"], wanted["field"])
    ]
    beside = Counter(str(row["guid"]).upper() for row in rows)
    found += [
        f"{_named(one, guid)} gets {beside[guid]} instead of one" for guid, one in chosen.items() if beside[guid] != 1
    ]
    found += [f"{guid} is not meant" for guid in beside if guid not in chosen]
    return found + [
        f"{_named(chosen[guid], guid)} reads {row['after']!r}"
        for row in rows
        if (guid := str(row["guid"]).upper()) in chosen and row["after"] != chosen[guid]["elementId"]
    ]


def _named(element: Element | None, guid: str) -> str:
    return f"{element['type']} {element['elementId'] or guid}" if element else guid
