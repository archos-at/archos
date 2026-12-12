from __future__ import annotations

from typing import Any

from scripts.room_reading_eval.scoring import PageScore
from scripts.room_reading_eval.scoring import Totals
from scripts.room_reading_eval.scoring import totals


def _share(part: int, whole: int) -> str:
    return f"{part}/{whole} ({100 * part / whole:.0f} %)" if whole else "—"


def _percent(value: float | None) -> str:
    return "—" if value is None else f"{100 * value:.2f} %"


def _scale(page: PageScore) -> str:
    found = "none" if page.scale is None else f"1:{page.scale:g}"
    return f"{found} ({'right' if page.scale_right else 'WRONG'})"


def _seconds(page: PageScore, key: str) -> str:
    value = page.seconds.get(key)
    return "—" if value is None else f"{value:.1f}"


def _page_row(page: PageScore) -> str:
    name = f"{page.page.doc[:8]} p{page.page.page}"
    times = f"{_seconds(page, 'read')} | {_seconds(page, 'outlines')} | {_seconds(page, 'named')}"
    if page.page.kind != "rooms":
        said = page.refused or "read as a plan"
        mark = "right" if page.refused_rightly else "WRONG"
        return f"| {name} | refuses as {page.page.kind}: {said} ({mark}) | | | | | | | {times} |"
    named = sum(1 for verdict in page.required if verdict.label_right and verdict.name_right)
    cells = (
        _share(page.count("right"), len(page.required)),
        page.count("outline_right"),
        page.count("area_right"),
        named,
        page.missed,
        page.non_rooms_in_sum,
        _scale(page),
    )
    return f"| {name} | {' | '.join(str(cell) for cell in cells)} | {times} |"


def _wrong(scores: list[PageScore]) -> list[str]:
    lines = []
    for page in scores:
        for verdict in page.required:
            if not verdict.right:
                room = verdict.room
                where = f"{page.page.doc[:8]} p{page.page.page}"
                lines.append(f"- {where} {room.label or '(no number)'} {room.name}: {verdict.why()}")
        for found in page.extra:
            if found.in_sum:
                lines.append(
                    f"- {page.page.doc[:8]} p{page.page.page} not a room, in the sum: {found.label or '(no label)'} "
                    f"{found.name} {found.value_m2:.2f} m2"
                )
    return lines


def _total_lines(total: Totals) -> list[str]:
    return [
        f"- Rooms right without a correction: {_share(total.right, total.rooms)} (bar ≥ 95 %)",
        f"- Outline IoU ≥ 0.95: {_share(total.outline_right, total.rooms)}",
        f"- Area within 1 % and its interval at most 2 % wide: {_share(total.area_right, total.rooms)}",
        f"- Area within 1 %: {_share(total.area_close, total.rooms)}",
        f"- Median area error: {_percent(total.median_error)}",
        f"- Number and name right: {_share(total.named_right, total.rooms)}",
        f"- Missed: {total.missed}",
        f"- Invented (a non-room in a sum): {total.non_rooms_in_sum} on {total.pages_with_non_rooms} page(s) (bar 0)",
        f"- Scale found without a calibration: {_share(total.scales_right, total.scales)}",
        f"- Pages refused rightly (scan, too dense): {_share(total.refusals_right, total.refusals)}",
    ]


def _whole(room: dict[str, Any]) -> bool:
    areas = room["found_m2"]
    return len(areas) == 1 and areas[0] is not None and abs(areas[0] - room["drawn_m2"]) <= 0.01 * room["drawn_m2"]


def _numbered_lines(rooms: list[dict[str, Any]]) -> list[str]:
    lines = [f"- Numbered plan, rooms found whole within 1 %: {_share(sum(map(_whole, rooms)), len(rooms))}"]
    for room in rooms:
        if not _whole(room):
            found = ", ".join("no area" if area is None else f"{area:.2f}" for area in room["found_m2"]) or "nothing"
            lines.append(f"  - {room['name']}: drawn {room['drawn_m2']:.2f} m², found {found}")
    return lines


def render(
    reader: str,
    scores: list[PageScore],
    ground_truth: tuple[int, int] | None = None,
    numbered_plan: list[dict[str, Any]] | None = None,
) -> str:
    lines = [
        f"# Rooms eval: reader `{reader}`",
        "",
        "| page | right | outline | area | named | missed | invented | scale found | read s | outlines s | named s |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
        *(_page_row(page) for page in scores),
        "",
        *_total_lines(totals(scores)),
    ]
    if ground_truth is not None:
        held, of = ground_truth
        lines.append(f"- Ground-truth set, rooms found once inside their interval: {_share(held, of)}")
    if numbered_plan is not None:
        lines += _numbered_lines(numbered_plan)
    wrong = _wrong(scores)
    if wrong:
        lines += ["", "## Not right", "", *wrong]
    return "\n".join(lines) + "\n"


def compare(before: tuple[str, list[PageScore]], after: tuple[str, list[PageScore]]) -> str:
    rows = [
        ("Rooms right without a correction", "right", "rooms"),
        ("Outline IoU ≥ 0.95", "outline_right", "rooms"),
        ("Area within 1 % and its interval at most 2 % wide", "area_right", "rooms"),
        ("Area within 1 %", "area_close", "rooms"),
        ("Number and name right", "named_right", "rooms"),
        ("Missed", "missed", None),
        ("Invented (a non-room in a sum)", "non_rooms_in_sum", None),
        ("Scale found without a calibration", "scales_right", "scales"),
        ("Pages refused rightly", "refusals_right", "refusals"),
    ]
    first, second = totals(before[1]), totals(after[1])
    lines = [f"| measure | `{before[0]}` | `{after[0]}` |", "|---|---|---|"]
    for title, part, whole in rows:
        values = [
            _share(getattr(total, part), getattr(total, whole)) if whole else str(getattr(total, part))
            for total in (first, second)
        ]
        lines.append(f"| {title} | {values[0]} | {values[1]} |")
    lines.append(f"| Median area error | {_percent(first.median_error)} | {_percent(second.median_error)} |")
    for key in ("outlines", "named"):
        values = [
            max((page.seconds.get(key, 0.0) for page in scores if page.page.kind == "rooms"), default=0.0)
            for scores in (before[1], after[1])
        ]
        lines.append(f"| Slowest page to {key}, s | {values[0]:.1f} | {values[1]:.1f} |")
    return "\n".join(lines) + "\n"
