from __future__ import annotations

import json
import subprocess
import uuid
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from scripts.drawing_reading_eval import source

USABLE_TEXT_CHARS = int(source.number_constant(source.LOOK, "USABLE_TEXT_CHARS"))
NEEDS_LOOKING_FROM = source.number_constant(source.LOOK, "NEEDS_LOOKING_FROM")
QUERY = (
    "select json_build_object('doc', d.id, 'page', p.number, 'media', f.media, 'text', p.text, 'read', p.read)::text "
    "from files.page p join files.document d on d.file = p.file and not d.gone join files.file f on f.id = d.file "
    "where d.id = any('{{{ids}}}'::uuid[]) order by d.id, p.number"
)


def fetch(docs: Iterable[str], kubectl: str, namespace: str, pod: str) -> list[dict[str, Any]]:
    ids = ",".join(sorted({str(uuid.UUID(doc)) for doc in docs}))
    command = [kubectl, "-n", namespace, "exec", "-i", pod, "-c", "postgres", "--", "psql", "-d", "files", "-At", "-c"]
    out = subprocess.run([*command, QUERY.format(ids=ids)], capture_output=True, text=True, check=True).stdout
    return [json.loads(line) for line in out.splitlines() if line.strip()]


def load(path: Path) -> dict[str, dict[str, Any]]:
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    return {f"{row['doc']}#{row['page']}": row for row in rows}


def own_text(row: dict[str, Any]) -> str:
    read = row.get("read") or {}
    if read.get("transcript") is not None:
        return ""
    text = row.get("text") or ""
    words = (read.get("depiction") or {}).get("words")
    if words and text.endswith(words):
        text = text[: -len(words)]
    return text.strip()


def lettered(own: str) -> bool:
    return sum(not char.isspace() for char in own) >= USABLE_TEXT_CHARS


def unread_because(row: dict[str, Any] | None) -> str | None:
    if row is None:
        return "no stored page"
    read = row.get("read") or {}
    if read.get("depiction") or read.get("transcript"):
        return None
    if read.get("not_read"):
        return f"not read: {read['not_read']}"
    look = read.get("look") or {}
    if look.get("settled_by") == "rule":
        return f"settled by rule as {look.get('kind')}"
    needs = look.get("needs_looking")
    shown = f"{needs:.2f}" if isinstance(needs, int | float) else "?"
    return f"Look: reading none, needs_looking {shown} (from {NEEDS_LOOKING_FROM})"


def _heading(region: dict[str, Any]) -> str:
    return " · ".join(str(part) for part in (region.get("kind"), region.get("title"), region.get("scale")) if part)


def _figure(figure: dict[str, Any]) -> str:
    said = f"{figure.get('object')} {figure.get('property')}: {figure.get('value')} {figure.get('unit') or ''}"
    return said.strip()


def read_text(depiction: dict[str, Any] | None, transcript: str | None, lettered_page: bool) -> str:
    lines: list[str] = []
    if depiction:
        lines.append(depiction.get("words") or "")
        for region in depiction.get("regions") or []:
            lines.append(_heading(region))
            lines.extend(_figure(figure) for figure in region.get("quantities") or [])
            if not lettered_page:
                lines.extend(region.get("annotations") or [])
        title_block = depiction.get("title_block") if not lettered_page else None
        lines.extend(str(value) for value in (title_block or {}).values() if value)
    if transcript:
        lines.append(transcript)
    return "\n".join(line for line in lines if line)
