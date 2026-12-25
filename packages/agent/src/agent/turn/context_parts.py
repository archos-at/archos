from __future__ import annotations

from dataclasses import dataclass
from dataclasses import fields

from agent.project_context import normalize_project_context

NOTES_HEADER = "PROJECT_MEMORY v1"
DECISION_LOG_HEADER = "DECISION_LOG v2"
PROPOSALS_HEADER = "PROPOSAL_DECISIONS v1"
REVIEWS_HEADER = "REVIEW_DECISIONS v1"
FOLDERS_HEADER = "FOLDER_DESCRIPTIONS v1"
OFFICE_FOLDERS_HEADER = "OFFICE_FOLDER_DESCRIPTIONS v1"

NOTES_MAX_CHARS = 2400
DECISION_LOG_MAX_CHARS = 2400
DECISIONS_MAX_CHARS = 1200
FOLDERS_MAX_CHARS = 2400

_STARTS = {
    NOTES_HEADER: "notes",
    DECISION_LOG_HEADER: "decision_log",
    PROPOSALS_HEADER: "proposal_decisions",
    REVIEWS_HEADER: "review_decisions",
    FOLDERS_HEADER: "folder_descriptions",
    OFFICE_FOLDERS_HEADER: "office_folder_descriptions",
}


@dataclass(frozen=True)
class ContextParts:
    profile: str | None = None
    notes: str | None = None
    decision_log: str | None = None
    proposal_decisions: str | None = None
    review_decisions: str | None = None
    folder_descriptions: str | None = None
    office_folder_descriptions: str | None = None

    def memory(self) -> str | None:
        parts = (
            self.notes,
            self.decision_log,
            self.proposal_decisions,
            self.review_decisions,
            self.folder_descriptions,
            self.office_folder_descriptions,
        )
        return "\n\n".join(part for part in parts if part) or None

    def or_else(self, other: ContextParts) -> ContextParts:
        return ContextParts(**{f.name: getattr(self, f.name) or getattr(other, f.name) for f in fields(self)})


def bounded(parts: ContextParts) -> ContextParts:
    return ContextParts(
        profile=parts.profile,
        notes=normalize_project_context(parts.notes, max_chars=NOTES_MAX_CHARS),
        decision_log=normalize_project_context(parts.decision_log, max_chars=DECISION_LOG_MAX_CHARS),
        proposal_decisions=normalize_project_context(parts.proposal_decisions, max_chars=DECISIONS_MAX_CHARS),
        review_decisions=normalize_project_context(parts.review_decisions, max_chars=DECISIONS_MAX_CHARS),
        folder_descriptions=normalize_project_context(parts.folder_descriptions, max_chars=FOLDERS_MAX_CHARS),
        office_folder_descriptions=normalize_project_context(
            parts.office_folder_descriptions, max_chars=FOLDERS_MAX_CHARS
        ),
    )


def _starts(text: str) -> list[tuple[int, str]]:
    found = []
    for marker, name in _STARTS.items():
        if text.startswith(marker):
            found.append((0, name))
        elif (index := text.find(f"\n{marker}")) >= 0:
            found.append((index + 1, name))
    return sorted(found)


def split_composite(text: str | None) -> ContextParts:
    if not text or not text.strip():
        return ContextParts()
    starts = _starts(text)
    bounds = [start for start, _ in starts] + [len(text)]
    values: dict[str, str | None] = {"profile": text[: bounds[0]].strip() or None}
    for (start, name), end in zip(starts, bounds[1:], strict=True):
        values[name] = text[start:end].strip() or None
    return bounded(ContextParts(**values))
