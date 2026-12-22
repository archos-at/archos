from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Any

from agent.common.tool_facts import MAX_ELEMENTS
from agent.common.tool_facts import noted_facts
from agent.common.wire_action import ActionFailure

from ..bim.measurement_evidence import EVIDENCE_PROVENANCES
from ..door_records import DATA_KEY
from ..door_records import MEASUREMENTS_KEY
from .client import ToolResult

RATE_LIMIT_STATUS = 429

PROPOSALS_SPENT = "RUN_PROPOSALS_SPENT"

_GLOBAL_ID = re.compile(r"[0-9A-Za-z_$]{22}")


def rate_limited(result: ToolResult) -> bool:
    problem = result.problem or {}
    return result.is_error and problem.get("status") == RATE_LIMIT_STATUS and problem.get("code") != PROPOSALS_SPENT


_UNAVAILABLE_STATUSES = frozenset({403, 404})

_PROGRAM_FAILURES: dict[str, ActionFailure] = {
    "no_model": "not_open",
    "unavailable": "not_answering",
    "timeout": "not_answering",
}


def refusal_failure(result: ToolResult) -> ActionFailure | None:
    if rate_limited(result):
        return "busy"
    problem = result.problem or {}
    details = problem.get("details")
    reason = details.get("reason") if isinstance(details, dict) else None
    if result.is_error and reason in _PROGRAM_FAILURES:
        return _PROGRAM_FAILURES[reason]
    status = problem.get("status")
    return "unavailable" if result.is_error and status in _UNAVAILABLE_STATUSES else None


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            yield str(key)
            yield from _strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item)


def _measured(records: dict[str, Any]) -> bool:
    found = records.get(MEASUREMENTS_KEY)
    return any(
        isinstance(record, dict) and record.get("provenance") in EVIDENCE_PROVENANCES
        for record in (found if isinstance(found, list) else [])
    )


def note_door_answer(result: ToolResult) -> None:
    if result.is_error:
        return
    facts, records = noted_facts(), result.records
    stated = _strings([records.get(DATA_KEY), records.get(MEASUREMENTS_KEY), result.structured])
    facts.elements = list(dict.fromkeys(text for text in stated if _GLOBAL_ID.fullmatch(text)))[:MAX_ELEMENTS]
    facts.measured = _measured(records)
