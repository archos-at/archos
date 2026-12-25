from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal, cast

from cad_connector.element_details import is_number, read_details
from cad_connector.instances import Instance
from cad_connector.wire import ElementRow, MeasuredFrom, Reference

type Rule = Reference | Literal["anchor", "homeStory"]

ANCHOR: Rule = "anchor"
HOME_STORY: Rule = "homeStory"
FIELD_RULES: dict[str, Rule] = {
    "sillHeight": ANCHOR,
    "zCoordinate": "projectZero",
    "bottomOffset": HOME_STORY,
    "level": HOME_STORY,
}
KEY_ENDING_RULES: dict[str, Rule] = {
    "FromAnchor": ANCHOR,
    "ToProjectZero": "projectZero",
    "ToSeaLevel": "seaLevel",
    "ToHomeStory": HOME_STORY,
}
ANCHORS: dict[str, Reference] = {
    "SillToWallBottom": "wallBase",
    "HeaderToWallBottom": "wallBase",
    "SillToWallTop": "wallTop",
    "HeaderToWallTop": "wallTop",
    "SillToStory": "story",
    "HeaderToStory": "story",
}
ANCHORED_TYPES = ("Window", "Door")


def rule_of(field: str | None) -> Rule | None:
    """What a field or a property key says it counts from; Archicad names its own built-in heights so."""
    if not field:
        return None
    if field in FIELD_RULES:
        return FIELD_RULES[field]
    return next((rule for ending, rule in KEY_ENDING_RULES.items() if field.endswith(ending)), None)


def needs_anchor(fields: Iterable[str | None]) -> bool:
    return any(rule_of(one) == ANCHOR for one in fields)


@dataclass(frozen=True)
class HeightReferences:
    """What each height counts from: a sill from where its window is anchored, an offset from its own story."""

    stories: Mapping[int, str]

    @classmethod
    async def reading(cls, instance: Instance) -> "HeightReferences":
        return cls({one.index: one.name for one in await instance.stories()})

    def of(self, field: str | None, story: int | None, detail: Mapping[str, Any] | None) -> MeasuredFrom | None:
        rule = rule_of(field)
        if rule == HOME_STORY:
            return self._story(story)
        if rule == ANCHOR:
            return self._anchor(story, detail)
        return MeasuredFrom(point=cast(Reference, rule)) if rule else None

    def _story(self, index: int | None) -> MeasuredFrom | None:
        return None if index is None else MeasuredFrom(point="story", story=index, story_name=self.stories.get(index))

    def _anchor(self, story: int | None, detail: Mapping[str, Any] | None) -> MeasuredFrom | None:
        inner = (detail or {}).get("details")
        own = inner if isinstance(inner, Mapping) else {}
        point = ANCHORS.get(str(own.get("verticalLink")))
        if point != "story":
            return MeasuredFrom(point=point) if point else None
        linked = own.get("verticalLinkStoryIndex")
        return self._story(int(linked) if is_number(linked) else story)


async def with_references(
    instance: Instance, rows: Sequence[ElementRow], keys: Sequence[str]
) -> tuple[ElementRow, ...]:
    """Puts beside each height in a row what it counts from, reading where a window or door is anchored if asked."""
    measured = [key for key in keys if rule_of(key)]
    if not rows or not measured:
        return tuple(rows)
    references = await HeightReferences.reading(instance)
    anchored = [one.guid for one in rows if one.type in ANCHORED_TYPES] if needs_anchor(measured) else []
    details = await read_details(instance, anchored)
    return tuple(_referenced(one, measured, references, details.get(one.guid)) for one in rows)


def _referenced(
    row: ElementRow, keys: Sequence[str], references: HeightReferences, detail: Mapping[str, Any] | None
) -> ElementRow:
    told = [key for key in keys if row.values.get(key) is not None]
    found = {key: one for key in told if (one := references.of(key, row.story, detail))}
    return row.model_copy(update={"measured_from": found}) if found else row
