import asyncio
from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import Field

from cad_connector.drawing_dimensions import CUSTOM_TEXT, read_dimensions
from cad_connector.drawing_labels import owner_guid, shows_model_values
from cad_connector.drawing_layouts import LAYOUT_NAME, LAYOUT_NUMBER, Layout, read_layouts
from cad_connector.drawing_parts import layer_names, read_details
from cad_connector.element_reads import FLOOR_PLAN, HEAD_COLUMNS, TABLE_ROWS
from cad_connector.instances import Instance
from cad_connector.layout_names import off_pattern, repeated
from cad_connector.text_boxes import is_inside, overlapping, text_box
from cad_connector.wire import ROWS, CallFailed, Wire

FindingKind = Literal[
    "labelWithoutElement",
    "labelTextTyped",
    "dimensionPointLoose",
    "dimensionTextTyped",
    "textsOverlap",
    "elementWithoutLabel",
    "zoneWithoutName",
    "zoneNumberTwice",
    "zoneStampInOtherZone",
    "layoutNameOffPattern",
    "layoutNumberTwice",
]
DRAWN = ("Label", "Text", "Dimension", "Zone")
LABELLED = ("Door", "Window", "Opening")
USUAL_SHARE = 0.5
ALIKE_AT_LEAST = 3
MEASURED_PLACEHOLDER = "{MeasuredValue}"


class DrawingInput(Wire):
    stories: list[int] = []
    layers: list[str] = []
    kinds: list[FindingKind] = []
    limit: int = Field(200, ge=1, le=ROWS)


class Finding(Wire):
    kind: FindingKind
    guid: str | None
    type: str
    element_id: str | None
    story: int | None
    layer: str | None = None
    related: list[str] = []
    detail: dict[str, Any] = {}


@dataclass(frozen=True)
class Drawn:
    guid: str
    type: str
    element_id: str | None
    story: int | None
    layer: str
    details: dict

    def finding(self, kind: FindingKind, related: Iterable[str] = (), **detail: Any) -> Finding:
        return Finding(
            kind=kind,
            guid=self.guid,
            type=self.type,
            element_id=self.element_id,
            story=self.story,
            layer=self.layer,
            related=list(related),
            detail=detail,
        )


async def read_drawing(instance: Instance, wanted: DrawingInput) -> dict:
    layers = await layer_names(instance)
    if unknown := set(wanted.layers) - set(layers.values()):
        raise CallFailed("invalid", f"There is no layer {min(unknown)}.")
    drawn = await _drawn(instance, wanted, layers)
    of_type = {kind: [one for one in drawn if one.type == kind] for kind in (*DRAWN, *LABELLED)}
    dimensions = await read_dimensions(instance, [one.guid for one in of_type["Dimension"]])
    scale = (await instance.archicad.call("app_get_current_window_drawing_scale"))["scale"]
    layouts = await read_layouts(instance)
    findings = await asyncio.to_thread(
        lambda: [
            *_label_findings(of_type["Label"]),
            *_dimension_findings(of_type["Dimension"], dimensions),
            *_overlaps([*of_type["Label"], *of_type["Text"]], scale),
            *_unlabelled([one for kind in LABELLED for one in of_type[kind]], of_type["Label"]),
            *_zone_findings(of_type["Zone"]),
            *_layout_findings(layouts.values()),
        ]
    )
    chosen = [one for one in findings if not wanted.kinds or one.kind in wanted.kinds]
    return {
        "findings": [one.model_dump(by_alias=True) for one in chosen[: wanted.limit]],
        "total": len(chosen),
        "counts": dict(Counter(one.kind for one in chosen)),
        "looked": {kind: len(found) for kind, found in of_type.items()} | {"Layout": len(layouts)},
    }


async def _drawn(instance: Instance, wanted: DrawingInput, layers: dict[int, str]) -> list[Drawn]:
    guids = await _guids(instance, wanted.stories)
    details = await read_details(instance, guids)
    found = (
        Drawn(guid, one["type"], one["id"] or None, int(one["floorIndex"]), layers[one["layerIndex"]], one["details"])
        for guid, one in details.items()
    )
    return [one for one in found if not wanted.layers or one.type in LABELLED or one.layer in wanted.layers]


async def _guids(instance: Instance, stories: Sequence[int]) -> list[str]:
    chosen = {"types": [*DRAWN, *LABELLED]} | ({"floorIndices": list(stories)} if stories else {})
    guids: list[str] = []
    while True:
        asked = {"databases": FLOOR_PLAN, "columns": HEAD_COLUMNS, "filter": chosen}
        page = await instance.archicad.everything(
            "elements_get_element_table", {**asked, "offset": len(guids), "limit": TABLE_ROWS}, "rows"
        )
        guids.extend(row[0].upper() for row in page["rows"])
        if not page["rows"] or len(guids) >= page["totalRowCount"]:
            return guids


def _label_findings(labels: Sequence[Drawn]) -> Iterator[Finding]:
    alike: dict[tuple, list[Drawn]] = defaultdict(list)
    for one in labels:
        if owner_guid(one.details) is None:
            yield one.finding("labelWithoutElement", text=_text(one))
        elif one.details["labelClass"] == "Text" and "rawText" in one.details:
            alike[one.layer, one.details.get("ownerElementType")].append(one)
    for group in alike.values():
        following = sum(shows_model_values(one.details) for one in group)
        if following >= ALIKE_AT_LEAST and following / len(group) >= USUAL_SHARE:
            for one in group:
                if not shows_model_values(one.details):
                    yield one.finding("labelTextTyped", [owner_guid(one.details)], text=_text(one))


def _dimension_findings(dimensions: Sequence[Drawn], data: dict[str, dict]) -> Iterator[Finding]:
    for one in dimensions:
        points = data.get(one.guid, {}).get("witnessPoints", [])
        loose = [at for at, point in enumerate(points) if "baseElementId" not in point]
        if loose:
            related = dict.fromkeys(
                point["baseElementId"]["guid"].upper() for point in points if "baseElementId" in point
            )
            yield one.finding("dimensionPointLoose", related, points=len(points), loose=loose)
        for at, point in enumerate(points):
            if point["content"] == CUSTOM_TEXT and MEASURED_PLACEHOLDER not in point["customText"]:
                measured = round(point["dimensionValue"], 4)
                yield one.finding("dimensionTextTyped", index=at, text=point["customText"], measured=measured)


def _overlaps(texts: Sequence[Drawn], scale: float) -> Iterator[Finding]:
    by_guid = {one.guid: one for one in texts}
    sheets: dict[tuple, list] = defaultdict(list)
    for one in texts:
        if box := text_box(one.guid, one.details, scale):
            sheets[one.story, one.layer].append(box)
    for boxes in sheets.values():
        for first, second, share in overlapping(boxes):
            one, other = by_guid[first.guid], by_guid[second.guid]
            yield one.finding("textsOverlap", [other.guid], text=_text(one), otherText=_text(other), share=share)


def _unlabelled(elements: Sequence[Drawn], labels: Sequence[Drawn]) -> Iterator[Finding]:
    owners = {owner_guid(one.details) for one in labels}
    alike: dict[tuple, list[Drawn]] = defaultdict(list)
    for one in elements:
        alike[one.story, one.type].append(one)
    for group in alike.values():
        labelled = sum(one.guid in owners for one in group)
        if labelled >= ALIKE_AT_LEAST and labelled / len(group) >= USUAL_SHARE:
            for one in group:
                if one.guid not in owners:
                    yield one.finding("elementWithoutLabel", labelled=labelled, alike=len(group))


def _zone_findings(zones: Sequence[Drawn]) -> Iterator[Finding]:
    by_number: dict[str, list[Drawn]] = defaultdict(list)
    by_story: dict[int | None, list[Drawn]] = defaultdict(list)
    for one in zones:
        by_story[one.story].append(one)
    for one in zones:
        name, number = one.details["name"].strip(), one.details["numberStr"].strip()
        if not name or not number:
            yield one.finding("zoneWithoutName", name=name, number=number)
        if number:
            by_number[number].append(one)
        if not _holds_stamp(one, one):
            hosts = [other for other in by_story[one.story] if other is not one and _holds_stamp(other, one)]
            if hosts:
                named = [other.details["name"] for other in hosts]
                yield one.finding(
                    "zoneStampInOtherZone", [other.guid for other in hosts], name=name, number=number, standsIn=named
                )
    for number, group in by_number.items():
        if len(group) > 1:
            others = [one.guid for one in group[1:]]
            yield group[0].finding(
                "zoneNumberTwice", others, number=number, names=[one.details["name"] for one in group]
            )


def _holds_stamp(zone: Drawn, stamped: Drawn) -> bool:
    outline = [(corner["x"], corner["y"]) for corner in zone.details.get("polygonOutline", [])]
    stamp = stamped.details["stampPosition"]
    return is_inside((stamp["x"], stamp["y"]), outline)


def _layout_findings(layouts: Iterable[Layout]) -> Iterator[Finding]:
    folders: dict[str, list[Layout]] = defaultdict(list)
    for one in layouts:
        folders[one.folder].append(one)
    numbers = repeated(one.number for group in folders.values() for one in group)
    for group in folders.values():
        for at, examples in off_pattern([one.name for one in group]).items():
            yield _layout_finding("layoutNameOffPattern", group[at], likeTheOthers=examples)
        for one in group:
            if one.number in numbers:
                yield _layout_finding("layoutNumberTwice", one)


def _layout_finding(kind: FindingKind, layout: Layout, **detail: Any) -> Finding:
    place = {LAYOUT_NAME: layout.name, LAYOUT_NUMBER: layout.number, "folder": layout.folder}
    named = {"navigatorItemId": layout.guid, **place, **detail}
    return Finding(kind=kind, guid=None, type="Layout", element_id=layout.number, story=None, detail=named)


def _text(one: Drawn) -> str:
    return one.details.get("text", "").strip()
