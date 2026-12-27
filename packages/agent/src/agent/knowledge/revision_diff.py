from __future__ import annotations

import json
import re
from collections.abc import Iterable
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from difflib import SequenceMatcher
from typing import Any
from typing import Literal

from agent.common.brand import PRODUCT_NAME
from agent.knowledge.table_diff import TablesDiff
from agent.knowledge.table_diff import render_tables

TITLE_BLOCK_LABELS: tuple[tuple[str, str], ...] = (
    ("document_number", "Nummer"),
    ("revision", "Index"),
    ("revision_date", "Stand"),
    ("scale", "Maßstab"),
    ("title", "Inhalt"),
)

MAX_PAGES_SHOWN = 10
MAX_LINES_PER_PAGE = 4
MAX_VALUES_PER_PAGE = 6
MAX_ANNOTATIONS_PER_PAGE = 8
MAX_LINE_CHARS = 160

LINE_PAIR_RATIO = 0.5

_VALUE = re.compile(
    r"\d+(?:[.,]\d+)*(?:\s?(?:m²|m2|m³|m3|mm|cm|dm|km|m|%|‰|kN|kg|t|°C|°|dB|kW|W|h|min|s|l|lx))?(?![\w²³])"
)
_SPACE = re.compile(r"\s+")
_PAGE_MARKER = re.compile(r"^\[(?:TEXT|DRAWING|IMAGE|CHART|TABLE)[^\]]*\]\s*", re.IGNORECASE)


@dataclass(frozen=True)
class RevisionChunk:
    page: str
    content_type: str
    text: str = ""
    structured: Mapping[str, Any] | None = None


@dataclass(frozen=True)
class FieldChange:
    field: str
    label: str
    older: str | None
    newer: str | None


@dataclass(frozen=True)
class ValueChange:
    subject: str
    older: str
    newer: str


@dataclass(frozen=True)
class PageChange:
    kind: Literal["changed", "added", "removed"]
    older_page: str | None
    newer_page: str | None
    removed_lines: tuple[str, ...] = ()
    added_lines: tuple[str, ...] = ()
    values: tuple[ValueChange, ...] = ()
    drawing_values: tuple[ValueChange, ...] = ()
    annotations_added: tuple[str, ...] = ()
    annotations_removed: tuple[str, ...] = ()
    quantities_added: tuple[str, ...] = ()
    quantities_removed: tuple[str, ...] = ()


@dataclass(frozen=True)
class RevisionDiff:
    title_block: tuple[FieldChange, ...]
    pages: tuple[PageChange, ...]
    older_page_count: int
    newer_page_count: int
    unchanged_pages: int
    has_text: bool
    has_drawing: bool
    notes: tuple[str, ...] = field(default=())


@dataclass
class _Page:
    label: str
    lines: list[str] = field(default_factory=list)
    quantities: dict[tuple[str, str], str] = field(default_factory=dict)
    annotations: set[str] = field(default_factory=set)

    @property
    def text_key(self) -> str:
        return "\n".join(self.lines)

    @property
    def drawing_key(self) -> tuple[Any, ...]:
        return (tuple(sorted(self.quantities.items())), tuple(sorted(self.annotations)))


def _page_sort_key(label: str) -> tuple[int, str]:
    try:
        return (int(label), label)
    except ValueError:
        return (0, label)


def _clean_line(line: str) -> str:
    return _SPACE.sub(" ", _PAGE_MARKER.sub("", line)).strip()


def _text_lines(text: str) -> list[str]:
    return [cleaned for raw in text.splitlines() if (cleaned := _clean_line(raw))]


def _fold(value: Any) -> str:
    return _SPACE.sub(" ", str(value or "")).strip()


def _quantity_entries(structured: Mapping[str, Any]) -> Iterable[tuple[tuple[str, str], str]]:
    segment = structured.get("segment") if isinstance(structured.get("segment"), Mapping) else structured
    for quantity in segment.get("quantities") or ():
        if not isinstance(quantity, Mapping):
            continue
        subject = _fold(quantity.get("object"))
        prop = _fold(quantity.get("property"))
        value = _fold(quantity.get("value"))
        if not subject or not value:
            continue
        unit = _fold(quantity.get("unit"))
        yield (subject.casefold(), prop.casefold()), f"{value} {unit}".strip() if unit else value


def _annotations(structured: Mapping[str, Any]) -> Iterable[str]:
    segment = structured.get("segment") if isinstance(structured.get("segment"), Mapping) else structured
    for annotation in segment.get("annotations") or ():
        if text := _fold(annotation):
            yield text


def _pages(chunks: Sequence[RevisionChunk]) -> list[_Page]:
    pages: dict[str, _Page] = {}
    for chunk in chunks:
        page = pages.setdefault(chunk.page, _Page(label=chunk.page))
        if chunk.content_type == "text":
            for line in _text_lines(chunk.text):
                if not page.lines or page.lines[-1] != line:
                    page.lines.append(line)
        if chunk.structured:
            for key, value in _quantity_entries(chunk.structured):
                page.quantities[key] = value
            page.annotations.update(_annotations(chunk.structured))
    return [pages[label] for label in sorted(pages, key=_page_sort_key)]


def _subject_before(line: str, start: int) -> str:
    head = line[:start].rstrip(" :=–-")
    words = head.split()
    return " ".join(words[-5:])


def _line_values(older: str, newer: str) -> list[ValueChange]:
    old_values = list(_VALUE.finditer(older))
    new_values = list(_VALUE.finditer(newer))
    if not old_values or _VALUE.sub("#", older) != _VALUE.sub("#", newer):
        return []
    changes: list[ValueChange] = []
    for old, new in zip(old_values, new_values, strict=True):
        if old.group(0) != new.group(0):
            subject = _subject_before(newer, new.start()) or _subject_before(older, old.start())
            changes.append(ValueChange(subject=subject, older=old.group(0), newer=new.group(0)))
    return changes


def _compare_text(older: _Page, newer: _Page) -> tuple[list[str], list[str], list[ValueChange]]:
    removed: list[str] = []
    added: list[str] = []
    values: list[ValueChange] = []
    matcher = SequenceMatcher(a=older.lines, b=newer.lines, autojunk=False)
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            continue
        old_block, new_block = older.lines[i1:i2], newer.lines[j1:j2]
        paired = 0
        if tag == "replace":
            for old_line, new_line in zip(old_block, new_block, strict=False):
                if SequenceMatcher(a=old_line, b=new_line, autojunk=False).ratio() < LINE_PAIR_RATIO:
                    break
                moved = _line_values(old_line, new_line)
                if moved:
                    values.extend(moved)
                else:
                    removed.append(old_line)
                    added.append(new_line)
                paired += 1
        removed.extend(old_block[paired:])
        added.extend(new_block[paired:])
    return removed, added, values


def _quantity_text(key: tuple[str, str], value: str) -> str:
    return " ".join(part for part in (*key, value) if part)


def _only_in(page: _Page, other: _Page) -> tuple[str, ...]:
    return tuple(
        _quantity_text(key, value) for key, value in sorted(page.quantities.items()) if key not in other.quantities
    )


def _changed_quantities(older: _Page, newer: _Page) -> tuple[ValueChange, ...]:
    return tuple(
        ValueChange(subject=" ".join(part for part in key if part), older=older.quantities[key], newer=value)
        for key, value in newer.quantities.items()
        if key in older.quantities and older.quantities[key].casefold() != value.casefold()
    )


def _page_change(older: _Page, newer: _Page) -> PageChange | None:
    removed, added, values = _compare_text(older, newer)
    change = PageChange(
        kind="changed",
        older_page=older.label,
        newer_page=newer.label,
        removed_lines=tuple(removed),
        added_lines=tuple(added),
        values=tuple(values),
        drawing_values=_changed_quantities(older, newer),
        annotations_added=tuple(sorted(newer.annotations - older.annotations)),
        annotations_removed=tuple(sorted(older.annotations - newer.annotations)),
        quantities_added=_only_in(newer, older),
        quantities_removed=_only_in(older, newer),
    )
    same = PageChange(kind="changed", older_page=older.label, newer_page=newer.label)
    return None if change == same else change


def _page_key(page: _Page) -> tuple[str, tuple[Any, ...]]:
    return (page.text_key, page.drawing_key)


def _align(older: list[_Page], newer: list[_Page]) -> tuple[list[PageChange], int]:
    matcher = SequenceMatcher(a=[_page_key(p) for p in older], b=[_page_key(p) for p in newer], autojunk=False)
    changes: list[PageChange] = []
    unchanged = 0
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            unchanged += i2 - i1
            continue
        old_block, new_block = older[i1:i2], newer[j1:j2]
        for old_page, new_page in zip(old_block, new_block, strict=False):
            change = _page_change(old_page, new_page)
            if change is None:
                unchanged += 1
            else:
                changes.append(change)
        paired = min(len(old_block), len(new_block))
        changes.extend(
            PageChange(kind="removed", older_page=page.label, newer_page=None) for page in old_block[paired:]
        )
        changes.extend(PageChange(kind="added", older_page=None, newer_page=page.label) for page in new_block[paired:])
    return changes, unchanged


def diff_title_blocks(older: Mapping[str, Any] | None, newer: Mapping[str, Any] | None) -> tuple[FieldChange, ...]:
    older = older or {}
    newer = newer or {}
    changes: list[FieldChange] = []
    for key, label in TITLE_BLOCK_LABELS:
        old_value = _fold(older.get(key)) or None
        new_value = _fold(newer.get(key)) or None
        if old_value != new_value:
            changes.append(FieldChange(field=key, label=label, older=old_value, newer=new_value))
    return tuple(changes)


def diff_revisions(
    older_chunks: Sequence[RevisionChunk],
    newer_chunks: Sequence[RevisionChunk],
    *,
    older_facts: Mapping[str, Any] | None = None,
    newer_facts: Mapping[str, Any] | None = None,
) -> RevisionDiff:
    older_pages = _pages(older_chunks)
    newer_pages = _pages(newer_chunks)
    changes, unchanged = _align(older_pages, newer_pages)
    return RevisionDiff(
        title_block=diff_title_blocks(older_facts, newer_facts),
        pages=tuple(changes),
        older_page_count=len(older_pages),
        newer_page_count=len(newer_pages),
        unchanged_pages=unchanged,
        has_text=any(page.lines for page in (*older_pages, *newer_pages)),
        has_drawing=any(page.quantities or page.annotations for page in (*older_pages, *newer_pages)),
    )


def chunk_from_store(text: str | None, metadata: Mapping[str, Any] | None) -> RevisionChunk | None:
    metadata = metadata or {}
    content_type = str(metadata.get("content_type") or "text")
    structured = None
    raw = metadata.get("drawing_data")
    if isinstance(raw, str) and raw:
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = None
        structured = parsed if isinstance(parsed, Mapping) else None
    if content_type != "text" and structured is None:
        return None
    page = str(metadata.get("page_label") or "")
    return RevisionChunk(page=page, content_type=content_type, text=text or "", structured=structured)


def _clip(text: str) -> str:
    return text if len(text) <= MAX_LINE_CHARS else text[: MAX_LINE_CHARS - 1] + "…"


def _value_text(change: ValueChange) -> str:
    subject = f"{change.subject} " if change.subject else ""
    return f"{subject}{change.older} → {change.newer}"


def _page_name(change: PageChange, related: bool) -> str:
    if change.kind == "added":
        return f"Page {change.newer_page} ({'new' if related else 'only in the second file'})"
    if change.kind == "removed":
        return f"Page {change.older_page} ({'removed' if related else 'only in the first file'})"
    if change.older_page and change.older_page != change.newer_page:
        earlier = "previously" if related else "in the first file page"
        return f"Page {change.newer_page} ({earlier} {change.older_page})"
    return f"Page {change.newer_page}"


def _listed(items: Sequence[str], limit: int, separator: str, noun: str) -> str:
    more = len(items) - limit
    return separator.join(items[:limit]) + (f" and {more} more {noun}" if more > 0 else "")


def _quoted_lines(lines: Sequence[str]) -> str:
    return _listed([f"„{_clip(line)}“" for line in lines], MAX_LINES_PER_PAGE, " | ", "lines")


def _drawing_parts(change: PageChange, gone: str, come: str) -> list[str]:
    parts: list[str] = []
    if change.drawing_values:
        moved = [_value_text(value) for value in change.drawing_values]
        parts.append(_listed(moved, MAX_VALUES_PER_PAGE, "; ", "values"))
    for label, quantities in ((come, change.quantities_added), (gone, change.quantities_removed)):
        if quantities:
            parts.append(f"Quantities {label}: " + _listed(quantities, MAX_VALUES_PER_PAGE, ", ", "quantities"))
    for label, texts in ((come, change.annotations_added), (gone, change.annotations_removed)):
        if texts:
            quoted = [f"„{annotation}“" for annotation in texts]
            parts.append(f"Dimensions/labels {label}: " + _listed(quoted, MAX_ANNOTATIONS_PER_PAGE, ", ", "labels"))
    return parts


def _page_lines(change: PageChange, related: bool) -> list[str]:
    if change.kind != "changed":
        return [f"- {_page_name(change, related)}."]
    gone, come = ("removed", "new") if related else ("only in the first file", "only in the second file")
    parts: list[str] = []
    if change.values:
        moved = [_value_text(value) for value in change.values]
        parts.append("Values: " + _listed(moved, MAX_VALUES_PER_PAGE, "; ", "values"))
    if change.removed_lines:
        parts.append(f"{gone}: {_quoted_lines(change.removed_lines)}")
    if change.added_lines:
        parts.append(f"{come}: {_quoted_lines(change.added_lines)}")
    if drawing := _drawing_parts(change, gone, come):
        parts.append(f"according to {PRODUCT_NAME}'s reading of the drawing: " + "; ".join(drawing))
    return [f"- {_page_name(change, related)}: " + ". ".join(parts) + "."]


def _page_counts(diff: RevisionDiff, related: bool) -> str:
    changed = [c for c in diff.pages if c.kind == "changed"]
    added = [c for c in diff.pages if c.kind == "added"]
    removed = [c for c in diff.pages if c.kind == "removed"]
    counts = [f"{diff.unchanged_pages} unchanged" if related else f"{diff.unchanged_pages} the same"]
    counts.append(f"{len(changed)} changed" if related else f"{len(changed)} differing")
    if added:
        counts.append(f"{len(added)} new" if related else f"{len(added)} only in the second file")
    if removed:
        counts.append(f"{len(removed)} removed" if related else f"{len(removed)} only in the first file")
    return f"Pages: {diff.older_page_count} → {diff.newer_page_count}; {', '.join(counts)}."


def render_diff(
    diff: RevisionDiff,
    older_name: str,
    newer_name: str,
    *,
    change_summary: str | None = None,
    tables: TablesDiff | None = None,
    related: bool = True,
) -> str:
    table_lines = render_tables(tables, older_name, newer_name) if tables is not None else []
    if related:
        lines = [f"Comparison „{older_name}“ (older) → „{newer_name}“ (newer), from the read content of both files."]
    else:
        lines = [
            f"Comparison of two different documents, first „{older_name}“ → second „{newer_name}“, from the read "
            "content of both files. They are not Fassungen of one document, so neither is the older or the newer "
            "state; every „→“ reads first file → second file."
        ]
    if diff.title_block:
        moved = "; ".join(f"{c.label} {c.older or '—'} → {c.newer or '—'}" for c in diff.title_block)
        lines.append(f"Plankopf (title block): {moved}.")
    if diff.older_page_count or diff.newer_page_count or not table_lines:
        lines.append(_page_counts(diff, related))
    for change in diff.pages[:MAX_PAGES_SHOWN]:
        lines.extend(_page_lines(change, related))
    if len(diff.pages) > MAX_PAGES_SHOWN:
        lines.append(f"… and {len(diff.pages) - MAX_PAGES_SHOWN} more changed pages.")
    lines.extend(table_lines)
    differs_in_tables = tables is not None and tables.differs
    if not diff.pages and not diff.title_block and not differs_in_tables:
        if diff.has_text or diff.has_drawing or table_lines:
            lines.append("In the read content the two files do not differ.")
        else:
            lines.append(
                "Neither file has read text or a reading of the drawing that could be compared; "
                "it does not follow that they are the same."
            )
    if change_summary:
        lines.append(f"{PRODUCT_NAME}'s summary of the change (from the descriptions): {_clip(change_summary)}")
    lines.append(
        f"What was compared is the printed text, the tables and {PRODUCT_NAME}'s reading of the drawings, "
        "not the drawings themselves. "
        + (
            "Check a dimension by reading the document before stating it; marks on the page are shown by "
            "„Vergleichen“ in Dateien."
            if related
            else "This comparison rests on these two files only: name both as its basis, state no difference that "
            "is not listed here, and read the place named beside a difference before stating it, so that it "
            "carries its source."
        )
    )
    return "\n".join(lines)
