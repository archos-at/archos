import logging
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from math import isclose
from typing import Any

from cad_connector.change_plan import DRY_RUN, PlannedStep, Untold
from cad_connector.command_policy import command_policy
from cad_connector.element_details import attribute_kind
from cad_connector.instances import Instance
from cad_connector.shown_fields import ShownFields
from cad_connector.step_schema import holds_reference
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
NAVIGATOR = "navigator_get_navigator_item_tree"
MAPS = ("ProjectMap", "PublicViewMap", "LayoutBook")
IN_THE_NAVIGATOR = {
    "LayoutItem": "Layout",
    "MasterLayoutItem": "Layout",
    "SubSetItem": "LayoutSubset",
    "StoryItem": "Story",
}
SAID_AS = {"id": "identifier", "uiId": "identifier"}
COLOR = {"red", "green", "blue"}
MISSING = object()
WHOLE = ""


@dataclass(frozen=True)
class Counterpart:
    """What a command sets and the read that answers it. Without `found_key` it answers in the order it was asked."""

    kind: str
    read: str
    wanted: str = ""
    fields: str = ""
    key: str = ""
    asks: Callable[[Sequence[dict]], dict] = lambda items: {}
    found: str = ""
    found_fields: str = ""
    found_key: str = ""
    name: str = "name"
    same: Mapping[str, str] = field(default_factory=dict)
    says: Mapping[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Standing:
    step: int
    item: int
    key: str
    kind: str
    name: str | None
    field: str
    before: Any
    after: Any

    @property
    def label(self) -> str:
        return " ".join(filter(None, (self.kind, self.name, self.field)))


def _listing(into: str, item_key: str, as_key: str | None = None) -> Callable[[Sequence[dict]], dict]:
    return lambda items: {into: [{as_key or item_key: one[item_key]} for one in items]}


def _values(into: str, item_key: str) -> Callable[[Sequence[dict]], dict]:
    return lambda items: {into: [one[item_key] for one in items]}


def _layouts(items: Sequence[dict]) -> dict:
    names = {"layoutDatabaseId": "databaseId", "layoutNavigatorItemId": "navigatorItemId"}
    return {"layoutDatabaseIds": [{names[key]: one[key] for key in names if key in one} for one in items]}


STORIES = Counterpart("Story", "project_get_stories", found="stories", found_key="index")
PENS = Counterpart(
    "Pen",
    "attributes_get_pens",
    "pens",
    key="index",
    asks=_values("indices", "index"),
    found="pens",
    name="index",
    says={"width": "penWidth", "color": "penColor"},
)
COUNTERPARTS: Mapping[str, Counterpart] = {
    "ModifyStory": replace(STORIES, key="storyIndex"),
    "SetStories": replace(STORIES, wanted="stories", key="index"),
    "SetProjectNotes": Counterpart("Project", "project_get_project_notes", name=""),
    "SetProjectInfoField": Counterpart(
        "ProjectInfoField",
        "project_get_project_info_fields",
        key="projectInfoId",
        found="fields",
        found_key="projectInfoId",
        name="projectInfoName",
    ),
    "SetProjectPreferences": Counterpart("Project", "project_get_project_preferences", name=""),
    "SetGeoLocation": Counterpart("Project", "project_get_geo_location", name=""),
    "SetLayoutSettings": Counterpart(
        "Layout",
        "navigator_get_layout_settings",
        "layoutsData",
        key="layoutDatabaseId|layoutNavigatorItemId",
        asks=_layouts,
        found="layoutSettings",
        name="layoutName",
        same={"showMasterBelow": "displayMasterLayoutBelow"},
    ),
    "ChangeLayoutSubsetSettings": Counterpart(
        "LayoutSubset",
        "navigator_get_layout_subset_settings",
        "subsets",
        "settings",
        "navigatorItemId",
        _listing("navigatorItemIds", "navigatorItemId"),
        "subsetSettings",
    ),
    "SetViewSettings": Counterpart(
        "View",
        "navigator_get_view_settings",
        "navigatorItemIdsWithViewSettings",
        "viewSettings",
        "navigatorItemId",
        _listing("navigatorItemIds", "navigatorItemId"),
        "viewSettings",
        name=NAVIGATOR,
    ),
    "RenameNavigatorItem": Counterpart(
        "View", NAVIGATOR, key="navigatorItemId", name=NAVIGATOR, same={"newName": "name", "newId": "uiId"}
    ),
    "Set3DDocumentSettings": Counterpart(
        "3DDocument",
        "navigator_get3_d_document_settings",
        fields="settings",
        key="navigatorItemId",
        asks=lambda items: {"navigatorItemId": items[0]["navigatorItemId"]},
        found_fields="settings",
        name=NAVIGATOR,
    ),
    "Change3DStyles": Counterpart(
        "3DStyle",
        "navigator_get3_d_style_details",
        "styles",
        key="name",
        asks=_values("names", "name"),
        found="styles",
        found_key="name",
    ),
    "ModifyPens": replace(PENS, found_key="index"),
    "SetPens": replace(PENS, found_key="index"),
    "SetLayerOfElementDefaults": Counterpart(
        "ElementDefault",
        "attributes_get_layer_of_element_defaults",
        "layersOfElementDefaults",
        key="elementType",
        asks=_values("elementTypes", "elementType"),
        found="layersOfElementDefaults",
        found_key="elementType",
        name="",
    ),
    "UpdateClassificationItems": Counterpart(
        "ClassificationItem",
        "classifications_get_details_of_classification_items",
        "classificationItems",
        key="classificationItemId",
        asks=_listing("classificationItemIds", "classificationItemId"),
        found="classificationItems",
        found_fields="classificationItem",
    ),
    "UpdateClassificationSystems": Counterpart(
        "ClassificationSystem",
        "classifications_get_all_classification_systems",
        "classificationSystems",
        key="classificationSystemId",
        found="classificationSystems",
        found_key="classificationSystemId",
    ),
    "UpdatePropertyGroups": Counterpart(
        "PropertyGroup",
        "properties_get_property_groups",
        "propertyGroups",
        key="propertyGroupId",
        asks=_listing("propertyGroupIds", "propertyGroupId"),
        found="propertyGroups",
        found_fields="propertyGroup",
    ),
    "ModifyGraphicOverrideCombinations": Counterpart(
        "GraphicOverrideCombination",
        "attributes_get_graphic_override_combinations",
        "graphicOverrideCombinations",
        key="graphicOverrideCombinationId",
        found="graphicOverrideCombinations",
        found_key="graphicOverrideCombinationId",
    ),
    "ModifyGraphicOverrideRules": Counterpart(
        "GraphicOverrideRule",
        "attributes_get_graphic_override_rules",
        "graphicOverrideRules",
        key="graphicOverrideRuleId",
        asks=lambda items: {"includeCriterion": False},
        found="graphicOverrideRules",
        found_key="graphicOverrideRuleId",
    ),
    "ModifyRevisionIssues": Counterpart(
        "RevisionIssue",
        "revisions_get_revision_issues",
        "revisionIssues",
        key="revisionIssueId",
        found="revisionIssues",
        found_key="revisionIssueId",
        name="id",
    ),
    "RenameDesignOptions": Counterpart(
        "DesignOption",
        "design_options_get_design_options",
        "designOptions",
        key="designOptionId",
        found="designOptions",
        found_key="designOptionId",
    ),
    "RenameDesignOptionSets": Counterpart(
        "DesignOptionSet",
        "design_options_get_design_option_sets",
        "designOptionSets",
        key="designOptionSetId",
        found="designOptionSets",
        found_key="designOptionSetId",
    ),
    "RenameDesignOptionCombinations": Counterpart(
        "DesignOptionCombination",
        "design_options_get_design_option_combinations",
        "designOptionCombinations",
        key="designOptionCombinationId",
        found="designOptionCombinations",
        found_key="designOptionCombinationId",
    ),
    "RenameProjectInfoGroups": Counterpart(
        "ProjectInfoGroup",
        "project_get_project_info_groups",
        "projectInfoGroups",
        key="projectInfoGroupId",
        found="projectInfoGroups",
        found_key="projectInfoGroupId",
    ),
    "ModifyElectricalProjectSettings": Counterpart("Project", "mep_get_electrical_project_settings", name=""),
    "SetDocumentFrom3DDefaults": Counterpart("3DDocument", "navigator_get_document_from3_d_defaults", name=""),
    "SetZoneLabelingSettings": Counterpart(
        "Project",
        "elements_get_zone_labeling_settings",
        name="",
        same={"automaticLabeling": "isAutomaticLabelingOn", "favoriteName": "selectedFavoriteName"},
    ),
}


@dataclass(frozen=True)
class Renaming:
    kind: str
    wanted: str
    old: str
    new: str = "newName"


RENAMINGS: Mapping[str, Renaming] = {
    "RenameFavorites": Renaming("Favorite", "renames", "oldName"),
    "RenameFavoriteFolder": Renaming("FavoriteFolder", "", "path"),
    "RenameAttributeFolders": Renaming("AttributeFolder", "attributeFolders", "path"),
    "RenameGraphicOverrideRuleGroups": Renaming("GraphicOverrideRuleGroup", "ruleGroups", "name"),
}


@dataclass(frozen=True)
class StandingSettings:
    rows: tuple[Standing, ...] = ()
    read: frozenset[int] = frozenset()
    unknown: frozenset[tuple[int, int, str]] = frozenset()

    def of(self, one: Untold) -> list[Standing]:
        return [row for row in self.rows if (row.step, row.item) == (one.step.number, one.item)]

    def says_all_of(self, one: Untold) -> bool:
        place = (one.step.number, one.item)
        return one.step.number in self.read and all(unknown[:2] != place for unknown in self.unknown)

    def took(self, asked: Standing) -> bool | None:
        if (
            asked.step not in self.read
            or {(asked.step, asked.item, one) for one in (asked.field, WHOLE)} & self.unknown
        ):
            return None
        return self.instead_of(asked) is None

    def instead_of(self, asked: Standing) -> Any:
        place = (asked.step, asked.item, asked.field)
        return next((one.before for one in self.rows if (one.step, one.item, one.field) == place), None)


async def standing_settings(instance: Instance, steps: Iterable[PlannedStep]) -> StandingSettings:
    """What the project says now where a step sets something that is no element, field by field."""
    rows: list[Standing] = []
    read: set[int] = set()
    unknown: set[tuple[int, int, str]] = set()
    for step in steps:
        if step.title in RENAMINGS:
            read.add(step.number)
            rows += _renamed(step, RENAMINGS[step.title])
            continue
        try:
            pairs = await _pairs(instance, step)
        except CallFailed as error:
            log.info("%s was not compared with what stands: %s", step.title, error.code)
            continue
        if pairs is None:
            continue
        way = COUNTERPARTS[step.title]
        read.add(step.number)
        shown = await ShownFields.reading(instance, _kinds(pairs))
        for at, one in enumerate(pairs):
            if one.found is None:
                unknown.add((step.number, at, WHOLE))
                continue
            for field_read, before, after in _compared(one.wanted, one.found, way.same, shown):
                path = (SAID_AS | way.says).get(field_read, field_read)
                if MISSING in (before, after):
                    unknown.add((step.number, at, path))
                else:
                    rows.append(Standing(step.number, at, one.key, one.kind, one.name, path, before, after))
    return StandingSettings(tuple(rows), frozenset(read), frozenset(unknown))


def _renamed(step: PlannedStep, way: Renaming) -> Iterator[Standing]:
    for at, one in enumerate(step.params[way.wanted] if way.wanted else [step.params]):
        old = one[way.old][-1] if isinstance(one[way.old], list) else one[way.old]
        yield Standing(step.number, at, old, way.kind, old, "name", old, one[way.new])


@dataclass(frozen=True)
class Pair:
    wanted: dict
    found: dict | None
    key: str
    kind: str
    name: str | None


async def _pairs(instance: Instance, step: PlannedStep) -> list[Pair] | None:
    way = COUNTERPARTS.get(step.title)
    if way is None or holds_reference(step.params):
        return None
    if command_policy().why_not_offered(way.read, instance.version) is not None:
        return None
    items = step.params.get(way.wanted) if way.wanted else [step.params]
    if not items or (way.wanted and step.params.keys() - {way.wanted, DRY_RUN}):
        return None
    tree = await _navigator(instance) if NAVIGATOR in (way.read, way.name) else {}
    if way.read == NAVIGATOR:
        found = [tree.get(_guid(one[way.key])) for one in items]
    else:
        found = _found(way, items, await instance.archicad.call(way.read, way.asks(items) or None))
    return [
        Pair(_own_fields(way, one), there, _key(way, one), _kind(way, one, tree), _name(way, one, there, tree))
        for one, there in zip(items, found, strict=True)
    ]


def _found(way: Counterpart, items: Sequence[dict], answer: dict) -> list[dict | None]:
    listed = answer.get(way.found, []) if way.found else [answer]
    there = [_inner(one, way.found_fields) for one in listed]
    if way.found_key:
        by_key = {_guid(one[way.found_key]): one for one in there if one and way.found_key in one}
        return [by_key.get(_guid(one.get(way.key))) for one in items]
    return there if len(there) == len(items) else [None] * len(items)


def _inner(one: dict, path: str) -> dict | None:
    return one.get(path) if path else one


def _own_fields(way: Counterpart, item: dict) -> dict:
    kept = item.get(way.fields, {}) if way.fields else item
    return {name: value for name, value in kept.items() if name not in (*way.key.split("|"), DRY_RUN)}


def _key(way: Counterpart, item: dict) -> str:
    return " ".join(str(_guid(item[one])) for one in way.key.split("|") if one in item)


def _kind(way: Counterpart, item: dict, tree: Mapping[Any, dict]) -> str:
    found = tree.get(_guid(item[way.key])) if way.read == NAVIGATOR else None
    return IN_THE_NAVIGATOR.get(found["type"], way.kind) if found else way.kind


def _name(way: Counterpart, item: dict, found: dict | None, tree: Mapping[Any, dict]) -> str | None:
    if way.name == NAVIGATOR:
        found = tree.get(_guid(item[way.key]))
        return found["name"] if found else None
    name = (found or {}).get(way.name) if way.name else None
    return None if name is None else str(name)


def _guid(value: Any) -> Any:
    return value["guid"].upper() if isinstance(value, dict) and "guid" in value else value


async def _navigator(instance: Instance) -> dict[str, dict]:
    found: dict[str, dict] = {}
    for one in MAPS:
        try:
            answer = await instance.archicad.call(NAVIGATOR, {"navigatorMapId": one})
        except CallFailed as error:
            if error.code not in ("archicad", "refused"):
                raise
            continue
        found |= {_guid(item["navigatorItemId"]): item for item in _items(answer["navigatorItemTree"])}
    return found


def _items(item: dict) -> Iterator[dict]:
    if "navigatorItemId" in item:
        yield item
    for one in item.get("children", ()):
        yield from _items(one["navigatorItem"])


def _kinds(pairs: Sequence[Pair]) -> set[str]:
    leaves = (leaf for one in pairs for leaf in _leaves(one.wanted))
    return {kind for path, value in leaves if _is_id(value) and (kind := attribute_kind(path))}


def _is_id(value: Any) -> bool:
    return isinstance(value, dict) and set(value) in ({"guid"}, {"attributeId"})


def _leaves(node: Mapping[str, Any], path: str = "") -> Iterator[tuple[str, Any]]:
    for name, value in node.items():
        at = f"{path}.{name}" if path else name
        if isinstance(value, dict) and not _is_id(value) and set(value) != COLOR:
            yield from _leaves(value, at)
        else:
            yield at, value


def _compared(wanted: dict, found: dict, same: Mapping[str, str], shown: ShownFields) -> Iterator[tuple[str, Any, Any]]:
    there = dict(_leaves(found))
    for path, value in _leaves(wanted):
        other = same.get(path, path)
        before = there.get(other, MISSING)
        if before is not MISSING and _same(before, value):
            continue
        yield other, _told(shown, path, before), _told(shown, path, value)


def _told(shown: ShownFields, path: str, value: Any) -> Any:
    if value is MISSING or value is None or isinstance(value, list):
        return MISSING
    if not isinstance(value, dict):
        return round(value, 6) if isinstance(value, float) else value
    if set(value) == COLOR:
        return "#" + "".join(f"{round(255 * value[one]):02X}" for one in ("red", "green", "blue"))
    guid = value.get("attributeId", value)
    return shown.value(path, guid) or MISSING if attribute_kind(path) else MISSING


def _same(one: Any, other: Any) -> bool:
    if isinstance(one, int | float) and isinstance(other, int | float):
        return isclose(one, other, abs_tol=1e-6)
    return one == other
