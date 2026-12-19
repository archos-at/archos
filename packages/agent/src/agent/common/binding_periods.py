from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from datetime import date
from datetime import timedelta
from itertools import pairwise

from agent.common.binding_table import TRANSITION_QUESTION
from agent.common.binding_table import deviating
from agent.common.binding_table import law_text_call
from agent.common.binding_table import provision_call
from agent.common.edition_bindings import EditionBinding
from agent.common.edition_bindings import EditionBindings


@dataclass(frozen=True)
class Period:
    edition: EditionBindings
    binding: EditionBinding


def _next_day(day: str) -> str:
    return (date.fromisoformat(day) + timedelta(days=1)).isoformat()


def _in_land(edition: EditionBindings, territory: str) -> list[EditionBinding]:
    return [binding for binding in (*edition.bindings, *edition.periods) if binding.territory == territory]


def _starts_earlier(other: EditionBinding, since: str | None) -> bool:
    return bool(since and other.since and other.until and other.since < since and _next_day(other.until) >= since)


def _ends_later(other: EditionBinding, until: str | None) -> bool:
    if not until or not other.since or other.since > _next_day(until):
        return False
    return other.until is None or other.until > until


def _run(edition: EditionBindings, binding: EditionBinding) -> EditionBinding:
    others = _in_land(edition, binding.territory)
    since, until = binding.since, binding.until
    for _ in others:
        since = min((other.since or "" for other in others if _starts_earlier(other, since)), default=since)
        ends = [other.until for other in others if _ends_later(other, until)]
        until = None if None in ends else max((end or "" for end in ends), default=until)
    transition = next((other.transition for other in others if other.since == since), binding.transition)
    return replace(binding, since=since, until=until, transition=transition)


def on_day(edition: EditionBindings, day: str) -> EditionBindings:
    exact = [binding for binding in edition.periods if binding.holds_on(day)]
    held = {binding.territory for binding in exact}
    current = [binding for binding in edition.bindings if binding.territory not in held and binding.holds_on(day)]
    found = sorted((_run(edition, binding) for binding in (*exact, *current)), key=lambda binding: binding.territory)
    return replace(edition, bindings=tuple(found))


def history(editions: Sequence[EditionBindings], territory: str) -> list[Period]:
    periods: list[Period] = []
    for edition in editions:
        spans = _in_land(edition, territory)
        if not spans:
            continue
        latest = max(spans, key=lambda binding: binding.since or "")
        periods.append(Period(edition, _run(edition, latest)))
    return sorted(periods, key=lambda period: period.binding.since or "")


def span(binding: EditionBinding) -> str:
    if binding.until:
        return f"from {binding.since or 'an unknown day'} to {binding.until}"
    return f"since {binding.since}" if binding.since else "with no first day held"


def history_lines(editions: Sequence[EditionBindings], territory: str) -> list[str]:
    periods = history(editions, territory)
    if len(periods) < 2:
        return []
    rows = [f"- {period.edition.label}: {span(period.binding)}, by {_where(period.binding)}" for period in periods]
    changes = [_pending(earlier, later) for earlier, later in pairwise(periods)]
    return [f"Editions in {territory} by period:", *rows, "Procedures pending at each change:", *changes]


def _address(binding: EditionBinding) -> str:
    return binding.address or binding.title


def _where(binding: EditionBinding) -> str:
    return f"{_address(binding)}{deviating(binding)}"


def _pending(earlier: Period, later: Period) -> str:
    binding, rule = later.binding, later.binding.transition
    if rule is None:
        call = law_text_call(TRANSITION_QUESTION, binding, binding.since if binding.until else None)
        return (
            f"- {binding.since}: the binding data holds no transitional provision for this change; "
            f"{binding.title} states it: {call}"
        )
    if rule.pending == "no_rule":
        return f"- {rule.pending_on}: {rule.provision} sets no rule for procedures pending then"
    move = f"stay on {earlier.edition.label}" if rule.pending == "keep_earlier" else f"take {later.edition.label}"
    call = provision_call(rule.provision, binding.territory, binding.since)
    return f"- {rule.pending_on}: procedures pending then {move}, by {rule.provision}: {call}"
