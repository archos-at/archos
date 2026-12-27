import logging
from collections.abc import Mapping

from cad_connector.archicad_port import NoAnswer
from cad_connector.change_check import Baseline
from cad_connector.change_plan import Plan, PlannedStep
from cad_connector.change_stages import Ran, Remaining, run_stage
from cad_connector.element_details import is_number, leaves_of, read_details
from cad_connector.instances import Instance
from cad_connector.undo_history import History
from cad_connector.wire import CallFailed

log = logging.getLogger(__name__)
COLUMN, X, Y = "Column", "origin.x", "origin.y"
MOVE, MOVE_TITLE = "elements_move_elements", "MoveElements"
MOVED = 1e-4


async def put_columns_back(
    instance: Instance, plan: Plan, baseline: Baseline, history: History, ran: Ran, remaining: Remaining
) -> None:
    """Any setting the add-on writes shifts a column whose anchor is not its centre: it goes where it belongs."""
    wanted = _places(plan, baseline, ran)
    if not wanted:
        return
    try:
        details = await read_details(instance, wanted)
        shifted = [_way_back(guid, place, leaves_of(details[guid])) for guid, place in wanted.items()]
        if moves := [one for one in shifted if one]:
            number = max(one.number for one in plan.run) + 1
            step = PlannedStep(number, MOVE, MOVE_TITLE, {"elementsWithMoveVectors": moves})
            aside = Ran(batches=ran.batches)
            await run_stage(instance, plan, [step], history.name, aside, remaining)
            ran.batches = aside.batches
            await history.after()
    except (CallFailed, NoAnswer) as error:
        log.warning("Columns that were shifted could not be put back: %s", type(error).__name__)


def _places(plan: Plan, baseline: Baseline, ran: Ran) -> dict[str, tuple[float, float]]:
    unknown = {guid for one in plan.untold for guid in one.step.touched()}
    places = {}
    for guid, draft in baseline.watched.items():
        x, y = draft.after.get(X), draft.after.get(Y)
        if draft.kind != COLUMN or guid in unknown or not (is_number(x) and is_number(y)):
            continue
        if not ran.refused or (x, y) == (draft.before.get(X), draft.before.get(Y)):
            places[guid] = x, y
    return places


def _way_back(guid: str, place: tuple[float, float], now: Mapping) -> dict | None:
    if not (is_number(now.get(X)) and is_number(now.get(Y))):
        return None
    x, y = place[0] - now[X], place[1] - now[Y]
    if max(abs(x), abs(y)) < MOVED:
        return None
    return {"elementId": {"guid": guid}, "moveVector": {"x": x, "y": y, "z": 0.0}}
