from __future__ import annotations

import re
from collections.abc import Callable
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

_SELECTOR = re.compile(
    r"^(?:v(?P<number>[1-9]\d{0,5})"
    r"|(?P<id>[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}))$"
)

SIGNED_OFF_STATES = frozenset({"published", "superseded"})


@dataclass(frozen=True)
class VersionSelector:
    raw: str

    @property
    def query(self) -> str:
        return self.raw

    def shown(self) -> str:
        return self.raw


def parse_selector(raw: str) -> VersionSelector | None:
    text = (raw or "").strip()
    match = _SELECTOR.match(text)
    if match is None:
        return None
    return VersionSelector(f"v{int(match['number'])}" if match["number"] else match["id"].lower())


def split_version(
    name: str, *, names_a_file: Callable[[str], bool] | None = None
) -> tuple[str, VersionSelector | None]:
    """`Plan.pdf@v3` → (`Plan.pdf`, v3). A name that is itself a file wins: `x@v2.pdf` is a legal file name."""
    text = (name or "").strip()
    if "@" not in text or (names_a_file is not None and names_a_file(text)):
        return text, None
    base, _, tail = text.rpartition("@")
    selector = parse_selector(tail)
    if selector is None or not base.strip():
        return text, None
    return base.strip(), selector


@dataclass(frozen=True)
class VersionRef:
    version_id: str
    number: int
    state: str


@dataclass(frozen=True)
class ServedVersion:
    version_id: str | None
    number: int | None
    state: str
    index_code: str | None
    content_hash: str | None
    is_current: bool
    current: VersionRef | None
    newer_draft: VersionRef | None
    count: int

    @property
    def unversioned(self) -> bool:
        return self.version_id is None


def _ref(raw: Any) -> VersionRef | None:
    if not isinstance(raw, Mapping):
        return None
    version_id, number, state = raw.get("versionId"), raw.get("versionNumber"), raw.get("versionState")
    if not isinstance(version_id, str) or not isinstance(number, int) or not isinstance(state, str):
        return None
    return VersionRef(version_id, number, state)


def served_version(answer: Mapping[str, Any]) -> ServedVersion | None:
    state = answer.get("versionState")
    if not isinstance(state, str):
        return None
    number = answer.get("versionNumber")
    count = answer.get("versionCount")
    return ServedVersion(
        version_id=answer.get("versionId") if isinstance(answer.get("versionId"), str) else None,
        number=number if isinstance(number, int) else None,
        state=state,
        index_code=answer.get("indexCode") if isinstance(answer.get("indexCode"), str) else None,
        content_hash=answer.get("contentHash") if isinstance(answer.get("contentHash"), str) else None,
        is_current=answer.get("isCurrent") is True,
        current=_ref(answer.get("current")),
        newer_draft=_ref(answer.get("newerDraft")),
        count=count if isinstance(count, int) else 0,
    )


_STANDING = {
    "published": "current",
    "superseded": "superseded",
    "draft": "draft, not signed off",
    "in_review": "draft in review, not signed off",
    "changes_requested": "draft, changes requested, not signed off",
    "rejected": "rejected draft",
    "discarded": "discarded draft",
    "approved": "approved, not yet current",
}


def _label(number: int, index_code: str | None) -> str:
    return f"v{number}" + (f" (Index {index_code})" if index_code else "")


def version_line(file_name: str, served: ServedVersion | None) -> str:
    """The one sentence every read carries about which version it read."""
    if served is None:
        return ""
    if served.unversioned:
        return f"Version: {file_name} has no version history; this is its only file."
    assert served.number is not None  # noqa: S101 - versioned implies numbered
    standing = "current" if served.is_current else _STANDING.get(served.state, served.state)
    parts = [f"Version: {_label(served.number, served.index_code)} of {served.count}, {standing}."]
    if not served.is_current and served.current is not None:
        current = served.current.number
        parts.append(f"The current version is {_label(current, None)}: {file_name}@v{current}.")
    if served.current is None and served.state not in SIGNED_OFF_STATES:
        parts.append("Nothing of this file is signed off yet.")
    if served.newer_draft is not None:
        parts.append(
            f"A newer draft exists, not signed off: {file_name}@v{served.newer_draft.number}. "
            "Read it only when the person asks about the draft."
        )
    if served.content_hash:
        parts.append(f"Content hash {served.content_hash}: send it as ifMatch when you write over this version.")
    return " ".join(parts)


def version_tag(served: ServedVersion | None) -> str:
    """The short form for a list of files read: `v2 of 3, current`."""
    if served is None or served.unversioned or served.number is None:
        return ""
    standing = "current" if served.is_current else _STANDING.get(served.state, served.state)
    return f"{_label(served.number, served.index_code)} of {served.count}, {standing}"


MAX_HISTORY_LINES = 12


def history_lines(file_name: str, versions: Any) -> list[str]:
    """A file's own versions, newest first, each with how to read it. Bounded to MAX_HISTORY_LINES."""
    entries = [entry for entry in versions if isinstance(entry, Mapping)] if isinstance(versions, list) else []
    if not entries:
        return []
    lines = [f'Versions of "{file_name}", newest first ({len(entries)}):']
    for entry in entries[:MAX_HISTORY_LINES]:
        number, state = entry.get("versionNumber"), entry.get("versionState")
        if not isinstance(number, int) or not isinstance(state, str):
            continue
        index = entry.get("indexCode") if isinstance(entry.get("indexCode"), str) else None
        standing = "current" if entry.get("isCurrent") is True else _STANDING.get(state, state)
        when = entry.get("signedOffAt") or entry.get("createdAt")
        day = f", {when[:10]}" if isinstance(when, str) else ""
        note = entry.get("changeNote")
        said = f' — "{note.strip()[:120]}"' if isinstance(note, str) and note.strip() else ""
        how = f"{file_name}@v{number}" if entry.get("readable") is True else "not readable by a model (screening)"
        lines.append(f"- {_label(number, index)}: {standing}{day}{said}. Read: {how}")
    if len(entries) > MAX_HISTORY_LINES:
        lines.append(f"… and {len(entries) - MAX_HISTORY_LINES} older versions.")
    return lines
