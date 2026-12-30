from __future__ import annotations

import re
from datetime import date

AREAS: dict[str, str] = {
    "projects": "Projects and setup",
    "documents": "Files and the office shelf",
    "answers": "Questions and answers",
    "search": "Search",
    "building-law": "Building law and norms",
    "bim": "Building models",
    "collaboration": "Working as a team",
    "tasks": "Automation and research",
    "office-knowledge": "What the office knows",
    "administration": "Administration",
    "agents": "Your own agents",
    "general": "General",
}

AREA_LINE = re.compile(r"^#\s*area\s*:\s*(?P<value>.*?)\s*$", re.MULTILINE | re.IGNORECASE)
TEMPLATE_AREA = "choose one"
DATE_LINE = re.compile(r"^#\s*date\s*:\s*(?P<value>.*?)\s*$", re.MULTILINE | re.IGNORECASE)
ISO_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def area_line(raw: str) -> str | None:
    match = AREA_LINE.search(raw)
    return match.group("value").strip().lower() if match else None


def note_area(filename: str, raw: str | None) -> str:
    declared = area_line(raw) if raw else None
    if declared not in AREAS:
        raise ValueError(f"{filename}: no known `# area:` line. Fix: run `task release:lint`, which names the areas.")
    return declared


def lint_area(filename: str, raw: str) -> list[str]:
    lines = AREA_LINE.findall(raw)
    known = ", ".join(AREAS)
    if not lines:
        return [
            f"{filename}: no `# area:` line. Fix: put `# area: <one of {known}>` under the `---`, "
            "naming where the reader meets the change."
        ]
    if len(lines) > 1:
        return [f"{filename}: {len(lines)} `# area:` lines. Fix: keep one; a note belongs to one area."]
    value = lines[0].strip().lower()
    if TEMPLATE_AREA in value:
        return [f"{filename}: the `# area:` line still holds the template text. Fix: write one of {known}."]
    if value not in AREAS:
        return [f"{filename}: unknown area `{value}`. Fix: write one of {known}."]
    return []


def is_day(value: str) -> bool:
    if not ISO_DAY.match(value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def note_date(filename: str, raw: str) -> str:
    lines = DATE_LINE.findall(raw)
    if len(lines) != 1 or not is_day(lines[0]):
        raise ValueError(f"{filename}: no `# date:` line. Fix: run `task release:lint`, which says how to add it.")
    return lines[0]


def lint_date(filename: str, raw: str) -> list[str]:
    lines = DATE_LINE.findall(raw)
    if not lines:
        return [
            f"{filename}: no `# date:` line. Fix: run `task release:stamp`, which writes today's date under "
            "the `# area:` line; the date is the week the app lists the note under."
        ]
    if len(lines) > 1:
        return [f"{filename}: {len(lines)} `# date:` lines. Fix: keep one."]
    if not is_day(lines[0]):
        return [f"{filename}: the date `{lines[0]}` is not a day. Fix: write it as YYYY-MM-DD."]
    return []


def stamp(raw: str, day: str) -> str:
    if DATE_LINE.search(raw):
        return raw
    match = AREA_LINE.search(raw)
    if match:
        return f"{raw[: match.end()]}\n# date: {day}{raw[match.end() :]}"
    return raw.replace("---\n", f"---\n# date: {day}\n", 1)
