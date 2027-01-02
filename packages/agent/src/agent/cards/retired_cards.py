from typing import Any

_STATUS_TABLE = "a table with a Status column (Anforderung | Ist | Soll | Status | Fundstelle)"

RETIRED_CARD_REPLACEMENTS: dict[str, str] = {
    "summary": "the answer's first sentence",
    "verdict_header": "the `verdict:` line of your answer's header",
    "key_takeaways": "a short list in the answer",
    "callout": "a sentence in the answer, where it matters",
    "follow_ups": "nothing: follow-up questions are computed after the answer",
    "typed_table": "a Markdown table in the answer",
    "comparison_table": "a Markdown table with a column per variant",
    "requirement_checklist": "a Markdown table with a Status column (Anforderung | Ist | Soll | Status | Fundstelle)",
    "document_checklist": "a table with a Status column (erforderlich, bedingt, vorhanden, fehlt)",
    "deadline_timeline": "a numbered list, each Frist in bold as the Bestimmung words it",
    "norm_chain": "a table of the instruments, or a ```mermaid flowchart TD with the binding one on top",
    "change_impact": "a table with a row per consequence and its Fundstelle",
    "diagram": "a ```mermaid fence in the answer",
    "condition_tree": "a table of the cases, this project's case named once it is known",
    "process_map": "a numbered list, one step per line; a ```mermaid flowchart TD if it forks",
    "legal_basis": "a cited blockquote in the answer: > „<the passage verbatim>“ [N]",
    "fire_compartment": (
        "a table with a Status column (Anforderung | Ist | Soll | Status | Fundstelle); "
        "a calculation card where the area is worked out"
    ),
    "thermal_envelope": "a table with a Status column (Bauteil | Ist | Soll | Status | Fundstelle), the U-Wert in Ist",
    "energy_performance": "a table of the figures against their limits, the Energieeffizienzklasse named",
    "acoustic_check": "a table with a Status column (Bauteil | Ist | Soll | Status | Fundstelle), the Nachweis in Ist",
    "parking_requirement": (
        "a table of the figures against their limits; a calculation card where the count is worked out"
    ),
    "density_check": "a calculation card per ratio, its limit cited",
    "elevator_requirement": _STATUS_TABLE,
    "building_section": f"{_STATUS_TABLE}, a row per height",
    "stair_diagram": f"a formula card (`stair_step_rule`) for the Schrittmaß; {_STATUS_TABLE} for the rest",
    "dimension_diagram": _STATUS_TABLE,
    "setback_plan": f"{_STATUS_TABLE}, a row per side; a calculation card for a Bebauungsgrad or a GFZ",
    "egress_diagram": "a formula card (`escape_route_length`)",
    "daylight_incidence": "a formula card: `daylight_ratio` for the area, `light_angle` for what stands in the light",
    "guardrail_check": _STATUS_TABLE,
    "fire_access_plan": _STATUS_TABLE,
}
RETIRED_CARD_TYPES: frozenset[str] = frozenset(RETIRED_CARD_REPLACEMENTS)


def retired_refusal(card_type: str) -> str:
    return f"card type '{card_type}' no longer exists: write {RETIRED_CARD_REPLACEMENTS[card_type]} instead."


_QUOTE_KEYS = ("original_text", "quote", "excerpt")
_TITLE_KEYS = ("title", "law", "subject")
_SKIPPED_KEYS = frozenset({"type", "lane", "highlight_index", "current_step", "v"})
_LABEL_CHARS = 40


def _is_figure(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _is_check(value: Any) -> bool:
    return isinstance(value, dict) and "label" in value and "status" in value


def _figures(payload: dict[str, Any]) -> list[str]:
    rows = [[key, _cell(value)] for key, value in payload.items() if _is_figure(value)]
    for key, value in payload.items():
        if isinstance(value, dict) and not _is_check(value):
            rows.append([key, _cell(value)])
    return _table(["", ""], rows) if rows else []


def _checks(payload: dict[str, Any]) -> list[str]:
    checks = [value for value in payload.values() if _is_check(value)]
    header = [name for name in dict.fromkeys(name for check in checks for name in check) if name != "provenance"]
    return _table(header, [[check.get(name) for name in header] for check in checks]) if checks else []


def _cell(value: Any) -> str:
    if isinstance(value, dict):
        value = " · ".join(_cell(item) for item in value.values() if item not in (None, "", [], {}))
    elif isinstance(value, list):
        value = ", ".join(_cell(item) for item in value if item not in (None, "", [], {}))
    return str(value).replace("|", "\\|").replace("\n", " ").strip() if value is not None else ""


def _table(header: list[str], rows: list[list[Any]]) -> list[str]:
    width = len(header)
    lines = ["| " + " | ".join(_cell(cell) for cell in header) + " |", "|" + "---|" * width]
    for row in rows:
        cells = [_cell(cell) for cell in row][:width]
        lines.append("| " + " | ".join(cells + [""] * (width - len(cells))) + " |")
    return lines


def retired_card_markdown(payload: object) -> str | None:
    if not isinstance(payload, dict) or payload.get("type") not in RETIRED_CARD_TYPES:
        return None
    parts: list[str] = []
    title = next(
        (payload[key] for key in _TITLE_KEYS if isinstance(payload.get(key), str) and payload[key].strip()), None
    )
    labels = [
        value.strip()
        for key, value in payload.items()
        if key not in _SKIPPED_KEYS
        and key not in _TITLE_KEYS
        and key not in _QUOTE_KEYS
        and isinstance(value, str)
        and value.strip()
        and len(value) <= _LABEL_CHARS
    ]
    if title or labels:
        parts.append(" · ".join(([f"**{title.strip()}**"] if title else []) + labels))
    columns = payload.get("columns")
    rows = payload.get("rows")
    if isinstance(columns, list) and isinstance(rows, list) and rows and all(isinstance(row, list) for row in rows):
        header = [column.get("label", "") if isinstance(column, dict) else column for column in columns]
        parts.append("\n".join(_table(header, rows)))
    parts.extend("\n".join(table) for table in (_checks(payload), _figures(payload)) if table)
    for key, value in payload.items():
        if key in _SKIPPED_KEYS or key in _TITLE_KEYS or key in ("columns", "rows") or value in (None, "", [], {}):
            continue
        if key in _QUOTE_KEYS and isinstance(value, str):
            parts.append(f"> „{value.strip()}“")
        elif isinstance(value, str) and len(value) > _LABEL_CHARS:
            parts.append(value.strip())
        elif isinstance(value, list) and value and all(isinstance(item, dict) for item in value):
            header = list(dict.fromkeys(name for item in value for name in item if name not in _SKIPPED_KEYS))
            parts.append("\n".join(_table(header, [[item.get(name) for name in header] for item in value])))
        elif isinstance(value, list) and value:
            parts.append("\n".join(f"- {_cell(item)}" for item in value))
    return "\n\n".join(parts) if parts else None
