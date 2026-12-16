from __future__ import annotations

import json
import logging
import re
from functools import cache
from typing import Any

from agent.common.merged_routes import route_of
from agent.common.status_keys import KEY_ACTION_CARD
from agent.common.status_keys import KEY_ACTION_HISTORY_READ
from agent.common.status_keys import KEY_ACTION_RESULTS_READ
from agent.common.status_keys import KEY_RETRIEVAL_CLAUSE
from agent.common.status_keys import KEY_RETRIEVAL_PAGE
from agent.common.status_keys import KEY_RETRIEVAL_READ
from agent.common.status_keys import OPERATION_STATUS_KEYS
from agent.common.tool_declaration import declared_member
from agent.common.tool_declaration import declared_tool
from agent.common.tool_declaration import declared_tools
from agent.common.turn_status import clip
from agent.common.workspace_records import WORKSPACE_CALL

logger = logging.getLogger(__name__)

KNOWLEDGE_SEARCH_TOOL = "knowledge_search"


READ_PASSAGE_TOOL = "read_passage"


READ_FILE_TOOL = "read_file"


LEGAL_DATABASE = "ris"

_UNBOUND_SEARCH_CORPORA: tuple[tuple[str, str], ...] = (
    ("ris_", LEGAL_DATABASE),
    ("advanced_web_search", "web"),
)


_UNBOUND_ACTION_KEYS = {"emit_card": KEY_ACTION_CARD}


@cache
def _search_prefixes() -> tuple[tuple[str, str], ...]:
    declared = tuple(
        (declaration.name, declaration.corpus) for declaration in declared_tools() if declaration.corpus is not None
    )
    members = tuple(
        (member.name, member.corpus)
        for declaration in declared_tools()
        for member in declaration.members
        if member.corpus is not None
    )
    return (*declared, *members, *_UNBOUND_SEARCH_CORPORA)


_AGENT_FILE_READ_KEYS = {"results": KEY_ACTION_RESULTS_READ, "history": KEY_ACTION_HISTORY_READ}


def action_status_key(base: str, args: Any, name: str = "") -> str | None:
    if base in FILESYSTEM_READ_TOOLS:
        from agent.common.estate_paths import call_mount

        key = _AGENT_FILE_READ_KEYS.get(str(call_mount(base, args)))
        if key is not None:
            return key
    if base == WORKSPACE_CALL and isinstance(args, dict):
        key = OPERATION_STATUS_KEYS.get(route_of(str(args.get("name") or "").strip(), args.get("input")))
        if key is not None:
            return key
    member = declared_member(name)
    if member is not None:
        return member.status
    tool = declared_tool(base)
    if tool is not None:
        return tool.status
    return _UNBOUND_ACTION_KEYS.get(base)


_QUERY_KEYS = ("query", "search_query", "question", "q", "text", "name_contains", "pattern")


_SELECTOR_ARGS = frozenset({"action", "scope", "path", "file_path", "glob", "output_mode", "mode", "match"})


def _is_selector(name: str) -> bool:
    return name in _SELECTOR_ARGS or name.endswith("_id")


CONCLUSION_ARG = "conclusion"


CONCLUSION_DESCRIPTION = "Optional: one line on what you are looking for, shown to the person. No effect on the result."


CHECKPOINT_FROM_ARGUMENT = "argument"


CHECKPOINT_FROM_PROSE = "prose"


CHECKPOINT_FROM_NONE = "none"


LOCATOR_TOOL_BASENAMES = frozenset({READ_PASSAGE_TOOL, READ_FILE_TOOL})


MAX_DOCUMENT_CHARS = 64


_TOOL_NAME_SEPARATORS = ("__", ".")


def tool_basename(tool_name: str) -> str:
    base = tool_name or ""
    for separator in _TOOL_NAME_SEPARATORS:
        if separator in base:
            base = base.rsplit(separator, 1)[-1]
    return base


def _search_corpus(base: str) -> str | None:
    tool = declared_tool(base) or declared_member(base)
    if tool is not None:
        return tool.corpus
    for prefix, corpus in _search_prefixes():
        if base.startswith(prefix):
            return corpus
    return None


FILESYSTEM_READ_TOOLS = frozenset({"ls", "glob", "grep", READ_FILE_TOOL})


def call_corpus(base: str, args: Any) -> str | None:
    if base not in FILESYSTEM_READ_TOOLS:
        return _search_corpus(base)
    from agent.common.estate_paths import AGENT_FILE_MOUNTS
    from agent.common.estate_paths import call_mount

    mount = call_mount(base, args)
    if mount is None or mount in AGENT_FILE_MOUNTS:
        return None
    return "knowledge" if mount == "law" else "documents"


def tool_fetches_evidence(base: str) -> bool:
    if base in FILESYSTEM_READ_TOOLS:
        return True
    return bool(base) and _search_corpus(base) is not None


SKILLS_ROOT = "/skills/"


def is_skill_read(call: Any) -> bool:
    if not isinstance(call, dict) or tool_basename(str(call.get("name") or "")) != "read_file":
        return False
    args = call.get("args")
    path = args.get("file_path") if isinstance(args, dict) else None
    return isinstance(path, str) and path.startswith(SKILLS_ROOT)


def is_search_call(call: Any) -> bool:
    if not isinstance(call, dict):
        return False
    base = tool_basename(str(call.get("name") or ""))
    if base in FILESYSTEM_READ_TOOLS:
        return call_corpus(base, call.get("args")) is not None
    return tool_fetches_evidence(base)


def is_retrieval_round(tool_calls: list[dict[str, Any]] | None) -> bool:
    return any(is_search_call(call) for call in tool_calls or ())


_SIGNATURE_SEPARATOR = "\x1f"


def _argument_text(args: dict[str, Any], name: str, *, fold_case: bool = False) -> str:
    value = args.get(name)
    text = str(value).strip() if value is not None else ""
    return text.casefold() if fold_case else text


def _page_text(value: Any) -> str:
    text = str(value).strip() if value is not None else ""
    if not text:
        return ""
    try:
        return str(int(text))
    except ValueError:
        return text


def _pages_text(value: Any) -> str:
    text = str(value).strip() if value is not None else ""
    return "".join(text.replace("\u2013", "-").replace("\u2014", "-").lower().split())


def _search_signature(args: dict[str, Any]) -> str:
    filters = args.get("filters")
    canonical = (
        json.dumps(filters, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str) if filters else ""
    )
    parts = [
        "knowledge_search",
        " ".join(str(args.get("query") or "").split()).casefold(),
        _argument_text(args, "doc_class"),
        _argument_text(args, "title_contains"),
        _argument_text(args, "file_name", fold_case=True),
        _argument_text(args, "folder"),
        canonical,
    ]
    if str(args.get("match") or "").strip().lower() == "exact":
        parts.append("exact")
    return _SIGNATURE_SEPARATOR.join(parts)


def _clause_argument(args: dict[str, Any]) -> str:
    return _argument_text(args, "clause") or _argument_text(args, "punkt")


def _passage_signature(args: dict[str, Any]) -> str:
    return _SIGNATURE_SEPARATOR.join(
        [
            "read_passage",
            _argument_text(args, "document", fold_case=True),
            _clause_argument(args).strip("."),
            _page_text(args.get("page")),
            _pages_text(args.get("pages")),
            str(args.get("cursor") or "").strip(),
        ]
    )


FETCH_FAILED_MARKER = "[fetch failed]"


def fetch_signature(call: Any) -> str | None:
    if not isinstance(call, dict):
        return None
    args = call.get("args")
    if not isinstance(args, dict):
        return None
    base = tool_basename(str(call.get("name") or ""))
    if base == "knowledge_search":
        return _search_signature(args)
    if base == "read_passage":
        return _passage_signature(args)
    if base in (READ_FILE_TOOL, "grep"):
        return _filesystem_signature(base, args)
    return None


def _filesystem_signature(base: str, args: dict[str, Any]) -> str | None:
    from agent.common.estate_paths import nfc
    from agent.common.estate_paths import reaches_agent_files_only

    if reaches_agent_files_only(base, args):
        return None
    if base == READ_FILE_TOOL and not _argument_text(args, "file_path"):
        return None
    if base == READ_FILE_TOOL:
        parts = [
            READ_FILE_TOOL,
            nfc(_argument_text(args, "file_path", fold_case=True)),
            _pages_text(args.get("pages")),
            _clause_argument(args).strip("."),
            _page_text(args.get("offset")),
            _page_text(args.get("limit")),
        ]
        return _SIGNATURE_SEPARATOR.join(parts)
    return _SIGNATURE_SEPARATOR.join(
        [
            "grep",
            " ".join(str(args.get("pattern") or "").split()).casefold(),
            nfc(_argument_text(args, "path", fold_case=True)),
            _argument_text(args, "glob", fold_case=True),
            _argument_text(args, "output_mode") or "files_with_matches",
            _argument_text(args, "mode") or "exact",
            _argument_text(args, "stemmed", fold_case=True),
            _argument_text(args, "context"),
            _argument_text(args, "max_count"),
        ]
    )


def locator_line(args: Any) -> tuple[str, dict[str, str]] | None:
    if not isinstance(args, dict):
        return None
    asked = str(args.get("document") or "").strip() or _file_path_document(args)
    if not asked:
        return None
    clause = _clause_argument(args).strip()
    page = args.get("page")
    if page is None or not str(page).strip():
        page = args.get("pages")
    if not clause and (page is None or not str(page).strip()):
        return None
    document = person_document_name(asked)
    if document is None:
        return KEY_RETRIEVAL_READ, {}
    values = {"document": clip(document, MAX_DOCUMENT_CHARS)}
    if clause:
        return KEY_RETRIEVAL_CLAUSE, {**values, "clause": clause}
    return KEY_RETRIEVAL_PAGE, values


_FILE_EXTENSION_RE = re.compile(r"\.(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,5}$")
_STORED_NAME_RE = re.compile(r"(?:^|[-_])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*[0-9])[0-9a-f]{10,}$", re.IGNORECASE)


def _registered_title(leaf: str) -> str | None:
    from agent.citations.session import get_session_registry
    from agent.knowledge.restricted_use import may_name

    registry = get_session_registry()
    if registry is None:
        return None
    for entry in registry.entries_named(leaf):
        title = (entry.title or "").strip()
        if title and title.casefold() != leaf.casefold() and may_name(entry.collection):
            return title
    return None


def document_title(name: str) -> str | None:
    from agent.common.norm_registry import guess_display_title

    leaf = name.strip().rsplit("/", 1)[-1].strip()
    return (_registered_title(leaf) or guess_display_title(leaf)) if leaf else None


def person_document_name(name: str) -> str | None:
    leaf = name.strip().rsplit("/", 1)[-1].strip()
    if not leaf:
        return None
    titled = document_title(leaf)
    if titled:
        return titled
    stem = _FILE_EXTENSION_RE.sub("", _FILE_EXTENSION_RE.sub("", leaf)).strip()
    if not stem or _STORED_NAME_RE.search(stem):
        return None
    return stem


def _file_path_document(args: dict[str, Any]) -> str:
    return str(args.get("file_path") or "").strip().rstrip("/").rsplit("/", 1)[-1]


def query_text(args: Any) -> str | None:
    if not isinstance(args, dict):
        return None
    for key in _QUERY_KEYS:
        value = args.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    for name, value in args.items():
        if name == CONCLUSION_ARG or _is_selector(name):
            continue
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def _conclusion_argument(calls: list[dict[str, Any]]) -> str | None:
    for call in calls:
        args = call.get("args")
        if not isinstance(args, dict):
            continue
        value = args.get(CONCLUSION_ARG)
        if isinstance(value, str) and value.strip():
            return " ".join(value.split())
    return None


def resolve_conclusion(calls: list[dict[str, Any]], prose: str | None) -> tuple[str, str]:
    argument = _conclusion_argument(calls)
    if argument:
        return argument, CHECKPOINT_FROM_ARGUMENT
    text = " ".join(str(prose).split()) if prose else ""
    if text:
        return text, CHECKPOINT_FROM_PROSE
    return "", CHECKPOINT_FROM_NONE
