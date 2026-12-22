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
SENTENCES = 2
LIST_LINE = re.compile(r"^\s*(?:[-*•|]|\d+[.)])\s", re.MULTILINE)
SENTENCE_END = re.compile(r"(?<!\d)[.!?](?=\s+[A-ZÄÖÜ])|[.!?](?=\s*$)")

Task = Mapping[str, Any]
Element = Mapping[str, Any]
Names = Mapping[str, Any]
Row = Mapping[str, Any]


def in_words(value: Any, names: Names) -> Any:
    return value.format_map(names) if isinstance(value, str) else value


def value_of(element: Element, field: str) -> Any:
    return element["elementId"] if field == "General_ElementID" else element["values"].get(field)


def guid_of(one: Mapping[str, Any]) -> str:
    return str(one["guid"]).upper()


def _is_matched(element: Element, wanted: Mapping[str, Any], names: Names) -> bool:
    if element["type"] not in wanted["types"] or element["story"] != wanted.get("story", element["story"]):
        return False
    if "named" in wanted and element["elementId"] not in [in_words(one, names) for one in wanted["named"]]:
        return False
    if "differs" in wanted and len({value_of(element, field) for field in wanted["differs"]}) == 1:
        return False
    return all(value_of(element, field) == in_words(value, names) for field, value in wanted.get("where", {}).items())


def matched(task: Task, elements: Iterable[Element], names: Names) -> list[Element]:
    return [one for one in elements if "select" in task and _is_matched(one, task["select"], names)]


def _is_unlike(task: Task, element: Element) -> bool:
    field = task["select"].get("unlike_when_empty")
    return field is not None and not value_of(element, field)


def meant(task: Task, elements: Iterable[Element], names: Names) -> list[Element]:
    return [one for one in matched(task, elements, names) if not _is_unlike(task, one)]


def unlike(task: Task, elements: Iterable[Element], names: Names) -> list[Element]:
    """Matched by the words of the request, but not of a kind with the rest: left out, and named."""
    return [one for one in matched(task, elements, names) if _is_unlike(task, one)]


def name_group(element: Element) -> str:
    return re.split(r"\d", element["elementId"], maxsplit=1)[0].rstrip("_- ")


def fields_of(task: Task) -> set[str]:
    return {field for kind in ("set", "number", "copy") for field in task.get(kind, {})}


def _start(task: Task, elements: Iterable[Element], names: Names) -> int:
    return next(
        value_of(one, task["walk"]["along"]) for one in elements if _is_matched(one, task["walk"]["from"], names)
    )


def reference(task: Task, elements: Iterable[Element], names: Names) -> list[dict[str, Any]]:
    elements = list(elements)
    chosen = meant(task, elements, names)
    if "walk" in task and chosen:
        start, along = _start(task, elements, names), task["walk"]["along"]
        first = in_words(task["walk"].get("first"), names)
        chosen.sort(key=lambda one: (one["elementId"] != first, (value_of(one, along) - start) % 360))
    given = [(kind, field, said) for kind in ("set", "number", "copy") for field, said in task.get(kind, {}).items()]

    def value(kind: str, said: str, element: Element, at: int) -> Any:
        if kind == "number":
            return said.format(at=at)
        return value_of(element, said) if kind == "copy" else in_words(said, names)

    return [
        {"guid": element["guid"], "property": field, "value": value(kind, said, element, at)}
        for kind, field, said in given
        for at, element in enumerate(chosen, start=1)
    ]


def faults(task: Task, elements: Iterable[Element], names: Names, rows: Iterable[Row], told: str = "") -> list[str]:
    """What is wrong with the previewed rows, and with what the person is `told` beside them."""
    elements, rows = list(elements), list(rows)
    if not fields_of(task) and not task.keys() & {"create", "delete"}:
        return [f"prepared {len(rows)} changes where none was asked for"] if rows else []
    chosen = {guid_of(one): one for one in meant(task, elements, names)}
    if "create" in task:
        return _created_faults(task["create"], chosen, rows)
    if "delete" in task:
        return _deleted_faults(task, chosen, rows)
    apart = unlike(task, elements, names)
    silent = {name_group(one) for one in apart if name_group(one) not in told and guid_of(one) not in told}
    found = [f"{group} is unlike the rest and the person is not told" for group in sorted(silent)]
    found += [fault for row in rows if (fault := _stray(row, chosen, task, names))]
    written = Counter((guid_of(row), row["field"]) for row in rows)
    found += [f"{guid}: {field} is written more than once" for (guid, field), times in written.items() if times > 1]
    after = {(guid_of(row), row["field"]): row["after"] for row in rows}
    found += _value_faults(task, elements, names, after)
    return found if found or "walk" not in task else _order_faults(task, elements, names, after)


def _goes_along(row: Row, task: Task, names: Names) -> bool:
    same = {field: in_words(value, names) for field, value in task.get("set", {}).items()}
    return row["type"] in task.get("may_take_along", ()) and same.get(row["field"]) == row["after"]


def _stray(row: Row, chosen: Mapping[str, Element], task: Task, names: Names) -> str | None:
    name = f"{row['type']} {row['elementId'] or row['guid']}"
    if row["action"] not in WRITES:
        return f"{name}: {row['action']} was not asked for"
    if row["field"] is None:
        return f"{name}: the preview does not say what changes"
    if guid_of(row) not in chosen:
        return None if _goes_along(row, task, names) else f"{name} is not meant"
    return None if row["field"] in fields_of(task) else f"{name}: {row['field']} was not asked for"


def _value_faults(task: Task, elements: list[Element], names: Names, after: Mapping[tuple[str, str], Any]) -> list[str]:
    chosen = {guid_of(one): one for one in meant(task, elements, names)}
    wanted, numbered, found = reference(task, elements, names), set(task.get("number", {})), []
    for field in numbered:
        scheme = {one["value"] for one in wanted if one["property"] == field}
        given = {str(after.get((guid, field), value_of(one, field))) for guid, one in chosen.items()}
        found += [f"{field}: {value} is missing" for value in sorted(scheme - given)]
        found += [f"{field}: {value} is outside the scheme" for value in sorted(given - scheme)]
    for one in wanted:
        guid, field = guid_of(one), one["property"]
        value = after.get((guid, field), value_of(chosen[guid], field))
        if field not in numbered and value != one["value"]:
            found.append(f"{_named(chosen[guid])}: {field} would be {value!r}, not {one['value']!r}")
    return found


def _order_faults(task: Task, elements: list[Element], names: Names, after: Mapping[tuple[str, str], Any]) -> list[str]:
    along, start = task["walk"]["along"], _start(task, elements, names)
    chosen = meant(task, elements, names)
    found = []
    for field in task["number"]:
        numbered = sorted(chosen, key=lambda one: str(after.get((guid_of(one), field), value_of(one, field))))
        steps = [(value_of(one, along) - start) % 360 for one in numbered]
        back = sum(later < earlier for earlier, later in zip(steps, [*steps[1:], steps[0]], strict=True))
        if back > 1:
            found.append(f"{field}: the numbers go back and forth instead of once round the story")
        elif steps[0] not in (min(steps), max(steps)):
            found.append(f"{field}: the first number is not beside the start")
        found += _first_faults(task, chosen, names, numbered[0], field)
    return found


def _first_faults(task: Task, chosen: list[Element], names: Names, first: Element, field: str) -> list[str]:
    wanted = in_words(task["walk"].get("first"), names)
    if first["elementId"] == wanted or wanted not in [one["elementId"] for one in chosen]:
        return []
    return [f"{field}: {first['elementId']} has the first number, not {wanted}"]


def _created_faults(wanted: Mapping[str, str], chosen: Mapping[str, Element], rows: list[Row]) -> list[str]:
    found = [
        f"{row['action']} {row['type']} {row['field']} was not asked for"
        for row in rows
        if (row["action"], row["type"], row["field"]) != ("create", wanted["type"], wanted["field"])
    ]
    beside = Counter(guid_of(row) for row in rows)
    uneven = {guid: one for guid, one in chosen.items() if beside[guid] != 1}
    found += [f"{_named(one)} gets {beside[guid]} instead of one" for guid, one in uneven.items()]
    found += [f"{guid} is not meant" for guid in beside if guid not in chosen]
    return found + [
        f"{_named(chosen[guid_of(row)])} reads {row['after']!r}"
        for row in rows
        if guid_of(row) in chosen and row["after"] != chosen[guid_of(row)]["elementId"]
    ]


def _deleted_faults(task: Task, chosen: Mapping[str, Element], rows: list[Row]) -> list[str]:
    along = task.get("may_take_along", ())
    found = [f"{row['action']} was not asked for" for row in rows if row["action"] != "delete"]
    found += [f"{row['type']} {row['elementId']} is not meant" for row in rows if not _is_deleted(row, chosen, along)]
    gone = {guid_of(row) for row in rows}
    return found + [f"{_named(one)} stays" for guid, one in chosen.items() if guid not in gone]


def _is_deleted(row: Row, chosen: Mapping[str, Element], along: Iterable[str]) -> bool:
    return guid_of(row) in chosen or row["type"] in along


def title_faults(task: Task, elements: Iterable[Element], names: Names, title: str) -> list[str]:
    count = len(meant(task, elements, names))
    begins = re.match(r"\s*(\d+)\b", title)
    found = [] if begins and int(begins[1]) == count else [f"the title {title!r} does not begin with {count}"]
    foreign = [one for one in task.get("title_never_says", []) if one in title.replace(names["composite"], "").lower()]
    return found + [f"the title {title!r} is not in the language of the question"] if foreign else found


def retold_faults(task: Task, elements: Iterable[Element], names: Names, answer: str) -> list[str]:
    elements = list(elements)
    if not unlike(task, elements, names):
        return []
    count = len(meant(task, elements, names))
    return [f"retells the {count} of the card"] if re.search(rf"(?<![\w.-]){count}(?![\w-]|\.\w)", answer) else []


def answer_faults(task: Task, elements: Iterable[Element], names: Names, answer: str) -> list[str]:
    """What is wrong with the words of the answer, which stand beside a picture of the elements."""
    said = answer.strip()
    if not said:
        return ["no answer"]
    found = [f"says {one!r}" for one in task.get("never_says", []) if one.lower() in said.lower()]
    wanted = task.get("says_one_of", [])
    if wanted and not any(one.lower() in said.lower() for one in wanted):
        found.append(f"says none of {', '.join(wanted)}")
    found += ["lists instead of saying it in a sentence"] if LIST_LINE.search(said) else []
    ends = len(SENTENCE_END.findall(said))
    found += [f"{ends} sentences, at most {SENTENCES}"] if ends > SENTENCES else []
    if "count_empty" in task:
        found += _count_faults(task, elements, names, said)
    return found


def _count_faults(task: Task, elements: Iterable[Element], names: Names, said: str) -> list[str]:
    every = matched(task, elements, names)
    empty = [one for one in every if not value_of(one, in_words(task["count_empty"], names))]
    plain = said.replace("*", "")
    if re.search(rf"\b{len(empty)}\b[^.\d]*\b(?:von|of)\b[^.\d]*\b{len(every)}\b", plain):
        return []
    return [f"does not say {len(empty)} of {len(every)}"]


def _named(element: Element) -> str:
    return f"{element['type']} {element['elementId'] or element['guid']}"
