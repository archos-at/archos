from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from collections.abc import Container
from contextlib import asynccontextmanager
from dataclasses import dataclass
from dataclasses import field
from functools import partial
from typing import Any

from agent import project_context
from agent.common import bff_http
from agent.common.stored_file import VERSION_REFUSALS
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import ambiguous_name_message
from agent.common.stored_file import locate_stored_file
from agent.common.stored_file import read_stored_file
from agent.common.stored_file import version_refusal_message
from agent.common.tool_errors import ReportedFailure
from agent.common.version_ref import version_tag
from agent.knowledge.restricted_use import note_collections_read
from agent.skills import RUN_SKILLS_ROOT
from agent.skills import current_skills

from ..canvas.calls import Refused
from ..documents.draft_store import DRAFT_ROOT
from ..documents.draft_store import DraftBackend
from ..documents.draft_store import get_draft_backend
from ..documents.draft_store import get_draft_store
from ..documents.scratch import is_scratch_path
from ..documents.scratch import read_scratch
from ..look.resolve import resolve_document
from .code_tools import CodeTools
from .design import DESIGN_DIR
from .design import DesignSystem
from .design import DesignSystemUnavailable
from .design import fetch_design_system
from .progress import FileRunProgress
from .project_state import changed_in_project
from .runner_client import WORKSPACE
from .runner_client import RunnerUnavailable
from .runner_client import RunResult
from .runner_client import run_code
from .shown import shown_log
from .shown import shown_value
from .tool_data import is_erased
from .tool_data import keep_cut_text
from .trace import KeptFile
from .trace import RunFacts
from .trace import record_run
from .turn_scope import in_turn_scope
from .workspace_files import MAX_FILE_BYTES
from .workspace_files import content_hash
from .workspace_files import derived_origin
from .workspace_files import not_loaded_message
from .workspace_files import over_budget_message
from .workspace_files import oversize_file_message
from .workspace_files import size_text

logger = logging.getLogger(__name__)

INPUT_DIR = f"{WORKSPACE}in/"

SKILLS_DIR = RUN_SKILLS_ROOT

READ_ONLY_DIRS = (INPUT_DIR, SKILLS_DIR, DESIGN_DIR)

MOUNTED_DIRS = (SKILLS_DIR, DESIGN_DIR)

MAX_INPUT_BYTES = 50 * 1024 * 1024

MAX_DOCUMENTS = 10

UNNAMED_INPUT = "document"

DEFAULT_TIMEOUT_S = 60

MAX_TIMEOUT_S = 180

TOOL_RUN_TIMEOUT_S = MAX_TIMEOUT_S


@dataclass
class _ConversationLock:
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    users: int = 0


_locks: dict[str, _ConversationLock] = {}

NO_CONVERSATION = "execute runs only inside a conversation: there is no working directory to read from or write to."

NO_RUNNER = "Code execution is not available in this deployment. Answer without running code."

NO_ENVELOPE = "This run carries no signed request context, so no project file can be read for the script."


LICENSED_COPY = (
    "'{name}' is a copy of a standard that is licensed or not yet confirmed, so no script reads its file. "
    "Search it with knowledge-search and name the document, page and clause."
)


class _Refusal(Exception):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


@asynccontextmanager
async def _lock(conversation_id: str) -> AsyncIterator[None]:
    entry = _locks.setdefault(conversation_id, _ConversationLock())
    entry.users += 1
    try:
        async with entry.lock:
            yield
    finally:
        entry.users -= 1
        if entry.users == 0 and _locks.get(conversation_id) is entry:
            del _locks[conversation_id]


def _to_runner(path: str) -> str:
    return WORKSPACE + path[len(DRAFT_ROOT) :]


def _to_drafts(path: str) -> str:
    return DRAFT_ROOT + path[len(WORKSPACE) :]


def _headers() -> dict[str, str]:
    header, signature = project_context.get_request_envelope_from_context()
    if not (header and signature):
        raise _Refusal(NO_ENVELOPE, "no_envelope")
    return bff_http.SignedEnvelope(header=header, signature=signature).headers()


def _too_large(file_name: str, size: int | None, budget: int) -> _Refusal:
    if size is not None and size > MAX_FILE_BYTES:
        return _Refusal(oversize_file_message(file_name, size), "too_large")
    return _Refusal(over_budget_message(file_name, size or budget + 1, budget, MAX_INPUT_BYTES), "too_large")


async def _document_bytes(name: str, budget: int) -> tuple[str, str, bytes, str | None, str]:
    try:
        resolved = await resolve_document(name)
    except Refused as refused:
        raise _Refusal(str(refused), "unresolved") from refused
    if isinstance(resolved, str):
        raise _Refusal(resolved, "unresolved")
    if not resolved.collection:
        raise _Refusal(
            f"'{resolved.file_name}' is a base-corpus document; read it with read_file instead.", "base_corpus"
        )
    headers = _headers()
    try:
        stored = await asyncio.to_thread(
            locate_stored_file,
            resolved.collection,
            resolved.file_name,
            headers,
            document_id=resolved.document_id,
            version=resolved.version,
            for_script=True,
        )
        data = await asyncio.to_thread(read_stored_file, stored, min(budget, MAX_FILE_BYTES))
    except StoredFileUnavailable as exc:
        if exc.reason == "too_large":
            raise _too_large(resolved.file_name, exc.size, budget) from exc
        if exc.reason == "licensed_copy":
            raise _Refusal(LICENSED_COPY.format(name=resolved.file_name), "licensed_copy") from exc
        if exc.reason == "ambiguous":
            raise _Refusal(ambiguous_name_message(resolved.file_name), "unresolved") from exc
        if exc.reason in VERSION_REFUSALS:
            message = version_refusal_message(resolved.file_name, resolved.version, exc.reason)
            raise _Refusal(message, "unreadable") from exc
        raise _Refusal(
            f"'{resolved.file_name}' could not be read for the script ({exc.reason}).", "unreadable"
        ) from exc
    note_collections_read([resolved.collection])
    return resolved.collection, resolved.file_name, data, resolved.document_id, version_tag(stored.served)


def input_name(file_name: str) -> str:
    base = file_name.replace("\\", "/").rsplit("/", 1)[-1]
    base = "".join(char for char in base if char.isprintable()).strip()
    return base if base.strip(".") else UNNAMED_INPUT


def unique_input_path(file_name: str, taken: Container[str]) -> str:
    base = input_name(file_name)
    stem, dot, suffix = base.rpartition(".")
    if not stem:
        stem, dot, suffix = base, "", ""
    path, count = f"{INPUT_DIR}{base}", 1
    while path in taken:
        count += 1
        path = f"{INPUT_DIR}{stem} ({count}){dot}{suffix}"
    return path


@dataclass
class _Sent:
    files: dict[str, bytes] = field(default_factory=dict)
    inputs: list[tuple[str, str]] = field(default_factory=list)
    documents: list[tuple[str, str | None]] = field(default_factory=list)
    existing: dict[str, int] = field(default_factory=dict)
    not_loaded: list[str] = field(default_factory=list)
    origins: dict[str, dict[str, str]] = field(default_factory=dict)
    versions: dict[str, int] = field(default_factory=dict)
    read_versions: dict[str, str] = field(default_factory=dict)
    data: list[tuple[str, str]] = field(default_factory=list)
    skills: list[str] = field(default_factory=list)
    skills_left_out: dict[str, str] = field(default_factory=dict)
    design: DesignSystem | None = None
    design_left_out: str | None = None


async def _inputs(backend: DraftBackend, documents: list[str]) -> _Sent:
    held = [entry for entry in await backend.afiles() if not _to_runner(entry[0]).startswith(MOUNTED_DIRS)]
    drafts = {_to_runner(path): data for path, data, _ in held}
    sent = _Sent(dict(drafts), existing={path: len(data) for path, data in drafts.items()})
    sent.versions = {path: version for path, _, version in held}
    used = sum(len(data) for data in sent.files.values())
    read: set[tuple[str, str, str]] = set()
    sent.not_loaded = list(dict.fromkeys(documents[MAX_DOCUMENTS:]))
    for name in documents[:MAX_DOCUMENTS]:
        collection, file_name, data, document_id, tag = await _document_bytes(name, MAX_INPUT_BYTES - used)
        if (collection, file_name, tag) in read:
            continue
        read.add((collection, file_name, tag))
        path = unique_input_path(file_name, {**sent.existing, **sent.files})
        sent.files[path] = data
        sent.inputs.append((file_name, path))
        if tag:
            sent.read_versions[path] = tag
        sent.documents.append((file_name, document_id))
        if document_id:
            sent.origins[path] = {
                "document_id": document_id,
                "name": input_name(file_name),
                "content_hash": content_hash(data),
            }
        used += len(data)
    return sent


def _input_line(name: str, path: str, sent: _Sent) -> str:
    tag = sent.read_versions.get(path)
    return f"'{name}' ({tag}) at {path}" if tag else f"'{name}' at {path}"


def dropped_inputs(sent: dict[str, bytes], result: RunResult) -> list[str]:
    return [
        _dropped_input(path, path in sent)
        for path, data in sorted(result.files.items())
        if path.startswith(INPUT_DIR) and sent.get(path) != data
    ]


MOUNTED_FOLDERS = {SKILLS_DIR: "a skill's folder", DESIGN_DIR: "the design system"}


def dropped_mounted_changes(result: RunResult) -> list[str]:
    dropped = []
    for root, folder in MOUNTED_FOLDERS.items():
        changed = [path for path in (*result.files, *result.deleted) if path.startswith(root)]
        if changed:
            dropped.append(
                f"{len(changed)} change(s) under {root} were dropped: {folder} is read-only in a run. "
                f"Write a changed copy elsewhere under {WORKSPACE}."
            )
    return dropped


async def _keep(backend: DraftBackend, sent: _Sent, result: RunResult) -> tuple[list[KeptFile], dict[str, str]]:
    kept: list[KeptFile] = []
    refused: dict[str, str] = {}
    for path, data in sorted(result.files.items()):
        if path.startswith(READ_ONLY_DIRS):
            continue
        draft_path = _to_drafts(path)
        origin = derived_origin(path, sent.origins)
        sent_version = sent.versions.get(draft_path) if path in sent.existing else None
        refusal = await backend.awrite_run_file(draft_path, data, derived_from=origin, over_version=sent_version)
        if refusal is None:
            kept.append(KeptFile(draft_path, len(data), new=path not in sent.existing))
        else:
            refused[draft_path] = refusal
    return kept, refused


async def _remove(backend: DraftBackend, sent: _Sent, result: RunResult) -> list[str]:
    gone = [path for path in result.deleted if path in sent.existing and not path.startswith(READ_ONLY_DIRS)]
    removed: list[str] = []
    for path in gone:
        draft = _to_drafts(path)
        if await backend.aremove(draft, version=sent.versions.get(draft, 0)):
            removed.append(draft)
    return removed


def _dropped_input(path: str, was_input: bool) -> str:
    if was_input:
        return (
            f"{path} was changed by the script; inputs are read-only, so the change was dropped. "
            f"Write the changed file to a path outside {INPUT_DIR} to keep it."
        )
    return f"{path} was dropped: nothing written under {INPUT_DIR} is kept. Write it elsewhere under {WORKSPACE}."


def _size(count: int) -> str:
    return f"{count / 1024:.1f} KB" if count < 1024 * 1024 else f"{count / (1024 * 1024):.1f} MB"


async def _value_lines(result: RunResult, tools: CodeTools) -> list[str]:
    if result.value is None:
        return []
    keep = partial(keep_cut_text, tools.conversation_id)
    return [f"value: {await shown_value(result.value, tools.readable(), keep)}"]


async def _answers_before_it_broke_off(tools: CodeTools) -> list[str]:
    if not tools.answers:
        return []
    answered = [{"call": answer.call, "text": answer.text} for answer in tools.answers]
    keep = partial(keep_cut_text, tools.conversation_id)
    return [
        "answers the other calls gave before the run broke off; use them and call again only for what is missing: "
        + await shown_value(answered, tools.answers, keep)
    ]


async def _shown_back(result: RunResult, tools: CodeTools) -> list[str]:
    lines = await _value_lines(result, tools)
    if result.status in FAILED_RUNS and tools.failures:
        lines.extend(await _answers_before_it_broke_off(tools))
    return lines


def _report(
    result: RunResult,
    sent: _Sent,
    kept: list[KeptFile],
    refused: dict[str, str],
    tools: CodeTools,
    shown_back: list[str],
) -> str:
    lines = [f"status: {result.status} ({result.duration_ms} ms)"]
    if tools.calls:
        lines.append(tools.summary())
        lines.extend(tools.failed())
        lines.extend(tools.proposed())
    if sent.inputs:
        lines.append("documents read: " + ", ".join(_input_line(name, path, sent) for name, path in sent.inputs))
    if sent.not_loaded:
        lines.append(not_loaded_message(sent.not_loaded, MAX_DOCUMENTS))
    if sent.data:
        lines.append("data read: " + ", ".join(f"{reference} at {path}" for reference, path in sent.data))
    if sent.skills:
        lines.append("skills in the run: " + ", ".join(f"{name} at {SKILLS_DIR}{name}/" for name in sent.skills))
    lines.extend(f"skill not in the run: {name} ({reason})" for name, reason in sent.skills_left_out.items())
    lines.extend(design_lines(sent))
    lines.extend(shown_back)
    if result.stdout:
        lines.append("stdout:\n" + shown_log(result.stdout))
    if result.stderr:
        lines.append("stderr:\n" + shown_log(result.stderr))
    lines.extend(tools.cited())
    written = ", ".join(f"{file.path} ({_size(file.size)})" for file in kept)
    lines.append("files written: " + (written or "none"))
    lines.extend(f"not kept: {reason}" for reason in refused.values())
    lines.extend(f"not kept: {reason}" for reason in dropped_inputs(sent.files, result))
    lines.extend(f"not kept: {dropped}" for dropped in dropped_mounted_changes(result))
    if kept:
        lines.append(
            "A written file stays in the working directory, unseen by the person: present_draft shows one they "
            "asked for or will use; `conversation-message-change` `act: draft-file` puts it into the project "
            "when asked."
        )
    return "\n".join(lines)


async def execute(
    runner_url: str,
    code: str,
    *,
    documents: list[str] | None = None,
    data: list[str] | None = None,
    timeout_seconds: int = 0,
    tools: dict[str, Any] | None = None,
) -> str:
    report, _ = await execute_reported(
        runner_url, code, documents=documents, data=data, timeout_seconds=timeout_seconds, tools=tools
    )
    return report


FAILED_RUNS = frozenset({"error", "timeout"})


async def execute_or_raise(runner_url: str, code: str, **kwargs: Any) -> str:
    report, failed = await execute_reported(runner_url, code, **kwargs)
    if failed:
        raise ReportedFailure(report)
    return report


async def execute_reported(
    runner_url: str,
    code: str,
    *,
    documents: list[str] | None = None,
    data: list[str] | None = None,
    timeout_seconds: int = 0,
    tools: dict[str, Any] | None = None,
) -> tuple[str, bool]:
    facts = RunFacts.of(code, documents, data)
    try:
        report = await _execute(
            facts, runner_url, code, list(documents or []), list(data or []), timeout_seconds, dict(tools or {})
        )
    finally:
        record_run(facts)
    return report, facts.status in FAILED_RUNS


MAX_DATA_PER_RUN = 10

NO_SCRATCH_RESULT = "No result at {path} in this conversation. Pass the path exactly as the tool result printed it."


async def _stage_scratch(sent: _Sent, conversation_id: str, paths: list[str]) -> None:
    store = await get_draft_store()
    for path in dict.fromkeys(paths):
        body = await read_scratch(store, conversation_id, path)
        if body is None:
            raise _Refusal(NO_SCRATCH_RESULT.format(path=path), "unknown_data")
        staged = unique_input_path(path, {**sent.existing, **sent.files})
        sent.files[staged] = body
        sent.data.append((path, staged))


async def _with_data(sent: _Sent, conversation_id: str, data: list[str]) -> _Sent:
    paths = [entry.strip() for entry in data if entry.strip()]
    if len(dict.fromkeys(paths)) > MAX_DATA_PER_RUN:
        raise _Refusal(
            f"A run takes at most {MAX_DATA_PER_RUN} tool results; {len(paths)} were named. Name fewer.",
            "too_many_data",
        )
    unknown = next((path for path in paths if not is_scratch_path(path)), None)
    if unknown is not None:
        raise _Refusal(NO_SCRATCH_RESULT.format(path=unknown), "unknown_data")
    await _stage_scratch(sent, conversation_id, paths)
    if sum(len(body) for body in sent.files.values()) > MAX_INPUT_BYTES:
        raise _Refusal(
            "The files and data for this run exceed 50 MB. Hand over fewer or narrower results.", "too_large"
        )
    return sent


def mounted_skill(name: str, files: dict[str, bytes]) -> dict[str, bytes]:
    return {f"{SKILLS_DIR}{name}/{path}": body for path, body in files.items()}


async def _with_skills(sent: _Sent, code: str) -> _Sent:
    runtime = current_skills()
    if runtime is None:
        return sent
    folders, failed = await asyncio.to_thread(runtime.run_folders, code)
    used = sum(len(body) for body in sent.files.values())
    for name, files in folders.items():
        size = sum(len(body) for body in files.values())
        if used + size > MAX_INPUT_BYTES:
            sent.skills_left_out[name] = f"its {size_text(size)} do not fit beside this run's other inputs"
            continue
        sent.files.update(mounted_skill(name, files))
        sent.skills.append(name)
        used += size
    sent.skills_left_out.update(failed)
    return sent


async def _with_design(sent: _Sent, conversation_id: str) -> _Sent:
    try:
        design = await asyncio.to_thread(fetch_design_system, conversation_id, _headers())
    except _Refusal:
        sent.design_left_out = "the run carries no signed request context to ask for it"
        return sent
    except DesignSystemUnavailable as exc:
        sent.design_left_out = str(exc)
        return sent
    if sum(len(body) for body in sent.files.values()) + design.size > MAX_INPUT_BYTES:
        sent.design_left_out = f"its {size_text(design.size)} do not fit beside this run's other inputs"
        return sent
    sent.files.update(design.mounted())
    sent.design = design
    return sent


def design_lines(sent: _Sent) -> list[str]:
    if sent.design is not None:
        design = sent.design
        return [f"design system in the run: {design.name} (r {design.revision[:8]}) at {DESIGN_DIR}"]
    if sent.design_left_out is not None:
        return [f"design system not in the run: {sent.design_left_out}; the files take no look from it"]
    return []


async def _unavailable(exc: RunnerUnavailable, tools: CodeTools) -> str:
    if not tools.calls:
        return f"Nothing was run: {exc}. Try once more; if it fails again, answer without running code."
    return "\n".join(
        [
            f"The run broke off: {exc}. Its tool calls before that did take place; run it again only for what is "
            "missing, and do not repeat a write listed here.",
            tools.summary(),
            *tools.failed(),
            *tools.proposed(),
            *await _answers_before_it_broke_off(tools),
            *tools.cited(),
        ]
    )


async def _run(runner_url: str, code: str, sent: _Sent, timeout_s: int, tools: CodeTools) -> RunResult:
    return await run_code(
        runner_url,
        code,
        language="ts",
        files=sent.files,
        timeout_ms=timeout_s * 1000,
        tools=tools.names,
        on_tool_call=tools.call,
    )


async def _execute(
    facts: RunFacts,
    runner_url: str,
    code: str,
    documents: list[str],
    data: list[str],
    timeout_seconds: int,
    tools: dict[str, Any],
) -> str:
    if not runner_url:
        facts.stop("unavailable", "no_runner")
        return NO_RUNNER
    conversation_id = project_context.get_conversation_id_from_context()
    if not conversation_id:
        facts.stop("refused", "no_conversation")
        return NO_CONVERSATION
    tools = in_turn_scope(tools) if tools else tools
    timeout_s = min(max(timeout_seconds or (TOOL_RUN_TIMEOUT_S if tools else DEFAULT_TIMEOUT_S), 1), MAX_TIMEOUT_S)
    async with _lock(conversation_id):
        backend = await get_draft_backend(conversation_id)
        try:
            given = await _with_data(await _inputs(backend, documents), conversation_id, data)
            sent = await _with_skills(await _with_design(given, conversation_id), code)
        except _Refusal as refusal:
            facts.stop("refused", refusal.code)
            return f"Nothing was run. {refusal}"
        facts.sent(sent.files, timeout_s)
        facts.design_system = sent.design.trace() if sent.design is not None else None
        stale = await changed_in_project(backend, [_to_drafts(path) for path in sent.files if path in sent.existing])
        progress = FileRunProgress.begin(code, sent.existing, sent.documents)
        callable_here = CodeTools(tools, conversation_id)
        try:
            result = await _run(runner_url, code, sent, timeout_s, callable_here)
        except RunnerUnavailable as exc:
            facts.called(callable_here)
            logger.warning("execute: %s", exc)
            facts.stop("unavailable", exc.code)
            progress.finish("unavailable", kept=[], elapsed_ms=0)
            return await _unavailable(exc, callable_here)
        facts.ran(result.status, result.duration_ms, result.stderr)
        facts.called(callable_here)
        if await is_erased(conversation_id):
            facts.stop("refused", "erased")
            return NO_CONVERSATION
        kept, refused = await _keep(backend, sent, result)
        removed = await _remove(backend, sent, result) if result.status == "ok" else []
        if await is_erased(conversation_id):
            await backend.aerase()
            facts.stop("refused", "erased")
            return NO_CONVERSATION
        facts.kept, facts.files_refused = kept, len(refused)
        deferred = await callable_here.after_the_run()
        shown_back = await _shown_back(result, callable_here)
        progress.finish(
            result.status, kept=kept, elapsed_ms=result.duration_ms, value=result.value, refused=tuple(refused)
        )
    later = [*deferred, *(f"removed from the working directory: {path}" for path in removed), *stale]
    return "\n".join([_report(result, sent, kept, refused, callable_here, shown_back), *later])
