from __future__ import annotations

import functools
import json
import math
import re
import threading
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any
from typing import NamedTuple

from fixture_bff import ROOT
from fixture_bff import _fold
from phrase_likeness import PhraseLikeness
from phrase_likeness import likeness_of

from agent.common.merged_routes import SLOTS

FIXTURES = ROOT / "apps" / "workspace" / "tests" / "fixtures" / "workspace"
BRAND = ROOT / "packages" / "brand" / "identity.json"
VOCABULARY = ROOT / "apps" / "workspace" / "bff" / "text" / "operation-search-vocabulary.json"

DEFAULT_SEARCH_LIMIT = 10
MAX_SEARCH_LIMIT = 50
MAX_SEARCH_QUERY_LENGTH = 200
PREFIX_MATCH_MIN_LENGTH = 5
COMPOUND_MIN_LENGTH = 10
MIN_WORD_LENGTH = 2
PHRASE_WEIGHT = 4
LIKE_ENOUGH_TO_LIST = 0.3
PROPOSED_TEXT = "Waits for the person: {summary} (proposal {proposal_id}). Nothing has changed yet."
OFFICE_SHELF = "office_shelf"
SHELF_ROUTE = {OFFICE_SHELF: "office", "personal": "personal"}
SHELF_REFUSAL = 'needs shelf: "office_shelf" for the office shelf, or a project id from project-list'

_NOT_ALNUM = re.compile(r"[^a-z0-9]+")


class Vocabulary:
    def __init__(self, path: Path = VOCABULARY) -> None:
        vocabulary = json.loads(path.read_text(encoding="utf-8"))
        self.terms: list[tuple[str, list[str]]] = list(vocabulary["terms"].items())
        self.inflections: frozenset[str] = frozenset(vocabulary["inflections"])
        self.phrases: list[tuple[list[str], list[str]]] = [
            (phrase.split(" "), meanings) for phrase, meanings in vocabulary["phrases"].items()
        ]

    def _is_form_of(self, word: str, term: str) -> bool:
        if len(term) < PREFIX_MATCH_MIN_LENGTH:
            return word == term
        return word.startswith(term) and word[len(term) :] in self.inflections

    def _meanings(self, word: str) -> list[str]:
        found: list[str] = []
        for term, meanings in self.terms:
            if self._is_form_of(word, term):
                found.extend(meaning for meaning in meanings if meaning not in found)
        return [meaning for meaning in found if meaning != word]

    def _compound(self, word: str) -> list[str]:
        if len(word) < COMPOUND_MIN_LENGTH:
            return []
        found = [
            (word.find(term), term) for term, _ in self.terms if len(term) >= PREFIX_MATCH_MIN_LENGTH and term in word
        ]
        found.sort(key=lambda entry: (entry[0], -len(entry[1])))
        parts: list[str] = []
        end = 0
        for at, term in found:
            if at < end:
                continue
            parts.append(term)
            end = at + len(term)
        return parts if len(parts) >= 2 else []

    def _take_phrases(self, words: list[str]) -> tuple[list[str], list[list[str]]]:
        rest = list(words)
        groups: list[list[str]] = []
        for phrase, meanings in self.phrases:
            size = len(phrase)
            at = next((i for i in range(len(rest)) if rest[i : i + size] == phrase), -1)
            while at >= 0:
                del rest[at : at + size]
                groups.append(list(meanings))
                at = next((i for i in range(len(rest)) if rest[i : i + size] == phrase), -1)
        return rest, groups

    def groups(self, query: str) -> list[list[str]]:
        words, groups = self._take_phrases([word for word in _NOT_ALNUM.split(_fold(query)) if word])
        for word in (word for word in words if len(word) >= MIN_WORD_LENGTH):
            parts = self._compound(word)
            for part in parts or [word]:
                groups.append([part, *self._meanings(part)])
        return groups


STOPWORDS = frozenset(
    "a about all am an and any are as at be by can do does for from get give has have how i in into is it its me my "
    "of on or our please show some tell that the their there this to under us want was we what when where which who "
    "why will with you your auf aus bei bitte das dem den der des die ein eine einem einen einer eines es fuer gibt "
    "hat ich im ist mir mit sagt sind und unser unsere von vom was welche welcher welches wer wie wir zu zum "
    "zur".split()
)
WORD_PREFIX_MIN_LENGTH = 4
BEST_VARIANT_WEIGHT = 0.25
_ES_PLURAL = re.compile(r"(?:ss|x|z|ch|sh)es$")


def _stem(word: str) -> str:
    if len(word) <= 4:
        return word
    if word.endswith("ies"):
        return word[:-3] + "y"
    if word.endswith("ing") and len(word) >= 6:
        return word[:-3]
    if word.endswith("ed") and len(word) >= 5:
        return word[:-2]
    if _ES_PLURAL.search(word):
        return word[:-2]
    if word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


class Words(NamedTuple):
    tokens: tuple[str, ...]
    one_per_line: str
    stems: frozenset[str]

    @classmethod
    def of(cls, tokens: tuple[str, ...]) -> Words:
        return cls(tokens, "".join(f"\n{token}" for token in tokens), frozenset(map(_stem, tokens)))

    def contain(self, word: str) -> bool:
        if _stem(word) in self.stems:
            return True
        return len(word) >= WORD_PREFIX_MIN_LENGTH and f"\n{word}" in self.one_per_line


@functools.lru_cache(maxsize=2**12)
def _words(text: str) -> Words:
    return Words.of(tuple(word for word in _NOT_ALNUM.split(_fold(text)) if len(word) >= MIN_WORD_LENGTH))


def _index(op: dict[str, Any]) -> tuple[Words, Words, Words]:
    variants = list(op.get("variants", {}).values())
    routes = [name for variant in variants for name in variant["routes"].values()]
    name = " ".join([op["name"], *routes])
    summary = ". ".join([op["summary"], *(variant["summary"] for variant in variants)])
    description = " ".join(
        [op["description"], *(json.loads(variant["describe"])["description"] for variant in variants)]
    )
    return _words(name), _words(summary), _words(description)


def _without_code_values(op: dict[str, Any]) -> dict[str, Any]:
    described = json.loads(op["describe"])
    code = op.get("variants", {}) if described.get("tier") == "code" else described.get("codeOnly", ())
    if not code:
        return op
    return {**op, "variants": {value: variant for value, variant in op["variants"].items() if value not in code}}


def _names(op: dict[str, Any]) -> list[str]:
    return [op["name"], *(name for variant in op.get("variants", {}).values() for name in variant["routes"].values())]


def _summaries(op: dict[str, Any]) -> dict[str, str]:
    if "variants" not in op:
        return {op["name"]: op["summary"]}
    return {f"{op['name']}#{value}": variant["summary"] for value, variant in op["variants"].items()}


def _values(op: dict[str, Any]) -> list[str]:
    return list(_summaries(op))


def _variant_indexes(op: dict[str, Any]) -> list[tuple[Words, Words, Words]]:
    return [
        (
            _words(" ".join([op["name"], value, *variant["routes"].values()])),
            _words(variant["summary"]),
            _words(json.loads(variant["describe"])["description"]),
        )
        for value, variant in op.get("variants", {}).items()
    ]


def _scorer(query: str, groups: list[list[str]], corpus: list[dict[str, Any]]) -> Any:
    lists_all = query.strip() == ""
    meaningful = [group for group in groups if group[0] not in STOPWORDS]
    groups = meaningful or groups
    indexed = [_index(op) for op in corpus]
    rarity: dict[str, float] = {}

    def weight(word: str) -> float:
        if not indexed:
            return 1.0
        if word not in rarity:
            df = sum(1 for fields in indexed if any(field.contain(word) for field in fields))
            rarity[word] = math.log(1 + len(indexed) / (1 + df))
        return rarity[word]

    def fit(fields: tuple[Words, Words, Words]) -> float:
        if not groups:
            return 1 if lists_all else 0
        name, summary, description = fields
        lead = Words.of(summary.tokens[:1])

        def place(word: str) -> int:
            return (
                (3 if name.contain(word) else 0)
                + (2 if summary.contain(word) else 0)
                + (1 if description.contain(word) else 0)
                + (1 if lead.contain(word) else 0)
            )

        total = 0.0
        matched = 0
        for group in groups:
            best = max(place(word) * weight(word) for word in group)
            matched += 1 if best > 0 else 0
            total += best
        return math.floor(total * (matched / len(groups)) * 1e6 + 0.5) / 1e6

    def score(op: dict[str, Any]) -> float:
        whole = fit(_index(op))
        if whole == 0:
            return 0
        return whole + BEST_VARIANT_WEIGHT * max(map(fit, _variant_indexes(op)), default=whole)

    return score


def _text(value: Any) -> str:
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, indent=2)


def _success(value: Any) -> dict[str, Any]:
    return {
        "content": [{"type": "text", "text": _text(value)}],
        "structuredContent": value if isinstance(value, dict) else {"result": value},
    }


def _failure(message: str) -> dict[str, Any]:
    return {"isError": True, "content": [{"type": "text", "text": message}]}


def _flat(call_input: Any) -> dict[str, Any]:
    given = call_input if isinstance(call_input, dict) else {}
    slots = {name: given[name] for name in SLOTS if isinstance(given.get(name), dict)}
    flat = {name: value for name, value in given.items() if name not in slots}
    for fields in slots.values():
        flat.update(fields)
    return flat


def _missing(schema: dict[str, Any], value: Any, where: str) -> list[str]:
    if not isinstance(schema, dict) or schema.get("type") != "object":
        return []
    present = value if isinstance(value, dict) else {}
    gaps = [f"{where}{key}" for key in schema.get("required") or [] if present.get(key) in (None, "")]
    for key, child in (schema.get("properties") or {}).items():
        if key in present:
            gaps.extend(_missing(child, present[key], f"{where}{key}."))
    return gaps


def _domains(op: dict[str, Any]) -> set[str]:
    return {op["domain"], *(name for variant in op.get("variants", {}).values() for name in variant["domains"])}


def _destructive_when(op: dict[str, Any]) -> dict[str, str]:
    values = op.get("variants", {})
    destructive = [value for value, variant in values.items() if variant["destructive"]]
    if not destructive or len(destructive) == len(values):
        return {}
    return {"destructiveWhen": f"{op['discriminator']}: {', '.join(destructive)}"}


def _value_refusal(op: dict[str, Any]) -> str:
    values = ", ".join(op["variants"])
    return (
        f"{op['name']} needs {op['discriminator']}: one of {values}. "
        f'describe-operation with {{ name: "{op["name"]}", variant }} shows the input of one.'
    )


class FixtureWorkspace:
    def __init__(self, directory: Path = FIXTURES) -> None:
        catalog = json.loads((directory / "catalog.json").read_text(encoding="utf-8"))
        self.operations: list[dict[str, Any]] = catalog["operations"]
        self.by_name = {op["name"]: op for op in self.operations}
        self.office = json.loads((directory / "office.json").read_text(encoding="utf-8"))
        rendered = directory / "rendered.json"
        written = rendered.read_text(encoding="utf-8") if rendered.exists() else "{}"
        name = json.loads(BRAND.read_text(encoding="utf-8"))["name"]
        self.rendered: dict[str, Any] = json.loads(written.replace("{productName}", name))
        self.vocabulary = Vocabulary()
        self.searched = [_without_code_values(op) for op in self.operations]
        offered = {value: summary for op in self.operations for value, summary in _summaries(op).items()}
        self.likeness = PhraseLikeness({**catalog["notOffered"], **offered})
        self._filed: dict[str, list[tuple[str, str]]] = {}
        self._lock = threading.Lock()

    def rank(self, query: str, domain: str | None = None) -> list[dict[str, Any]]:
        query = query[:MAX_SEARCH_QUERY_LENGTH]
        operations = self._ranked(query)
        score = self._standing(query, operations)
        hits = [
            {
                "name": op["name"],
                "summary": op["summary"],
                "domain": op["domain"],
                "readOnly": op["readOnly"],
                "destructive": op["destructive"],
                **_destructive_when(op),
                "score": score(op),
            }
            for op in operations
            if (not domain or domain in _domains(op)) and _values(op)
        ]
        groups = self.vocabulary.groups(query)
        asked = [group for group in groups if group[0] not in STOPWORDS] or groups

        def coverage(hit: dict[str, Any]) -> int:
            tokens = _words(hit["name"]).tokens
            return sum(1 for group in asked if any(word in tokens for word in group))

        return sorted((hit for hit in hits if hit["score"] > 0), key=lambda hit: (-hit["score"], -coverage(hit)))

    def _ranked(self, query: str) -> list[dict[str, Any]]:
        named = query.strip().lower()
        return [
            op if named in _names(op) else searched for op, searched in zip(self.operations, self.searched, strict=True)
        ]

    def _standing(self, query: str, operations: list[dict[str, Any]]) -> Callable[[dict[str, Any]], float]:
        words = _scorer(query, self.vocabulary.groups(query), operations)
        most = max(map(words, operations)) or 1
        is_a_name = any(query.strip().lower() in _names(op) for op in self.operations)
        similar = self.likeness.similar("" if is_a_name else query)

        def score(op: dict[str, Any]) -> float:
            said = words(op)
            nearest, likeness = likeness_of(similar, _values(op))
            return 0 if said == 0 and nearest < LIKE_ENOUGH_TO_LIST else said / most + PHRASE_WEIGHT * likeness

        return score

    def search(self, arguments: dict[str, Any]) -> dict[str, Any]:
        query = str(arguments.get("query") or "")
        domain = arguments.get("domain")
        domains = sorted({op["domain"] for op in self.operations})
        if domain is not None and domain not in domains:
            expected = " | ".join(f"'{name}'" for name in domains)
            return _failure(f"search-operations: Invalid enum value. Expected {expected}, received '{domain}'")
        limit = max(1, min(int(arguments.get("limit") or DEFAULT_SEARCH_LIMIT), MAX_SEARCH_LIMIT))
        hits = self.rank(query, domain)
        shown = [{key: value for key, value in hit.items() if key != "score"} for hit in hits[:limit]]
        return _success(
            {
                "total": len(hits),
                "operations": shown,
                "next": (
                    "Nothing matched. Try other words (the catalog is English), drop the domain filter, "
                    "or call report-missing-operation."
                    if not shown
                    else "Call describe-operation for the input schema, then call-operation."
                ),
            }
        )

    def _unknown(self, name: str) -> dict[str, Any]:
        near = [hit["name"] for hit in self.rank(name)[:5]]
        hint = f" Closest: {', '.join(near)}." if near else ""
        return _failure(f'Unknown operation "{name}".{hint} Use search-operations to find the right name.')

    def describe(self, arguments: dict[str, Any]) -> dict[str, Any]:
        name = str(arguments.get("name") or "")
        op = self.by_name.get(name)
        if op is None:
            return self._unknown(name)
        value = arguments.get("variant")
        if value is not None:
            variant = (op.get("variants") or {}).get(value)
            if variant is None:
                return _failure(_value_refusal(op))
            op = variant
        data = json.loads(op["describe"])
        schema = json.dumps(data["inputSchema"], ensure_ascii=False, separators=(",", ":"))
        text = op["describeText"].replace("{summary}", data["summary"]).replace("{description}", data["description"])
        values = "\n".join(f"{value}: {line}" for value, line in data.get("variants", {}).items())
        text = text.replace("{values}", values).replace("{inputSchema}", schema)
        return {"content": [{"type": "text", "text": text}], "structuredContent": data}

    def _read(self, op: dict[str, Any], call_input: dict[str, Any], route: str) -> dict[str, Any]:
        data = (self.office.get("reads") or {}).get(route)
        if data is None:
            return _failure(f"{op['name']} failed on the server. Try again; if it persists, report it.")
        key = call_input.get("id") or call_input.get("projectId")
        if isinstance(data, dict) and key is not None and key in data:
            return _success(data[key])
        if isinstance(data, dict) and any(_is_project_id(k, self.office) for k in data):
            return _success({})
        return _success(data)

    def _propose(self, op: dict[str, Any], call_input: dict[str, Any], conversation: str | None) -> dict[str, Any]:
        schema = json.loads(op["describe"]).get("inputSchema") or {}
        gaps = _missing(schema, call_input, "")
        if gaps:
            return _failure(
                f"Invalid input: {', '.join(gaps)} required. Use describe-operation for {op['name']} to see "
                "its input schema."
            )
        facts = [
            f"{key}: {value}"
            for key, value in call_input.items()
            if key not in {op.get("discriminator"), "shelf", "idempotencyKey"}
            and isinstance(value, str | int | float | bool)
            and str(value).strip()
        ][:4]
        summary = op["summary"].rstrip(".") + (f" ({', '.join(facts)})" if facts else "")
        seed = json.dumps([conversation, op["name"], call_input], sort_keys=True, ensure_ascii=False)
        proposal_id = str(uuid.uuid5(uuid.NAMESPACE_URL, seed))
        with self._lock:
            filed = self._filed.setdefault(conversation or "", [])
            if all(existing != proposal_id for existing, _ in filed):
                filed.append((proposal_id, summary))
        return {
            "content": [{"type": "text", "text": PROPOSED_TEXT.format(summary=summary, proposal_id=proposal_id)}],
            "structuredContent": {
                "decision": "propose",
                "proposalId": proposal_id,
                "summary": summary,
                "operation": op["name"],
            },
        }

    def call(self, arguments: dict[str, Any], conversation: str | None) -> dict[str, Any]:
        name = str(arguments.get("name") or "")
        op = self.by_name.get(name)
        if op is None:
            return self._unknown(name)
        call_input = _flat(arguments.get("input"))
        if "variants" not in op:
            if op["readOnly"]:
                return self._read(op, call_input, op["name"])
            return self._propose(op, call_input, conversation)
        variant = op["variants"].get(call_input.get(op["discriminator"]) or op.get("defaultValue"))
        if variant is None:
            return _failure(_value_refusal(op))
        routes = variant["routes"]
        shelf = call_input.get("shelf") or call_input.get("id")
        if "any" not in routes and not shelf:
            return _failure(f"{op['name']} {SHELF_REFUSAL}.")
        route = routes.get("any") or routes.get(SHELF_ROUTE.get(shelf, "project"))
        if route is None:
            return _failure(f"{op['name']} has no {shelf} shelf.")
        if variant["readOnly"]:
            on_project = {**call_input, "id": shelf}
            return self._read(op, on_project if route == routes.get("project") else call_input, route)
        return self._propose(
            {**variant, "name": op["name"], "discriminator": op["discriminator"]}, call_input, conversation
        )

    def handle(self, body: dict[str, Any], conversation: str | None) -> dict[str, Any]:
        params = body.get("params") if isinstance(body.get("params"), dict) else {}
        tool = params.get("name")
        arguments = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        if tool == "search-operations":
            result = self.search(arguments)
        elif tool == "describe-operation":
            result = self.describe(arguments)
        elif tool == "call-operation":
            result = self.call(arguments, conversation)
        elif tool == "report-missing-operation":
            result = _success({"status": "recorded"})
        else:
            return {
                "jsonrpc": "2.0",
                "id": body.get("id"),
                "error": {"code": -32602, "message": f"Unknown tool {tool}"},
            }
        return {"jsonrpc": "2.0", "id": body.get("id"), "result": result}

    def turn_context(self, conversation: str | None, with_workspace: bool = True) -> dict[str, Any]:
        block = self.rendered.get("workspace") if with_workspace else None
        if block:
            block = self._with_proposals(block, conversation)
        return {
            "data": {
                "projectContext": None,
                "projectMemory": None,
                "orgInstructions": None,
                "drewOnOtherProjects": False,
                **({"workspace": block.replace("{conversation}", conversation or "none")} if block else {}),
            }
        }

    def _with_proposals(self, block: str, conversation: str | None) -> str:
        with self._lock:
            filed = list(self._filed.get(conversation or "", []))
        if not filed:
            return block
        template = self.rendered["proposalLine"]
        lines = [template.replace("{id}", pid).replace("{summary}", summary) for pid, summary in reversed(filed[-8:])]
        return block.replace(
            "proposals made in this conversation: none", "\n".join([self.rendered["proposalsHeader"], *lines])
        )


def _is_project_id(key: str, office: dict[str, Any]) -> bool:
    return any(project["id"] == key for project in office.get("projects") or [])


def workspace_calls(log_path: Path, conversation_id: str) -> list[dict[str, Any]]:
    if not log_path.exists():
        return []
    calls = []
    for line in log_path.read_text(encoding="utf-8").splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if entry.get("path") != "/api/mcp" or entry.get("conversation") != conversation_id:
            continue
        params = (entry.get("body") or {}).get("params") or {}
        calls.append(
            {
                "tool": params.get("name"),
                "arguments": params.get("arguments") or {},
                "result": entry.get("result") or {},
            }
        )
    return calls
