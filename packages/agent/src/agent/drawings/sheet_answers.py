from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from agent.drawings.sheet_scale import ScaleReading
from agent.drawings.sheet_types import inert

Provenance = Literal["printed_figure", "vector_verified", "vector_estimated"]
PROVENANCES: tuple[Provenance, ...] = ("printed_figure", "vector_verified", "vector_estimated")
Verdict = Literal["met", "not_met", "undecidable"]
Quantity = Literal["clearance", "distance", "path", "area"]
Cause = Literal[
    "uncalibrated",
    "several_in_reach",
    "none_in_reach",
    "too_dense",
    "too_flat",
    "two_regions",
    "scan",
    "not_an_area",
    "no_room",
    "no_symbol",
    "other",
]
CAUSES: tuple[Cause, ...] = (
    "uncalibrated",
    "several_in_reach",
    "none_in_reach",
    "too_dense",
    "too_flat",
    "two_regions",
    "scan",
    "not_an_area",
    "no_room",
    "no_symbol",
    "other",
)
CAUSE_OF_UNSNAPPED: dict[str, Cause] = {"none": "none_in_reach", "several": "several_in_reach", "dense": "too_dense"}

VERDICT_FLOOR_M = 0.02

CONFIRM_THE_SCALE = "ask a person to confirm the scale of this region (a calibration), then measure again"


_PROVENANCE_OF_STATE: dict[str, Provenance] = {"verified": "vector_verified", "estimated": "vector_estimated"}


def provenance_of(scale: ScaleReading) -> Provenance:
    return _PROVENANCE_OF_STATE[scale.state]


@dataclass(frozen=True)
class PrintedOnSpan:
    text: str
    metres: float | None
    place: tuple[float, float]
    agrees: bool | None


JudgementKind = Literal["annexes", "piers", "wide_openings"]
JUDGEMENT_KINDS: tuple[JudgementKind, ...] = ("annexes", "piers", "wide_openings")


@dataclass(frozen=True)
class Judgement:
    """A call the reading made that the drawing does not settle: said as a guess, with the value if it is wrong."""

    kind: JudgementKind
    count: int
    otherwise: float | None  # the value had the call gone the other way; None when no other value is read
    widest_m: float | None = None


_JUDGEMENT_LINES: dict[JudgementKind, str] = {
    "annexes": (
        "{count} small room(s) without a name of their own open only into this one (a WC or shower cabin, a niche) "
        "and are counted in"
    ),
    "piers": "{count} pier(s) or shaft(s) standing inside are left out",
    "wide_openings": (
        "{count} opening(s) without a door, up to {widest:.2f} m wide, are read as the room's edge, "
        "not as a way into a larger room"
    ),
}


def judgement_line(judgement: Judgement, unit: str) -> str:
    said = _JUDGEMENT_LINES[judgement.kind].format(count=judgement.count, widest=judgement.widest_m or 0.0)
    if judgement.otherwise is None:
        return f"Judgement, not read from the drawing: {said}."
    return f"Judgement, not read from the drawing: {said}. Otherwise: {_number(judgement.otherwise, unit)}."


@dataclass(frozen=True)
class Outcome:
    verdict: Verdict
    reasons: tuple[str, ...] = ()


@dataclass(frozen=True)
class Measurement:
    quantity: Quantity
    value: float
    unit: Literal["m", "m2"]
    interval: tuple[float, float]
    provenance: Provenance
    page: int
    points: tuple[tuple[float, float], ...]
    scale: ScaleReading
    moved_pt: tuple[float, ...] = ()
    inside: int = 0
    printed: PrintedOnSpan | None = None
    outcome: Outcome | None = None
    notes: tuple[str, ...] = ()
    perimeter: float | None = None
    room: tuple[str, ...] = ()
    judgements: tuple[Judgement, ...] = ()

    def __post_init__(self) -> None:
        if self.provenance not in PROVENANCES:
            raise ValueError(f"a measurement needs a provenance, one of {', '.join(PROVENANCES)}")
        low, high = self.interval
        if not low <= self.value <= high:
            raise ValueError("a measurement needs an interval that holds its value")
        if self.provenance == "printed_figure":
            return
        if self.scale.metres_per_point is None or self.scale.metres_per_point <= 0:
            raise ValueError("a measured value needs a scale")
        if _PROVENANCE_OF_STATE.get(self.scale.state) != self.provenance:
            raise ValueError(f"provenance {self.provenance} does not match a scale that is {self.scale.state}")


@dataclass(frozen=True)
class CrossingRow:
    index: int
    place: tuple[float, float]
    width_pt: float
    dashed: bool
    colour: int
    fill_edge: bool


@dataclass(frozen=True)
class NoNumber:
    reason: str
    remedy: str
    page: int
    scale: ScaleReading | None = None
    crossings: tuple[CrossingRow, ...] = ()
    candidates: tuple[tuple[float, float], ...] = ()
    printed: PrintedOnSpan | None = None
    cause: Cause = "other"


Answer = Measurement | NoNumber


def _threshold_reasons(value: float, interval: tuple[float, float], floor: float, bounds: Sequence[float]) -> list[str]:
    reasons: list[str] = []
    for bound in bounds:
        if abs(value - bound) <= floor:
            reasons.append(f"the value is within {floor:.2f} of the threshold {bound:g}")
        elif interval[0] < bound < interval[1]:
            reasons.append(f"the threshold {bound:g} lies inside the value's interval")
    return reasons


def decide(
    measurement: Measurement,
    threshold_min: float | None,
    threshold_max: float | None,
    *,
    crop_attached: bool,
    floor: float = VERDICT_FLOOR_M,
) -> Outcome | None:
    bounds = [bound for bound in (threshold_min, threshold_max) if bound is not None]
    if not bounds:
        return None
    reasons: list[str] = []
    scale = measurement.scale
    if measurement.provenance != "vector_verified":
        reasons.append(f"the scale is {scale.state}, not verified by a person: {CONFIRM_THE_SCALE}")
    if scale.contradiction:
        reasons.append(f"the calibration is contradicted ({scale.contradiction}): a person has to look")
    if measurement.inside:
        reasons.append(f"{measurement.inside} lines cross the span between its ends")
    agreeing = measurement.printed is not None and measurement.printed.agrees is True
    if measurement.printed is not None and measurement.printed.agrees is False:
        reasons.append(
            f"the printed figure {inert(measurement.printed.text)} on the span disagrees with the measurement"
        )
    elif not agreeing and not crop_attached:
        reasons.append("no printed figure on the span agrees and the answer carries no crop for a person to check")
    reasons.extend(_threshold_reasons(measurement.value, measurement.interval, floor, bounds))
    if reasons:
        return Outcome("undecidable", tuple(reasons))
    low, high = measurement.interval
    above = threshold_min is None or low >= threshold_min
    below = threshold_max is None or high <= threshold_max
    return Outcome("met" if above and below else "not_met")


def _number(value: float, unit: str) -> str:
    return f"{value:.3f} {'m²' if unit == 'm2' else 'm'}"


def _scale_line(scale: ScaleReading) -> str:
    if scale.metres_per_point is None:
        return f"Scale: uncalibrated. {scale.reason[:1].upper()}{scale.reason[1:]}."
    behind = f", {scale.agreeing} of {scale.total} dimension figures agree" if scale.state == "estimated" else ""
    warned = f" CONTRADICTED: {scale.contradiction}." if scale.contradiction else ""
    return f"Scale: 1:{scale.ratio:.4g} ({scale.state}; from {scale.label}{behind}).{warned}"


def _points_line(points: Sequence[tuple[float, float]]) -> str:
    return " -> ".join(f"[{x:.5f}, {y:.5f}]" for x, y in points)


_WHAT = {
    "vector_verified": "measured between linework as drawn, at a scale a person calibrated",
    "vector_estimated": (
        "measured between linework as drawn, at an ESTIMATED scale: state it with that caveat, and decide no "
        "threshold from it"
    ),
    "printed_figure": "NOT measured: the value a dimension figure on the span prints",
}


def _measurement_lines(answer: Measurement) -> list[str]:
    low, high = answer.interval
    unit = answer.unit
    lines = [
        f"{answer.quantity}: {_number(answer.value, unit)} (interval {_number(low, unit)} to {_number(high, unit)})",
        f"Provenance: {answer.provenance} ({_WHAT[answer.provenance]}).",
        f"Place: page {answer.page}, {_points_line(answer.points)} (shares of the page).",
        _scale_line(answer.scale),
    ]
    if answer.moved_pt:
        moved = ", ".join(f"{distance:.1f}" for distance in answer.moved_pt)
        lines.append(f"Each point was moved to linework by {moved} pt; {answer.inside} lines cross the span inside.")
    if answer.room:
        lines.append(f"Room stamp inside the outline, as printed: {' / '.join(inert(line) for line in answer.room)}.")
    if answer.printed is not None:
        agrees = {True: "agrees", False: "DISAGREES", None: "not compared"}[answer.printed.agrees]
        where = "Printed area in the room stamp" if answer.unit == "m2" else "Printed figure on the span"
        lines.append(f"{where}: {inert(answer.printed.text)} ({agrees}).")
    if answer.outcome is not None:
        lines.append(f"Verdict: {answer.outcome.verdict}." + "".join(f"\n  - {r}" for r in answer.outcome.reasons))
    lines.extend(answer.notes)
    lines.extend(judgement_line(judgement, answer.unit) for judgement in answer.judgements)
    return lines


def _no_number_lines(answer: NoNumber) -> list[str]:
    lines = [f"No number: {answer.reason}.", f"Remedy: {answer.remedy}."]
    if answer.scale is not None:
        lines.append(_scale_line(answer.scale))
    if answer.printed is not None:
        lines.append(f"Printed figure on the span (not measured): {inert(answer.printed.text)}.")
    for row in answer.crossings:
        style = ", ".join(
            filter(
                None, (f"{row.width_pt:.2f} pt", "dashed" if row.dashed else "", "fill edge" if row.fill_edge else "")
            )
        )
        lines.append(f"  crossing {row.index}: [{row.place[0]:.5f}, {row.place[1]:.5f}] ({style}, #{row.colour:06x})")
    lines.extend(f"  candidate: [{x:.5f}, {y:.5f}]" for x, y in answer.candidates)
    return lines


def render(answer: Answer) -> str:
    lines = _measurement_lines(answer) if isinstance(answer, Measurement) else _no_number_lines(answer)
    return "\n".join(lines)
