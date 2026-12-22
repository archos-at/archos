from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any

from cad_connector.change_plan import Plan, Setting
from cad_connector.created_elements import Creation
from cad_connector.element_details import attributes_in, exists, read_details, row_of
from cad_connector.element_drafts import FieldChange
from cad_connector.instances import Instance
from cad_connector.shown_fields import ShownFields, kinds_of
from cad_connector.wire import ChangeRow, ElementRow


@dataclass(frozen=True)
class AnnouncedRow:
    """A row of the preview, with what it was made from, so that it can be measured after the change ran."""

    row: ChangeRow
    change: FieldChange | None = None
    setting: Setting | None = None
    creation: Creation | None = None


async def announced_rows(
    instance: Instance, plan: Plan, results: Sequence[dict]
) -> tuple[list[AnnouncedRow], dict[str, dict]]:
    """The rows of a preview, and the details of what is deleted along with what the steps delete."""
    changes = [change for draft in plan.drafts.values() for change in draft.changes()]
    kinds = kinds_of(changes) | {kind for one in plan.creations for kind, _, _ in attributes_in(dict(one.given))}
    shown = await ShownFields.reading(instance, kinds)
    deleted = dict.fromkeys(guid for step in plan.steps if step.action == "delete" for guid in step.touched())
    dependents = [guid for guid in _dependents(results) if guid not in deleted]
    gone = await read_details(instance, dependents)
    rows = [
        *(AnnouncedRow(one.row(shown), creation=one) for one in plan.creations),
        *(AnnouncedRow(element_row(plan.elements.get(guid), guid, "delete")) for guid in deleted),
        *(AnnouncedRow(element_row(row_of(guid, one), guid, "delete")) for guid, one in gone.items() if exists(one)),
        *_untold_rows(plan),
        *(
            AnnouncedRow(shown.row(one, plan.elements[one.guid]), change=one)
            for one in changes
            if one.guid not in deleted
        ),
        *_property_rows(plan),
    ]
    return rows, gone


def _dependents(results: Iterable[dict]) -> list[str]:
    found = (one for response in results for one in response.get("deletedDependentElements", []))
    return list(dict.fromkeys(one["elementId"]["guid"].upper() for one in found))


def _untold_rows(plan: Plan) -> list[AnnouncedRow]:
    named = dict.fromkeys(one.guid for one in plan.untold if one.guid)
    unnamed = [one for one in plan.untold if not one.guid]
    return [
        *(AnnouncedRow(element_row(plan.elements.get(guid), guid, "modify")) for guid in named),
        *(AnnouncedRow(element_row(None, None, "modify", field=one.step.title)) for one in unnamed),
    ]


def _property_rows(plan: Plan) -> list[AnnouncedRow]:
    return [
        AnnouncedRow(
            element_row(
                plan.elements.get(one.guid),
                one.guid,
                "set",
                field=one.prop.key,
                before=one.before,
                after=one.after,
                **one.statuses,
            ),
            setting=one,
        )
        for one in plan.changing
    ]


def element_row(known: ElementRow | None, guid: str | None, action: str, **fields: Any) -> ChangeRow:
    if known is None:
        return ChangeRow(guid=guid, type=None, element_id=None, story=None, action=action, **fields)
    return ChangeRow(
        guid=guid, type=known.type, element_id=known.element_id, story=known.story, action=action, **fields
    )
