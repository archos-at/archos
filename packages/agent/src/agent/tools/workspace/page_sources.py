from __future__ import annotations

from collections.abc import Callable
from typing import Any

from agent.citations.page_citations import CitedText
from agent.citations.page_citations import with_page_citations
from agent.citations.passage_ids import cites_passage_ids
from agent.citations.passage_ids import reads_german
from agent.citations.registry import SourceRegistry
from agent.citations.session import get_session_registry
from agent.common.merged_routes import route_of

from .client import ToolResult
from .pages import PAGE_ADD
from .pages import PAGE_EDIT

QUOTE_ABSENT = "quote_absent"

_KEY = "idempotencyKey"
_KEY_CHARS = 240

_TEXT_FIELDS = {PAGE_ADD: ("markdown",), PAGE_EDIT: ("wholeText",)}
_TEXTS_IN_LISTS = {PAGE_EDIT: {"edits": "newText", "insert": "markdown"}}

Cite = Callable[[str], str]
Send = Callable[[dict[str, Any]], ToolResult]


def sent_with_sources(send: Send, arguments: dict[str, Any]) -> ToolResult:
    route = route_of(str(arguments.get("name") or "").strip(), arguments.get("input"))
    given = arguments.get("input")
    registry = get_session_registry()
    if route not in _TEXT_FIELDS or not isinstance(given, dict) or registry is None:
        return send(arguments)
    cited, chosen = _cited(route, given, registry)
    result = send({**arguments, "input": cited}) if cited != given else send(arguments)
    absent = _absent_quotes(result) & chosen
    if not absent:
        return result
    again, _ = _cited(route, given, registry, without=absent)
    return send({**arguments, "input": _under_a_new_key(again)})


def _cited(
    route: str, given: dict[str, Any], registry: SourceRegistry, without: frozenset[str] = frozenset()
) -> tuple[dict[str, Any], frozenset[str]]:
    texts = _texts(route, given)
    german = reads_german("\n".join(texts)) if any(cites_passage_ids(text) for text in texts) else False
    chosen: set[str] = set()

    def cite(text: str) -> str:
        cited: CitedText = with_page_citations(text, registry, german=german, without=without)
        chosen.update(cited.quotes)
        return cited.text

    return _with_texts(route, given, cite), frozenset(chosen)


def _texts(route: str, given: dict[str, Any]) -> list[str]:
    found: list[str] = []

    def note(text: str) -> str:
        found.append(text)
        return text

    _with_texts(route, given, note)
    return found


def _with_texts(route: str, given: dict[str, Any], change: Cite) -> dict[str, Any]:
    changed = _with_own_texts(route, given, change)
    if isinstance(body := given.get("body"), dict):
        changed["body"] = _with_own_texts(route, body, change)
    return changed


def _with_own_texts(route: str, record: dict[str, Any], change: Cite) -> dict[str, Any]:
    changed = {**record, **_changed_fields(record, _TEXT_FIELDS[route], change)}
    for name, field in _TEXTS_IN_LISTS.get(route, {}).items():
        if isinstance(items := record.get(name), list):
            changed[name] = [_with_field(item, field, change) for item in items]
    return changed


def _with_field(item: Any, field: str, change: Cite) -> Any:
    return {**item, **_changed_fields(item, (field,), change)} if isinstance(item, dict) else item


def _changed_fields(record: dict[str, Any], names: tuple[str, ...], change: Cite) -> dict[str, str]:
    return {name: change(value) for name in names if isinstance(value := record.get(name), str)}


def _absent_quotes(result: ToolResult) -> frozenset[str]:
    details = (result.problem or {}).get("details") if result.is_error else None
    if not isinstance(details, dict) or details.get("reason") != QUOTE_ABSENT:
        return frozenset()
    quotes = details.get("quotes")
    return frozenset(quote for quote in quotes if isinstance(quote, str)) if isinstance(quotes, list) else frozenset()


def _under_a_new_key(given: dict[str, Any]) -> dict[str, Any]:
    key = given.get(_KEY)
    return {**given, _KEY: f"{key[:_KEY_CHARS]}:unquoted"} if isinstance(key, str) else given
