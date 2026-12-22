import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from hashlib import sha256
from typing import Any

from cad_connector.archicad_port import ConnectionLost, NoAnswer, canonical
from cad_connector.change_plan import Plan, PlannedStep, answered_items, item_label, make_plan, read_values
from cad_connector.element_reads import as_elements, read_rows
from cad_connector.instances import Instance
from cad_connector.product import PRODUCT_NAME
from cad_connector.wire import CHANGE_ROWS, ApplyInput, CallFailed, ChangeInput, ChangeRow, ElementRow

log = logging.getLogger(__name__)
EXECUTE = "app_execute_commands"
FINGERPRINT_FIELDS = ["elementId", "type", "id", "floorIndex", "layerIndex", "details"]
SPARE_SECONDS = 2.0
DRIFTED = "The model changed in Archicad since the preview. Nothing was written. Preview the change again."
OUTCOME_UNKNOWN = "The change was sent to Archicad, but no answer came back. Look at the model or its undo list."
Remaining = Callable[[], float]


@dataclass(frozen=True)
class Rehearsal:
    plan: Plan
    rows: tuple[ChangeRow, ...]
    basis: str

    @property
    def unchanged(self) -> int:
        return len(self.plan.settings) - len(self.plan.changing)

    def as_result(self) -> dict:
        return {
            "basis": self.basis,
            "changes": [one.model_dump(by_alias=True) for one in self.rows],
            "unchanged": self.unchanged,
        }


def undo_name(title: str) -> str:
    return f"{PRODUCT_NAME}: {title}"


async def rehearse(instance: Instance, wanted: ChangeInput, remaining: Remaining) -> Rehearsal:
    plan = await make_plan(instance, wanted)
    commands = plan.commands()
    results = await _dry_run(instance, plan, wanted.title, remaining) if commands else []
    rows = await _step_rows(instance, plan, results)
    rows.extend(_property_rows(plan))
    if len(rows) > CHANGE_ROWS:
        raise CallFailed("invalid", f"The change touches {len(rows)} items, more than {CHANGE_ROWS}. Split it.")
    seen = await _fingerprint(instance, plan, rows)
    read = [(one.guid, one.prop.key, one.before) for one in plan.settings]
    shown = [one.model_dump(by_alias=True) for one in rows]
    basis = canonical([instance.project_key, commands, shown, read, seen])
    return Rehearsal(plan, tuple(rows), sha256(basis.encode()).hexdigest())


async def _dry_run(instance: Instance, plan: Plan, title: str, remaining: Remaining) -> list[dict]:
    asked = {"commands": plan.commands(), "undoName": undo_name(title), "dryRun": True}
    try:
        answer = await instance.archicad.send(EXECUTE, {**asked}, None, remaining())
    except NoAnswer as error:
        raise CallFailed("timeout", "Archicad did not finish the rehearsal in time.") from error
    return _batch_results(plan, dict(answer.content))


def _batch_results(plan: Plan, answer: dict) -> list[dict]:
    results = answer["results"]
    if answer["success"]:
        return [one["response"] for one in results]
    failure = answer["failure"]
    if not answer.get("rolledBack"):
        raise CallFailed("invalid", failure["message"])
    at = failure["commandIndex"]
    refused = _refused_item(results[at]["response"]) if at < len(results) else None
    if refused is None:
        raise CallFailed("archicad", failure["message"])
    position, reason = refused
    raise CallFailed("archicad", f"Archicad refused {item_label(plan, at, position)}: {reason}")


def _refused_item(response: dict) -> tuple[int, str] | None:
    for at, item in answered_items(response):
        if "error" in item:
            return at, item["error"]["message"]
    return None


def _property_rows(plan: Plan) -> list[ChangeRow]:
    return [
        _row(plan.elements.get(one.guid), one.guid, "set", field=one.prop.key, before=one.before, after=one.after)
        for one in plan.changing
    ]


def _row(known: ElementRow | None, guid: str | None, action: str, **fields: Any) -> ChangeRow:
    if known is None:
        return ChangeRow(guid=guid, type=None, element_id=None, story=None, action=action, **fields)
    return ChangeRow(
        guid=guid, type=known.type, element_id=known.element_id, story=known.story, action=action, **fields
    )


async def _step_rows(instance: Instance, plan: Plan, results: Sequence[dict]) -> list[ChangeRow]:
    rows: list[ChangeRow] = []
    for step, response in zip(plan.steps, results, strict=False):
        if step.action == "create":
            rows.extend(_created_row(step, item) for item in step.items)
            continue
        rows.extend(_row(plan.elements.get(guid), guid, step.action) for guid in dict.fromkeys(step.touched()))
        unnamed = len(step.items) - len(step.touched())
        rows.extend(_row(None, None, step.action, field=step.title) for _ in range(unnamed))
        dependent = [one["elementId"]["guid"].upper() for one in response.get("deletedDependentElements", [])]
        rows.extend(_row(one, one.guid, "delete") for one in await read_rows(instance, dependent))
    return rows


def _created_row(step: PlannedStep, item: Any) -> ChangeRow:
    given = item if isinstance(item, dict) else {}
    name, story = given.get("id") or given.get("name"), given.get("floorIndex")
    return ChangeRow(
        guid=None,
        type=step.title.removeprefix("Create").removesuffix("s"),
        element_id=name if isinstance(name, str) else None,
        story=story if isinstance(story, int) else None,
        action="create",
    )


async def _fingerprint(instance: Instance, plan: Plan, rows: Sequence[ChangeRow]) -> list[dict]:
    in_steps = {guid for step in plan.steps for guid in step.touched()}
    removed = {one.guid for one in rows if one.action == "delete" and one.guid}
    guids = sorted(in_steps | removed)
    if not guids:
        return []
    asked = {"elements": as_elements(guids), "fields": FINGERPRINT_FIELDS}
    answer = await instance.archicad.everything("elements_get_details_of_elements", asked, "detailsOfElements")
    return answer["detailsOfElements"]


async def apply(instance: Instance, wanted: ApplyInput, remaining: Remaining) -> dict:
    budget = remaining()
    rehearsal = await rehearse(instance, wanted, remaining)
    if rehearsal.basis != wanted.basis:
        raise CallFailed("drift", DRIFTED)
    name = undo_name(wanted.title)
    plan = rehearsal.plan
    if not plan.commands():
        return {"changes": [], "verified": 0, "unverified": 0, "undoName": name}
    if remaining() < budget - remaining() + SPARE_SECONDS:
        raise CallFailed("timeout", "Too little time was left to run the change. Nothing was written.")
    results = await _run_once(instance, plan, name, remaining)
    instance.changed()
    rows = _with_created_guids(plan, rehearsal.rows, results)
    verified, shown = await _read_back(instance, plan, rows)
    return {
        "changes": [one.model_dump(by_alias=True) for one in shown],
        "verified": verified,
        "unverified": len(shown) - verified,
        "undoName": name,
    }


async def _run_once(instance: Instance, plan: Plan, name: str, remaining: Remaining) -> list[dict]:
    asked = {"commands": plan.commands(), "undoName": name}
    try:
        answer = await instance.archicad.send(EXECUTE, asked, None, remaining())
    except NoAnswer as error:
        raise CallFailed("timeout", OUTCOME_UNKNOWN, "unknown") from error
    except ConnectionLost as error:
        raise CallFailed("unavailable", OUTCOME_UNKNOWN, "unknown") from error
    except CallFailed as error:
        if error.code == "archicad":
            raise CallFailed("archicad", error.message, "unknown") from error
        raise
    return _batch_results(plan, dict(answer.content))


def _with_created_guids(plan: Plan, rows: Sequence[ChangeRow], results: Sequence[dict]) -> list[ChangeRow]:
    created = [
        item.get("elementId", {}).get("guid")
        for step, response in zip(plan.steps, results, strict=False)
        if step.action == "create"
        for item in _created_items(step, response)
    ]
    guids = iter(created)
    return [
        one.model_copy(update={"guid": _upper(next(guids, None))}) if one.action == "create" else one for one in rows
    ]


def _created_items(step: PlannedStep, response: dict) -> list[dict]:
    items = [item for _, item in answered_items({"elements": response.get("elements", [])})]
    return items or [{} for _ in step.items]


def _upper(guid: str | None) -> str | None:
    return guid.upper() if guid else None


async def _read_back(instance: Instance, plan: Plan, rows: list[ChangeRow]) -> tuple[int, list[ChangeRow]]:
    try:
        settings = {(one.guid, one.prop.key): one for one in plan.changing}
        values = await read_values(instance, [(one.guid, one.prop) for one in plan.changing])
        there = {one.guid: one for one in await read_rows(instance, [one.guid for one in rows if one.guid])}
    except CallFailed:
        log.warning("The change ran, but it could not be read back.")
        return 0, rows
    verified = 0
    shown = []
    for row in rows:
        found = there.get(row.guid)
        if row.action == "set":
            setting = settings[row.guid, row.field]
            verified += setting.prop.same(values.get((row.guid, row.field)), setting.after)
        else:
            verified += row.guid is not None and (found is None) == (row.action == "delete")
        known = found is not None and row.action == "create"
        shown.append(_row(found, row.guid, "create") if known else row)
    return verified, shown
