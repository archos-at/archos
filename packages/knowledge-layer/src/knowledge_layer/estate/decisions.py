"""What a project decided, as read-only files the workspace writes for the person asking when they are read."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from typing import Any

from agent.common.estate_paths import MOUNT_ROOTS
from agent.common.estate_paths import EstatePath
from agent.common.estate_paths import nfc
from agent.common.estate_paths import parse_estate_path
from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line
from agent.common.quoted_lines import quote
from knowledge_layer.browse import _count
from knowledge_layer.browse import fold

from .files import ToolOutput

ROOT = MOUNT_ROOTS["decisions"]

DECISIONS_PER_CALL = 200
MAX_LISTED = 60
MAX_SHOWN_MATCHES = 40

STANDINGS: dict[str, str] = {
    "confirmed": "holds",
    "unconfirmed": "not confirmed",
    "open": "open question",
    "replaced": "replaced",
    "outdated": "no longer holds",
}
_RANK = {standing: rank for rank, standing in enumerate(STANDINGS)}

HOW_TO_READ = (
    "Only what `holds` was decided; one for a part goes before one for the whole project. Read only: a decision is "
    "recorded or changed with `memory-change`."
)
NAME_IT = (
    'A decision of this project, not a document: name it by its number, "No. {number}", and say if it does not hold.'
)
NO_PROJECT = f"{ROOT} holds what a project decided, and this call names no project."
SWITCHED_OFF = f"Nothing is kept under {ROOT} here. What was decided stands in the project memory and the documents."
UNREAD = f"{ROOT} could not be read just now. This is not a no: say it could not be read, or try again."

_LEADING_NUMBER = re.compile(r"^(\d{1,9})(?=-|\.md$|$)", re.IGNORECASE)


OTHERS_READ_ALONG = (
    "Other people read this conversation too, so an internal decision, if there is one, is not shown here."
)


class DecisionsUnread(RuntimeError): ...


@dataclass(frozen=True)
class DecisionFile:
    path: str
    text: str
    number: int
    folder: str
    standing: str
    statement: str
    part: str | None
    day: str | None

    @property
    def leaf(self) -> str:
        return self.path.rsplit("/", 1)[-1]

    @property
    def facts(self) -> str:
        part = f"only for {named(self.part)}" if self.part else None
        return " · ".join(bit for bit in (STANDINGS[self.standing], part, self.day) if bit)


def _decision_file(row: dict[str, Any]) -> DecisionFile | None:
    if row.get("standing") not in STANDINGS or not isinstance(row.get("file"), str):
        return None
    return DecisionFile(
        path=nfc(str(row["path"])),
        text=row["file"],
        number=int(row["number"]),
        folder=nfc(row.get("folder") or ""),
        standing=row["standing"],
        statement=str(row.get("statement") or ""),
        part=row.get("appliesTo"),
        day=row.get("decidedOn"),
    )


@dataclass(frozen=True)
class DecisionLog:
    files: tuple[DecisionFile, ...] = ()
    refusal: str = ""
    note: str = ""

    def noted(self, text: str) -> str:
        return "\n".join(part for part in (text, self.note) if part)


async def decision_files() -> DecisionLog:
    from agent.common.merged_routes import merged_call
    from agent.project_context import get_project_id_from_context
    from agent.tools.workspace.client import WorkspaceError
    from agent.tools.workspace.register import read_operation_result

    project_id = get_project_id_from_context()
    if not project_id:
        return DecisionLog(refusal=NO_PROJECT)
    files: list[DecisionFile] = []
    given = {"projectId": project_id, "asFiles": "true", "limit": DECISIONS_PER_CALL}
    note = ""
    while True:
        operation = merged_call("project-decision-list", given)
        try:
            answer = await read_operation_result(*operation)
        except WorkspaceError as error:
            raise DecisionsUnread(UNREAD) from error
        if answer is not None and (answer.problem or {}).get("code") == "feature_disabled":
            return DecisionLog(refusal=SWITCHED_OFF)
        if answer is not None and answer.is_error and not answer.failed_on_server and "forEverybody" not in given:
            given, note = given | {"forEverybody": "true"}, OTHERS_READ_ALONG
            continue
        listed = answer.structured if answer is not None and not answer.is_error else None
        if not isinstance(listed, dict) or not isinstance(listed.get("decisions"), list):
            raise DecisionsUnread(UNREAD)
        files += [file for row in listed["decisions"] if (file := _decision_file(row)) is not None]
        if not listed.get("nextCursor"):
            ranked = sorted(files, key=lambda file: (_RANK[file.standing], -file.number))
            return DecisionLog(files=tuple(ranked), note=note)
        given = given | {"cursor": listed["nextCursor"]}


def _tally(files: Sequence[DecisionFile]) -> str:
    counts = {words: sum(file.standing == standing for file in files) for standing, words in STANDINGS.items()}
    return ", ".join(f"{words}: {count}" for words, count in counts.items() if count)


def mount_line(files: Sequence[DecisionFile]) -> tuple[str, int]:
    return f"{ROOT:<12} {_count(len(files), 'decision')} · what this project decided ({_tally(files)})", len(files)


def _file_line(file: DecisionFile, name: str) -> str:
    return f"{one_line(name)}   {file.facts} · {named(file.statement)}"


def _cut(lines: list[str], limit: int) -> list[str]:
    left = len(lines) - limit
    return lines if left <= 0 else [*lines[:limit], f"… {left} more, not listed: `grep` for wording or `ls` a folder."]


@dataclass(frozen=True)
class Beside:
    text: str = ""
    count: int = 0
    failed: bool = False


@dataclass(frozen=True)
class Folder:
    output: ToolOutput
    files: int = 0
    folders: int = 0


def list_folder(files: Sequence[DecisionFile], parsed: EstatePath, *, depth: int = 1) -> Folder:
    asked = parsed.folder
    here = [file for file in files if fold(file.folder) == fold(asked)]
    if asked:
        if not here:
            return Folder(ToolOutput(f'No folder "{parsed.path}". `ls("{ROOT}")` lists what is there.', status="error"))
        head = f"{ROOT}{one_line(here[0].folder)}/  {_count(len(here), 'decision')}, {_tally(here)}"
        lines = _cut([_file_line(file, file.leaf) for file in here], MAX_LISTED)
        return Folder(ToolOutput("\n".join([head, *lines, HOW_TO_READ])), files=len(here))
    if not files:
        return Folder(ToolOutput(f"{ROOT}  nothing recorded yet. {HOW_TO_READ}"))
    folders = sorted({file.folder for file in files if file.folder}, key=fold)
    lines = [f"{ROOT}  {_count(len(files), 'decision')} in {_count(len(folders), 'folder')}, {_tally(files)}"]
    for name in folders:
        inside = [file for file in files if file.folder == name]
        lines.append(f"{one_line(name)}/   {_count(len(inside), 'decision')}, {_tally(inside)}")
        if depth > 1:
            lines += _cut([f"  {_file_line(file, file.leaf)}" for file in inside], MAX_LISTED)
    lines += _cut([_file_line(file, file.leaf) for file in here], MAX_LISTED)
    return Folder(ToolOutput("\n".join([*lines, HOW_TO_READ])), files=len(files), folders=len(folders))


def named_by(files: Sequence[DecisionFile], leaf: str) -> DecisionFile | None:
    """The number decides, so an address from before a folder was renamed or a sentence corrected still leads there."""
    number = _LEADING_NUMBER.match(leaf)
    return next((file for file in files if number is not None and file.number == int(number.group(1))), None)


def read(files: Sequence[DecisionFile], parsed: EstatePath) -> tuple[ToolOutput, DecisionFile | None]:
    file = named_by(files, parsed.leaf or "")
    if file is None:
        return ToolOutput(f'No decision "{parsed.path}". `ls("{ROOT}")` lists what is there.', status="error"), None
    moved = "" if fold(file.path) == fold(parsed.path) else f"{one_line(parsed.path)} is now {one_line(file.path)}.\n\n"
    return ToolOutput(f"{moved}{one_line(file.path)}\n\n{file.text}\n\n{NAME_IT.format(number=file.number)}"), file


def missing_folder(files: Sequence[DecisionFile], path: str | None) -> str:
    folders = parse_estate_path(path, directory=True).folders
    return (
        "" if not folders or _below(files, path) else f'No folder "{one_line(folders[-1])}". `ls("{ROOT}")` lists them.'
    )


def _below(files: Sequence[DecisionFile], path: str | None) -> list[DecisionFile]:
    parsed = parse_estate_path(path, directory=True)
    if not parsed.folders:
        return list(files)
    inside = [file for file in files if fold(file.folder) == fold(parsed.folder)]
    if inside:
        return inside
    one = named_by(files, parsed.folders[-1])
    return [one] if one is not None else []


def matching(files: Sequence[DecisionFile], pattern: str, path: str | None) -> list[DecisionFile]:
    from wcmatch import glob as wcglob

    wanted = fold((pattern or "").strip())
    if not wanted:
        return []
    relative_to = fold(parse_estate_path(path, directory=True).path)
    flags = wcglob.GLOBSTAR | wcglob.BRACE | wcglob.DOTGLOB

    def candidate(file: DecisionFile) -> str:
        if "/" not in wanted:
            return fold(file.leaf)
        return fold(file.path) if wanted.startswith("/") else fold(file.path).removeprefix(relative_to)

    return [file for file in _below(files, path) if wcglob.globmatch(candidate(file), wanted, flags=flags)]


def globbed(files: Sequence[DecisionFile], pattern: str, path: str | None) -> tuple[str, int]:
    if missing := missing_folder(files, path):
        return missing, 0
    found = matching(files, pattern, path)
    if not found:
        return f'No decision matches "{pattern}" ({len(_below(files, path))} looked at). `grep` finds wording.', 0
    lines = _cut([_file_line(file, file.path) for file in found], MAX_LISTED)
    return "\n".join([f'{_count(len(found), "decision")} match "{pattern}":', *lines, HOW_TO_READ]), len(found)


@dataclass(frozen=True)
class Found:
    file: DecisionFile
    lines: tuple[int, ...]
    occurrences: int


@dataclass(frozen=True)
class Looked:
    query: Any
    path: str | None
    glob: str | None
    output_mode: str
    context: int
    max_count: int | None


def search(files: Sequence[DecisionFile], looked: Looked) -> tuple[list[Found], int]:
    from .grep import _count as occurrences_in

    searched = _below(files, looked.path)
    if looked.glob:
        kept = matching(searched, looked.glob, looked.path)
        searched = [file for file in searched if file in kept]
    found = []
    for file in searched:
        counted = [occurrences_in(looked.query, line) for line in file.text.split("\n")]
        if any(counted):
            found.append(Found(file, tuple(at for at, count in enumerate(counted) if count), sum(counted)))
    return found, len(searched)


def grepped(files: Sequence[DecisionFile], looked: Looked) -> tuple[str, int]:
    query, output_mode, context, max_count = looked.query, looked.output_mode, looked.context, looked.max_count
    if missing := missing_folder(files, looked.path):
        return missing, 0
    found, searched = search(files, looked)
    if not found:
        return f'No match for "{query.pattern}" in {_count(searched, "decision")}.', 0
    limit = min(MAX_SHOWN_MATCHES, max_count or MAX_SHOWN_MATCHES)
    lines = [f'"{query.pattern}" stands in {len(found)} of {_count(searched, "decision")}:']
    for one in found[:limit]:
        if output_mode == "count":
            lines.append(f"{one_line(one.file.path)}: {one.occurrences}")
            continue
        lines.append(_file_line(one.file, one.file.path))
        if output_mode == "content":
            text = one.file.text.split("\n")
            shown = sorted({at for line in one.lines for at in range(max(0, line - context), line + context + 1)})
            lines.append(quote("\n".join(text[at] for at in shown if at < len(text))))
    if len(found) > limit:
        lines.append(f"… {len(found) - limit} more decisions with a match: narrow the path or the pattern.")
    return "\n".join([*lines, HOW_TO_READ]), sum(one.occurrences for one in found)


async def beside_documents(backend: Any, looked: Looked, documents: ToolOutput, outcome: Any) -> ToolOutput:
    if documents.status == "error":
        return documents
    beside = await backend.decisions_beside(looked.path, lambda files: grepped(files, looked))
    if beside.count or not documents.text:
        outcome.hits = (outcome.hits or 0) + beside.count
    outcome.incomplete = outcome.incomplete or beside.failed
    text = "\n\n".join(part for part in (documents.text, beside.text) if part)
    return replace(documents, text=text, status="error" if beside.failed and not documents.text else documents.status)
