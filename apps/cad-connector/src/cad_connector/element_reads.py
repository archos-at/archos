import itertools
import time
from collections import Counter
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass

from cad_connector.asked_elements import FLOOR_PLAN, as_elements
from cad_connector.attribute_names import AttributeList, AttributeProperty
from cad_connector.element_groups import groups_of, kinship, only
from cad_connector.element_places import PLACE, Places, in_order, read_places, walked, with_place
from cad_connector.height_references import with_references
from cad_connector.instances import Instance, Story
from cad_connector.property_catalogue import Property
from cad_connector.wire import ROWS, CallFailed, Condition, ElementRow, ElementsInput, PropertiesInput, Walk

HEAD_COLUMNS = [{"field": "ElementID"}, {"field": "ElementType"}, {"field": "Story"}]
OPERATORS = {
    "eq": "equals",
    "lt": "lessThan",
    "lte": "lessOrEqual",
    "gt": "greaterThan",
    "gte": "greaterOrEqual",
    "contains": "contains",
}
LEFT_WITHOUT = ("empty", "ne")
ORDERED = ("lt", "lte", "gt", "gte")
TABLE_ROWS = 5000
ROOM_NAME = "Zone_ZoneName"


@dataclass(frozen=True)
class Page:
    rows: tuple[ElementRow, ...]
    total: int


async def read_properties(instance: Instance, wanted: PropertiesInput) -> dict:
    found = (await instance.catalogue()).search(wanted.search)
    return {"properties": [one.described() for one in found[: wanted.limit]], "total": len(found)}


async def named_properties(instance: Instance, keys: Iterable[str]) -> dict[str, Property]:
    wanted = tuple(dict.fromkeys(keys))
    if not wanted:
        return {}
    asked_at = time.monotonic()
    catalogue = await instance.catalogue()
    if any(catalogue.get(key) is None for key in wanted):
        catalogue = await instance.catalogue(newer_than=asked_at)
    for key in wanted:
        if catalogue.get(key) is None:
            raise catalogue.unknown(key)
    return {key: catalogue.get(key) for key in wanted}


async def read_elements(instance: Instance, wanted: ElementsInput) -> dict:
    keys = [one for one in dict.fromkeys(wanted.columns) if one != PLACE.key]
    properties = await named_properties(instance, [*keys, *(one.property for one in wanted.where)])
    columns = [properties[key] for key in keys]
    chosen = await _chosen_guids(instance, wanted)
    page = await (_walk if wanted.walk else _find)(instance, wanted, properties, chosen)
    alike = kinship(await instance.catalogue())
    rows = await with_values(instance, page.rows, list({one.key: one for one in [*columns, *alike]}.values()))
    matched = rows if len(rows) == page.total else await _all_matched(instance, wanted, properties, chosen, page, alike)
    shown = await with_references(instance, only(rows, columns), keys)
    if PLACE.key in wanted.columns:
        columns.append(PLACE)
        places = await _places(instance, shown)
        shown = with_place(shown if wanted.walk else in_order(shown, places), places)
    return {
        "rows": [one.model_dump(by_alias=True) for one in shown],
        "total": page.total,
        "columns": [one.column() for one in columns],
        "unknownColumns": [],
        "notFound": await _asked_for_but_not_in_the_model(instance, wanted, page.total),
        "groups": groups_of(matched),
        "neIncludesEmpty": True,
    }


async def _asked_for_but_not_in_the_model(instance: Instance, wanted: ElementsInput, matched: int) -> list[str]:
    guids = list(dict.fromkeys(wanted.guids))
    ifc_ids = list(dict.fromkeys(wanted.ifc_global_ids))
    if matched >= len(guids) + len(ifc_ids):
        return []
    there = {one.guid for one in await read_rows(instance, guids)}
    known = await guids_by_ifc_id(instance, ifc_ids)
    return [*(one for one in guids if one not in there), *(one for one in ifc_ids if not known.get(one))]


async def _walk(
    instance: Instance, wanted: ElementsInput, properties: dict[str, Property], chosen: list[str] | None
) -> Page:
    everything = wanted.model_copy(update={"offset": 0, "limit": ROWS})
    found = await _find(instance, everything, properties, chosen)
    if found.total > ROWS:
        raise CallFailed(
            "invalid", f"walk orders at most {ROWS} elements, and {found.total} match. Name fewer stories."
        )
    if not found.rows:
        return found
    starts = await _starts(instance, wanted.walk, {one.story for one in found.rows})
    places = await _places(instance, found.rows, starts.values())
    rows = walked(found.rows, places, starts, wanted.walk.direction)
    return Page(tuple(rows[wanted.offset : wanted.offset + wanted.limit]), found.total)


async def _starts(instance: Instance, walk: Walk, stories: Collection[int | None]) -> dict[int | None, str]:
    if walk.start_at:
        return dict.fromkeys(stories, walk.start_at)
    name = (await named_properties(instance, [ROOM_NAME]))[ROOM_NAME]
    starts: dict[int | None, str] = {}
    for story in sorted(one for one in stories if one is not None):
        rooms = await with_values(instance, await rows_of_story(instance, story, ["Zone"]), [name])
        named = [one.guid for one in rooms if _folded(one.values[ROOM_NAME]) == _folded(walk.start_room)]
        if len(named) != 1:
            raise CallFailed("invalid", _no_single_room(story, walk.start_room, named, rooms))
        starts[story] = named[0]
    return starts


def _folded(name: object) -> str:
    return str(name or "").strip().casefold()


def _no_single_room(story: int, name: str, named: Sequence[str], rooms: Sequence[ElementRow]) -> str:
    if named:
        several = f"walk.startRoom: story {story} has {len(named)} rooms named {name!r}: {', '.join(named)}."
        return f"{several} Give walk.startAt with the GUID of one of them instead."
    names = sorted({str(one.values[ROOM_NAME]) for one in rooms if one.values[ROOM_NAME]})
    return f"walk.startRoom: story {story} has no room named {name!r}. Its rooms: {', '.join(names) or 'none'}."


async def _places(instance: Instance, rows: Sequence[ElementRow], starts: Iterable[str] = ()) -> Places:
    stories = sorted({one.story for one in rows if one.story is not None})
    on_them = {"databases": FLOOR_PLAN, "filter": {"types": ["Wall"], "floorIndices": stories}}
    walls = await _whole_table(instance, on_them) if stories else ()
    return await read_places(instance.archicad, rows, walls, starts)


async def _all_matched(
    instance: Instance,
    wanted: ElementsInput,
    properties: dict[str, Property],
    chosen: list[str] | None,
    page: Page,
    columns: Sequence[Property],
) -> tuple[ElementRow, ...]:
    if page.total > ROWS:
        return ()
    everything = wanted.model_copy(update={"offset": 0, "limit": ROWS})
    return await with_values(instance, (await _find(instance, everything, properties, chosen)).rows, columns)


async def _chosen_guids(instance: Instance, wanted: ElementsInput) -> list[str] | None:
    chosen: list[str] | None = None
    if wanted.guids or wanted.ifc_global_ids:
        by_ifc_id = await guids_by_ifc_id(instance, wanted.ifc_global_ids)
        chosen = list(dict.fromkeys([*wanted.guids, *itertools.chain(*by_ifc_id.values())]))
    if not wanted.selected:
        return chosen
    answer = await instance.archicad.everything("elements_get_selected_elements", None, "elements")
    selected = [one["elementId"]["guid"].upper() for one in answer["elements"]]
    return selected if chosen is None else [one for one in chosen if one in set(selected)]


async def guids_by_ifc_id(instance: Instance, ifc_ids: Sequence[str]) -> dict[str, list[str]]:
    if not ifc_ids:
        return {}
    unique = list(dict.fromkeys(ifc_ids))
    answer = await instance.archicad.everything("ifc_get_elements_by_ifc_ids", {"ifcIds": unique}, "elementsByIFCIds")
    return {
        one["ifcId"]: [item["elementId"]["guid"].upper() for item in one["elements"]]
        for one in answer["elementsByIFCIds"]
    }


async def _find(
    instance: Instance, wanted: ElementsInput, properties: dict[str, Property], chosen: list[str] | None
) -> Page:
    if chosen is not None and not chosen:
        return Page((), 0)
    source = {"databases": FLOOR_PLAN} if chosen is None else {"elements": as_elements(chosen)}
    narrowed = {"types": wanted.types, "floorIndices": wanted.stories}
    source["filter"] = {key: value for key, value in narrowed.items() if value}
    told = [_criteria(one, properties[one.property]) for one in wanted.where if one.operator not in LEFT_WITHOUT]
    criteria = list(itertools.chain(*told))
    if criteria:
        source["propertyCriteria"] = criteria
    left_out = [_left_out(one, properties[one.property]) for one in wanted.where if one.operator in LEFT_WITHOUT]
    if not left_out:
        return await _table(instance, {**source, "offset": wanted.offset, "limit": wanted.limit})
    rows = await _whole_table(instance, source)
    for some in itertools.chain(*left_out):
        without = {one.guid for one in await _whole_table(instance, {**source, "propertyCriteria": [*criteria, *some]})}
        rows = tuple(one for one in rows if one.guid not in without)
    return Page(rows[wanted.offset : wanted.offset + wanted.limit], len(rows))


def _left_out(condition: Condition, prop: Property) -> list[list[dict]]:
    """Archicad compares only elements that have a value, so what differs is all that can have one but those equal."""
    if condition.operator == "empty":
        return [_filled(prop)]
    return [_criteria(condition, prop, "eq"), [_criterion(prop, "isNotAvailable")]]


def _criteria(condition: Condition, prop: Property, compared: str | None = None) -> list[dict]:
    if condition.operator == "notEmpty":
        return _filled(prop)
    _refuse_without_property(prop)
    if condition.value is None:
        raise CallFailed("invalid", f"{condition.property}: {condition.operator} needs a value; use empty for none.")
    if condition.operator in ORDERED and not prop.is_numeric:
        raise CallFailed("invalid", f"{condition.property} is not a number, so {condition.operator} cannot compare it.")
    if condition.operator == "contains" and prop.is_numeric:
        raise CallFailed("invalid", f"{condition.property} is a number, so contains cannot search it.")
    return [
        _criterion(
            prop, OPERATORS[compared or condition.operator], prop.chosen_text(condition.operator, condition.value)
        )
    ]


def _filled(prop: Property) -> list[dict]:
    """Archicad has several ways to say that there is no value, so what is empty is what is left without these."""
    _refuse_without_property(prop)
    is_shown_as_text = not prop.is_numeric
    return [_criterion(prop, "hasValue"), *([_criterion(prop, "notEquals", "")] if is_shown_as_text else [])]


def _refuse_without_property(prop: Property) -> None:
    if not prop.guid:
        raise CallFailed("invalid", f"{prop.key} can be a column, not a condition. Read it and compare the rows.")


def _criterion(prop: Property, operator: str, value: str | None = None) -> dict:
    criterion = {"propertyId": {"guid": prop.guid}, "operator": operator}
    return criterion if value is None else {**criterion, "value": value}


async def _table(instance: Instance, asked: dict) -> Page:
    answer = await instance.archicad.everything(
        "elements_get_element_table", {"columns": HEAD_COLUMNS, **asked}, "rows"
    )
    stories = await instance.stories() if answer["rows"] else ()
    rows = await _with_story_indexes(instance, answer["rows"], stories)
    instance.archicad.former_panels.seen(rows)
    return Page(rows, answer["totalRowCount"])


async def _with_story_indexes(
    instance: Instance, cells: list[list[str]], stories: Sequence[Story]
) -> tuple[ElementRow, ...]:
    counted = Counter(one.name for one in stories)
    index_of = {one.name: one.index for one in stories if counted[one.name] == 1}
    index_of |= {str(one.index): one.index for one in stories if not one.name}
    unclear = [row[0] for row in cells if row[3] not in index_of]
    found = await _story_indexes(instance, unclear) if unclear else {}
    return tuple(
        ElementRow(
            guid=guid.upper(), type=kind, element_id=element_id or None, story=index_of.get(story, found.get(guid))
        )
        for guid, element_id, kind, story in cells
    )


async def _story_indexes(instance: Instance, guids: list[str]) -> dict[str, int]:
    asked = {"elements": as_elements(guids), "fields": ["floorIndex"]}
    answer = await instance.archicad.everything("elements_get_details_of_elements", asked, "detailsOfElements")
    details = zip(guids, answer["detailsOfElements"], strict=True)
    return {guid: int(one["floorIndex"]) for guid, one in details if "floorIndex" in one}


async def read_rows(instance: Instance, guids: Sequence[str]) -> tuple[ElementRow, ...]:
    if not guids:
        return ()
    return await _whole_table(instance, {"elements": as_elements(guids), "filter": {}})


async def elements_of(instance: Instance, types: Sequence[str]) -> tuple[ElementRow, ...]:
    return await _whole_table(instance, {"databases": FLOOR_PLAN, "filter": {"types": list(types)}})


async def everything_listed(instance: Instance) -> dict[str, ElementRow]:
    rows = await _whole_table(instance, {"databases": FLOOR_PLAN, "filter": {}})
    return {one.guid: one for one in rows}


async def _whole_table(instance: Instance, asked: dict) -> tuple[ElementRow, ...]:
    rows: list[ElementRow] = []
    while True:
        page = await _table(instance, {**asked, "offset": len(rows), "limit": TABLE_ROWS})
        rows.extend(page.rows)
        if not page.rows or len(rows) >= page.total:
            return tuple(rows)


async def rows_of_story(instance: Instance, story: int, kinds: Sequence[str]) -> tuple[ElementRow, ...]:
    chosen = {"types": list(kinds), "floorIndices": [story]}
    return await _whole_table(instance, {"databases": FLOOR_PLAN, "filter": chosen})


async def with_values(
    instance: Instance, rows: Sequence[ElementRow], columns: Sequence[Property]
) -> tuple[ElementRow, ...]:
    if not rows or not columns:
        return tuple(rows)
    typed = [one for one in columns if one.guid]
    found: list[dict] = [{} for _ in rows]
    if typed:
        asked = {
            "elements": as_elements(one.guid for one in rows),
            "properties": [{"propertyId": {"guid": one.guid}} for one in typed],
        }
        answer = await instance.archicad.everything(
            "properties_get_typed_property_values_of_elements", asked, "propertyValuesForElements"
        )
        found = [_shown(typed, one) for one in answer["propertyValuesForElements"]]
    detailed = await _attribute_names(instance, rows, [one for one in columns if isinstance(one, AttributeProperty)])
    return tuple(
        row.model_copy(update={"values": {one.key: (names | values)[one.key] for one in columns}})
        for row, values, names in zip(rows, found, detailed, strict=True)
    )


async def _attribute_names(
    instance: Instance, rows: Sequence[ElementRow], columns: Sequence[AttributeProperty]
) -> list[dict]:
    """The names of attributes for which this Archicad has no property, from the details of the elements."""
    wanted = [one for one in columns if not one.guid]
    if not wanted:
        return [{} for _ in rows]
    asked = {"elements": as_elements(one.guid for one in rows), "fields": ["layerIndex", "details"]}
    answer = await instance.archicad.everything("elements_get_details_of_elements", asked, "detailsOfElements")
    lists = {one.key: await instance.attributes(one.attribute) for one in wanted}
    return [
        {one.key: _attribute_name(lists[one.key], one.path, detail) for one in wanted}
        for detail in answer["detailsOfElements"]
    ]


def _attribute_name(known: AttributeList, path: str, detail: dict) -> str | None:
    details = detail.get("details")
    reference = detail.get(path, details.get(path) if isinstance(details, dict) else None)
    if isinstance(reference, dict):
        reference = str(reference.get("guid")).upper()
    found = known.find(reference)
    return found.name if found else None


def _shown(columns: Sequence[Property], found: dict) -> dict:
    items = found.get("propertyValues") or [{}] * len(columns)
    return {column.key: column.shown(item) for column, item in zip(columns, items, strict=True)}
