from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

from cad_connector.attribute_names import COMPOSITE, COMPOSITE_KEY
from cad_connector.change_plan import Plan
from cad_connector.change_rows import AnnouncedRow
from cad_connector.element_details import is_number, leaves_of, same
from cad_connector.element_drafts import ElementDraft
from cad_connector.hosted_openings import HOSTED, hosted_openings
from cad_connector.instances import Instance
from cad_connector.property_catalogue import UNITS, Property
from cad_connector.story_plans import (
    named_zones,
    read_builds,
    read_plans,
    unless_it_fails,
    unlike_others,
    zones_behind,
)
from cad_connector.values_after import NOTHING_READ, ValuesAfter
from cad_connector.wall_sections import section_after, section_of
from cad_connector.zone_areas import FaceMove, area_change, face_moves, measured_change

SIZED = ("compositeId", "thickness", "begThickness", "endThickness", "buildingMaterialId", "structureType")
THICK = ("thickness", "begThickness", "endThickness", "offsetFromOutside")
FACES = ("outerFace", "innerFace")
MOVED = 0.0005
SILL_PROPERTY = "WindowDoor_SillHeightFromAnchor"
BEGINS = ("begCoordinate.x", "begCoordinate.y")
STANDS = (*BEGINS, "endCoordinate.x", "endCoordinate.y", "arcAngle")


async def with_sections(instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow]) -> list[AnnouncedRow]:
    """Puts the thickness and the faces before and after beside the first row that changes the build of an element."""
    resized = {guid: one for guid, one in plan.drafts.items() if one.told.keys() & set(SIZED)}
    if not resized:
        return list(rows)
    named = {leaves.get("compositeId") for one in resized.values() for leaves in (one.before, one.after)}
    guids = sorted(one for one in named if isinstance(one, str))
    builds = await unless_it_fails("the layers of a composite", read_builds(instance, guids)) or {}
    sections = {}
    for guid, draft in resized.items():
        section = {"before": section_of(draft.before), "after": section_after(draft.before, draft.after, builds)}
        if section["before"] and section["after"]:
            sections[guid] = section
            draft.expect_thickness(section["after"]["thickness"])
    return [_with_section(one, sections) for one in rows]


def _with_section(one: AnnouncedRow, sections: dict[str, dict]) -> AnnouncedRow:
    if one.change is None or one.change.path not in SIZED or one.change.guid not in sections:
        return one
    section = sections.pop(one.change.guid)
    return replace(one, row=one.row.model_copy(update={"section": section}))


async def zones_left_behind(instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow]) -> dict[str, dict] | None:
    """The zones whose area the change leaves out of date, or None where it touches no outline that is known."""
    redrawn = _redrawn_zones_with_their_old_area(plan, rows)
    beside = await _zones_beside_moving_faces(instance, plan, rows)
    return beside if beside is None and not redrawn else (beside or {}) | redrawn


def _redrawn_zones_with_their_old_area(plan: Plan, rows: Sequence[AnnouncedRow]) -> dict[str, dict]:
    changed = {one.row.guid for one in rows if one.row.action == "modify"}
    drafts = {
        guid: one
        for guid, one in plan.drafts.items()
        if one.kind == "Zone" and guid in changed and any(path.startswith("geometry.") for path in one.told)
    }
    return {guid: plan.details[guid] | {"area": measured_change(one.before, one.after)} for guid, one in drafts.items()}


async def _zones_beside_moving_faces(
    instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow]
) -> dict[str, dict] | None:
    walls = [(one.before.get("floorIndex"), one.before, FACES) for one in _displaced(plan, rows)]
    walls += [
        (one.row.story, plan.drafts[one.row.guid].before, moving)
        for one in rows
        if one.row.section and one.row.story is not None and (moving := _moving(one.row.section))
    ]
    if not walls:
        return None
    found = await unless_it_fails("the zones behind a wall", zones_behind(instance, walls))
    if found is None:
        return None
    moves = _face_moves(plan, rows)
    return {guid: one | _area(leaves_of(one), moves) for guid, one in found.items()}


def _area(zone: Mapping[str, Any], moves: Sequence[FaceMove]) -> dict[str, Any]:
    told = area_change(zone, moves)
    return {"area": told} if told else {}


def _face_moves(plan: Plan, rows: Sequence[AnnouncedRow]) -> list[FaceMove]:
    gone = {one.row.guid for one in rows if one.row.action == "delete"}
    built = {one.row.guid: one.row.section["after"] for one in rows if one.row.section and one.row.section.get("after")}
    walls = [
        guid for guid in dict.fromkeys([*(one.guid for one in _displaced(plan, rows)), *built]) if guid not in gone
    ]
    drafts = [(plan.drafts[guid], built.get(guid)) for guid in walls if guid in plan.drafts]
    return [move for draft, section in drafts for move in face_moves(draft.before, draft.after, section)]


def _displaced(plan: Plan, rows: Sequence[AnnouncedRow]) -> list[ElementDraft]:
    gone = {one.row.guid for one in rows if one.row.action == "delete"}
    return [
        one for guid, one in plan.drafts.items() if one.kind == "Wall" and (guid in gone or not _keeps(one, STANDS))
    ]


def _keeps(one: ElementDraft, names: Sequence[str]) -> bool:
    return all(same(one.before.get(name), one.after.get(name)) for name in names)


async def _carried(instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow]) -> list[dict]:
    told = {one.row.guid for one in rows}
    gone = {one.row.guid for one in rows if one.row.action == "delete"}
    hosts = {
        guid: one
        for guid, one in plan.drafts.items()
        if one.kind in HOSTED and guid not in gone and (any(one.shift) or one.turned or not _keeps(one, BEGINS))
    }
    found = await hosted_openings(instance, hosts) if hosts else {}
    counts = {kind: len(set(guids) - told) for kind, guids in found.items()}
    return [{"type": kind, "count": count} for kind, count in counts.items() if count]


def _named_fields(plan: Plan, shown: Sequence[Property]) -> dict[str, dict]:
    """What Archicad calls the properties the change writes, and what it measures them in."""
    written = {one.prop.key: one.prop for one in plan.changing}
    as_shown = {one.key: one for one in shown if one.key not in written}
    return {
        key: {"name": one.shown_name, "measure": one.base_type if one.base_type in UNITS else None}
        for key, one in (written | as_shown).items()
    }


def _moving(section: Mapping[str, Mapping[str, float]]) -> list[str]:
    before, after = section["before"], section["after"]
    return [one for one in FACES if one in before and one in after and abs(after[one] - before[one]) > MOVED]


async def pictures_of(
    instance: Instance,
    plan: Plan,
    rows: Sequence[AnnouncedRow],
    zones: Mapping[str, dict] | None,
    values: ValuesAfter = NOTHING_READ,
    values_read: Mapping[str, int] | None = None,
) -> dict[str, Any]:
    marked = {one.row.guid: one.row.story for one in rows if one.row.guid}
    identities = values.identities(marked)
    shown = [one.computed.read.prop for one in rows if one.computed]
    named = {key for own in identities.values() for key in own}
    shown += [one.prop for one in values.reads if one.prop.key in named]
    there = {
        guid: one.after | {name: one.before[name] for name in THICK if name in one.before}
        for guid, one in plan.drafts.items()
    }
    for one in plan.changing:
        if one.prop.key == SILL_PROPERTY and is_number(one.after):
            there[one.guid] = there.get(one.guid, {}) | {"sillHeight": one.after}
    drawn = await read_plans(instance, marked, plan.details, plan.creations, there)
    composites = await unless_it_fails("the composites", _named_composites(instance, plan, rows))
    carried = await unless_it_fails("the openings that go along", _carried(instance, plan, rows))
    found = {
        "plan": drawn and drawn.plan,
        "furtherPlans": (drawn and drawn.further) or None,
        "unlike": unlike_others(drawn.details if drawn else plan.details, marked),
        "composites": composites or None,
        "fields": _named_fields(plan, shown) or None,
        "identities": identities or None,
        "valuesRead": values_read,
        "carried": carried or None,
        "outdatedZones": None if zones is None else named_zones(zones),
    }
    return {name: value for name, value in found.items() if value is not None}


async def _named_composites(instance: Instance, plan: Plan, rows: Sequence[AnnouncedRow]) -> dict[str, dict]:
    named: set[Any] = set()
    for row in (one.row for one in rows):
        if row.field == COMPOSITE_KEY:
            named |= {row.before, row.after}
        elif row.action == "create" and isinstance(row.after, dict):
            named.add(row.after.get(COMPOSITE_KEY))
        elif row.kept and row.type == COMPOSITE:
            named.add(row.element_id)
    names = sorted(one for one in named if isinstance(one, str))
    if not names:
        return {}
    known = (await instance.attributes(COMPOSITE)).by_name
    builds = await read_builds(instance, [known[name].guid for name in names if name in known])
    found = {name: known[name].guid for name in names if name in known and known[name].guid in builds}
    new = {one.guid for one in plan.made}
    return {name: builds[guid].drawn() | ({"isNew": True} if guid in new else {}) for name, guid in found.items()}
