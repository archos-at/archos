from __future__ import annotations

import re
from collections.abc import Iterator

OPEN_TAG = "<document_content>"
CLOSE_TAG = "</document_content>"

_ESCAPED_TAG_RE = re.compile(r"&lt;(?=\s*/?\s*document_content\b)", re.IGNORECASE)
_OPEN_LINE_RE = re.compile(rf"^{re.escape(OPEN_TAG)}[^\S\n]*$", re.MULTILINE)
_CLOSE_LINE_RE = re.compile(rf"^{re.escape(CLOSE_TAG)}[^\S\n]*$", re.MULTILINE)


def fenced_spans(text: str) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    position = 0
    while (opening := _OPEN_LINE_RE.search(text, position)) is not None:
        closing = _CLOSE_LINE_RE.search(text, opening.end())
        position = closing.end() if closing else len(text)
        spans.append((opening.start(), position))
    return spans


def unfenced(pattern: re.Pattern[str], text: str, start: int = 0) -> Iterator[re.Match[str]]:
    spans = fenced_spans(text)
    for match in pattern.finditer(text, start):
        if not any(low <= match.start() < high for low, high in spans):
            yield match


def unfence(text: str) -> str:
    stripped = text.strip()
    if not (stripped.startswith(OPEN_TAG) and stripped.endswith(CLOSE_TAG)):
        return text
    inner = stripped[len(OPEN_TAG) : -len(CLOSE_TAG)].strip("\n")
    return _ESCAPED_TAG_RE.sub("<", inner)
