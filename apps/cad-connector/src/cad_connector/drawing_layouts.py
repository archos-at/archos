from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from typing import ClassVar

from pydantic import Field

from cad_connector.drawing_parts import ElementRef, Measured, Sent, StoryCall, given_params, refuse_repeated
from cad_connector.instances import Instance
from cad_connector.wire import CallFailed, ChangeRow, Step, Wire

LAYOUT_NAME, LAYOUT_NUMBER = "layoutName", "layoutNumber"
NAME_CHARACTERS = 255
AUTOMATIC_NUMBER = (
    "The number of layout {} {} comes from its place in the layout book. Moving or renumbering it is up to the person."
)


class RenamedLayout(Wire):
    navigator_item_id: ElementRef
    new_name: str | None = Field(None, min_length=1, max_length=NAME_CHARACTERS, pattern=r"^\S(.*\S)?$")
    new_id: str | None = Field(None, min_length=1, max_length=30, pattern=r"^\S(.*\S)?$")


@dataclass(frozen=True)
class Layout:
    guid: str
    name: str
    written_name: str
    number: str
    folder: str

    def value(self, field: str) -> str:
        return self.written_name if field == LAYOUT_NAME else self.number

    def shown(self, field: str) -> str:
        return self.name if field == LAYOUT_NAME else self.number


async def read_layouts(instance: Instance) -> dict[str, Layout]:
    answer = await instance.archicad.call("navigator_get_navigator_item_tree", {"navigatorMapId": "LayoutBook"})
    return {one.guid: one for one in _layouts_in(answer["navigatorItemTree"], "")}


def _layouts_in(item: dict, folder: str) -> Iterator[Layout]:
    if item["type"] == "LayoutItem":
        written = item.get("autoTextedName") or item["name"]
        yield Layout(item["navigatorItemId"]["guid"].upper(), item["name"], written, item["uiId"], folder)
    inside = f"{item['uiId']} {item['name']}" if item["type"] == "SubSetItem" else folder
    for child in item.get("children", []):
        yield from _layouts_in(child["navigatorItem"], inside)


@dataclass(frozen=True)
class RenamedLayouts:
    calls: list[StoryCall]
    rows: list[ChangeRow]
    call_of_row: list[int]
    unchanged: int
    seen: dict[str, Layout]
    book: dict[str, Layout]
    given: ClassVar[type[Wire]] = RenamedLayout
    command: str = "navigator_rename_navigator_item"
    undo_step: None = None
    creates: bool = False
    needs_floor_plan: bool = False

    @classmethod
    async def plan(cls, instance: Instance, steps: Sequence[Step]) -> "RenamedLayouts":
        wanted = given_params(RenamedLayout, steps)
        refuse_repeated([one.navigator_item_id.guid for one in wanted], "Layout")
        layouts = await read_layouts(instance)
        calls, rows, call_of_row, unchanged = [], [], [], 0
        for number, one in enumerate(wanted, start=1):
            layout = layouts.get(one.navigator_item_id.guid)
            if layout is None:
                raise CallFailed("invalid", f"Step {number}: {one.navigator_item_id.guid} is not a layout.")
            given = {LAYOUT_NAME: one.new_name, LAYOUT_NUMBER: one.new_id}
            given = {field: value for field, value in given.items() if value is not None}
            if not given:
                raise CallFailed("invalid", f"Step {number}: give a newName or a newId.")
            changing = {field: value for field, value in given.items() if value != layout.value(field)}
            unchanged += len(given) - len(changing)
            if LAYOUT_NUMBER in changing and not await _has_own_number(instance, layout):
                raise CallFailed("invalid", AUTOMATIC_NUMBER.format(layout.number, layout.name))
            rows.extend(_row(layout, field, layout.shown(field), value) for field, value in changing.items())
            call_of_row.extend(len(calls) for _ in changing)
            if changing:
                calls.append(StoryCall(_rename(layout.guid, changing)))
        seen = {one.navigator_item_id.guid: layouts[one.navigator_item_id.guid] for one in wanted}
        return cls(calls, rows, call_of_row, unchanged, seen, layouts)

    async def measure(self, instance: Instance, sent: Sequence[Sent]) -> Measured:
        now = await read_layouts(instance)
        measured, back = Measured(), {}
        for row, at in zip(self.rows, self.call_of_row, strict=True):
            layout, before = now.get(row.guid), self.seen[row.guid]
            refused = sent[at].problem("", 0)
            if layout is None:
                measured.take(row, refused or "The layout is no longer there.")
                continue
            shown = layout.shown(row.field)
            written = row.after in (shown, layout.value(row.field))
            wrong = None if written else refused or f"The layout shows: {shown}"
            measured.take(row.model_copy(update={"after": row.after if wrong else shown}), wrong)
            if layout.value(row.field) != before.value(row.field):
                back.setdefault(row.guid, {})[row.field] = before.value(row.field)
        measured.also_changed = self._also_changed(now)
        measured.inverse = [
            {"command": self.command, "params": _rename(guid, values)} for guid, values in reversed(back.items())
        ]
        return measured

    def _also_changed(self, now: dict[str, Layout]) -> list[ChangeRow]:
        announced = {(one.guid, one.field) for one in self.rows}
        return [
            _row(before, field, before.shown(field), now[guid].shown(field), action="modify")
            for guid, before in self.book.items()
            for field in (LAYOUT_NAME, LAYOUT_NUMBER)
            if guid in now and (guid, field) not in announced and before.value(field) != now[guid].value(field)
        ]


def _rename(guid: str, values: dict[str, str]) -> dict:
    names = {LAYOUT_NAME: "newName", LAYOUT_NUMBER: "newId"}
    return {"navigatorItemId": {"guid": guid}} | {names[field]: value for field, value in values.items()}


async def _has_own_number(instance: Instance, layout: Layout) -> bool:
    items = [{"navigatorItemId": {"guid": layout.guid}}]
    found = await instance.archicad.call(
        "navigator_get_database_id_from_navigator_item_id", {"navigatorItemIds": items}
    )
    databases = [{"databaseId": found["databases"][0]["databaseId"]}]
    answer = await instance.archicad.call("navigator_get_layout_settings", {"layoutDatabaseIds": databases})
    return answer["layoutSettings"][0].get("customLayoutNumbering", False)


def _row(layout: Layout, field: str, before: str, after: str, action: str = "set") -> ChangeRow:
    return ChangeRow(
        guid=layout.guid,
        type="Layout",
        element_id=layout.number,
        story=None,
        action=action,
        field=field,
        before=before,
        after=after,
    )
