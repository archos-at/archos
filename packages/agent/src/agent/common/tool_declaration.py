from __future__ import annotations

import json
import re
from dataclasses import dataclass
from dataclasses import field
from enum import StrEnum
from functools import cache
from pathlib import Path
from typing import Any

INDEX_PATH = Path(__file__).with_name("tool_declarations.json")

_STATUS_KEY = re.compile(r"^status\.action\.[a-z][A-Za-z]*$")
_STEP_KIND = re.compile(r"^[a-z][A-Za-z]*$")
_TOOL_NAME = re.compile(r"^[a-z][a-z0-9_]*$")


class Needs(StrEnum):
    PROJECT = "project"
    ORGANIZATION = "organization"
    PERSON = "person"


class Scripts(StrEnum):
    NOT_CALLABLE = "not_callable"
    IN_THE_RUN = "in_the_run"
    AFTER_THE_RUN = "after_the_run"


class RestrictedKind(StrEnum):
    REPORTS = "reports"
    LISTS_NOTHING_RESTRICTED = "lists_nothing_restricted"
    NO_COLLECTION_CONTENT = "no_collection_content"
    EXTERNAL = "external"


@dataclass(frozen=True)
class Restricted:
    kind: RestrictedKind
    proof: str

    def __post_init__(self) -> None:
        object.__setattr__(self, "kind", RestrictedKind(self.kind))
        if not self.proof.strip():
            raise ValueError("Restricted needs its proof: the test that pins it, or why nothing needs pinning")
        if self.kind is RestrictedKind.REPORTS and "::" not in self.proof:
            raise ValueError("a tool that reports what it read names the test that proves it (path::test)")


@dataclass(frozen=True, kw_only=True)
class Source:
    source: str
    records: bool = False


@dataclass(frozen=True)
class NotASource:
    reason: str

    def __post_init__(self) -> None:
        if not self.reason.strip():
            raise ValueError("NotASource needs the reason the tool's output is never evidence")


@dataclass(frozen=True)
class ThroughMounts:
    reason: str


Evidence = Source | NotASource | ThroughMounts


@dataclass(frozen=True, kw_only=True)
class Member:
    name: str
    status: str | None
    step: str | None
    writes_project_state: bool
    scripts: Scripts
    evidence: Source | None = None
    corpus: str | None = None

    def __post_init__(self) -> None:
        _check_names(self.name, self.status, self.step)
        if self.corpus is not None and self.status is not None:
            raise ValueError(f"{self.name}: a call is phrased as a search of `corpus` or as `status`, not both")
        if self.scripts is Scripts.AFTER_THE_RUN:
            raise ValueError(f"{self.name}: only a whole tool waits for the end of a run")


@dataclass(frozen=True, kw_only=True)
class ToolDeclaration:
    name: str
    nat_type: str | None
    chat: bool
    evidence: Evidence
    corpus: str | None
    status: str | None
    step: str | None
    writes_project_state: bool
    needs: frozenset[Needs]
    scripts: Scripts
    restricted: Restricted
    members: tuple[Member, ...] = field(default=())

    def __post_init__(self) -> None:
        _check_names(self.name, self.status, self.step)
        if self.corpus is not None and self.status is not None:
            raise ValueError(f"{self.name}: a call is phrased as a search of `corpus` or as `status`, not both")
        if self.members and self.nat_type is None:
            raise ValueError(f"{self.name}: only a NAT function group has members")
        object.__setattr__(self, "needs", frozenset(Needs(need) for need in self.needs))

    @property
    def is_group(self) -> bool:
        return bool(self.members)

    @property
    def built_by_nat(self) -> bool:
        return self.nat_type is not None


def _check_names(name: str, status: str | None, step: str | None) -> None:
    if not _TOOL_NAME.match(name):
        raise ValueError(f"{name!r} is no tool name: lower case, digits and underscores")
    if status is not None and not _STATUS_KEY.match(status):
        raise ValueError(f"{name}: {status!r} is no action status key (status.action.<camelCase>)")
    if step is not None and not _STEP_KIND.match(step):
        raise ValueError(f"{name}: {step!r} is no step kind (the camelCase id under thinking.stepName)")


_DECLARED: dict[str, ToolDeclaration] = {}


def declare(declaration: ToolDeclaration) -> ToolDeclaration:
    known = _DECLARED.get(declaration.name)
    if known is not None and known != declaration:
        raise ValueError(f"{declaration.name} is declared twice, differently")
    _DECLARED[declaration.name] = declaration
    return declaration


def live_declarations() -> tuple[ToolDeclaration, ...]:
    return tuple(sorted(_DECLARED.values(), key=lambda declaration: declaration.name))


def to_record(declaration: ToolDeclaration) -> dict[str, Any]:
    evidence = declaration.evidence
    return {
        "name": declaration.name,
        "nat_type": declaration.nat_type,
        "chat": declaration.chat,
        "evidence": _evidence_record(evidence),
        "corpus": declaration.corpus,
        "status": declaration.status,
        "step": declaration.step,
        "writes_project_state": declaration.writes_project_state,
        "needs": sorted(declaration.needs),
        "scripts": str(declaration.scripts),
        "restricted": {"kind": str(declaration.restricted.kind), "proof": declaration.restricted.proof},
        "members": [_member_record(member) for member in declaration.members],
    }


def _member_record(member: Member) -> dict[str, Any]:
    record: dict[str, Any] = {
        "name": member.name,
        "status": member.status,
        "step": member.step,
        "writes_project_state": member.writes_project_state,
        "scripts": str(member.scripts),
    }
    if member.evidence is not None:
        record["evidence"] = _evidence_record(member.evidence)
    if member.corpus is not None:
        record["corpus"] = member.corpus
    return record


def _member(record: dict[str, Any]) -> Member:
    evidence = _evidence(record["evidence"]) if "evidence" in record else None
    if evidence is not None and not isinstance(evidence, Source):
        raise ValueError(f"{record['name']}: a member is evidence of a source or of nothing of its own")
    return Member(**{**record, "scripts": Scripts(record["scripts"]), "evidence": evidence})


def _evidence_record(evidence: Evidence) -> dict[str, Any]:
    if isinstance(evidence, Source):
        return {"source": evidence.source, "records": evidence.records}
    if isinstance(evidence, ThroughMounts):
        return {"through_mounts": evidence.reason}
    return {"not_a_source": evidence.reason}


def _evidence(record: dict[str, Any]) -> Evidence:
    if "through_mounts" in record:
        return ThroughMounts(record["through_mounts"])
    if "not_a_source" in record:
        return NotASource(record["not_a_source"])
    return Source(source=record["source"], records=record["records"])


def from_record(record: dict[str, Any]) -> ToolDeclaration:
    return ToolDeclaration(
        name=record["name"],
        nat_type=record["nat_type"],
        chat=record["chat"],
        evidence=_evidence(record["evidence"]),
        corpus=record["corpus"],
        status=record["status"],
        step=record["step"],
        writes_project_state=record["writes_project_state"],
        needs=frozenset(Needs(need) for need in record["needs"]),
        scripts=Scripts(record["scripts"]),
        restricted=Restricted(RestrictedKind(record["restricted"]["kind"]), record["restricted"]["proof"]),
        members=tuple(_member(member) for member in record["members"]),
    )


def render_index(declarations: tuple[ToolDeclaration, ...]) -> str:
    return json.dumps([to_record(declaration) for declaration in declarations], indent=2, ensure_ascii=False) + "\n"


@cache
def declared_tools() -> tuple[ToolDeclaration, ...]:
    return tuple(from_record(record) for record in json.loads(INDEX_PATH.read_text(encoding="utf-8")))


@cache
def declared(name: str) -> ToolDeclaration | None:
    return next((declaration for declaration in declared_tools() if declaration.name == name), None)


_GROUP_SEPARATORS = ("__", ".")


@cache
def declared_tool(basename: str) -> ToolDeclaration | None:
    found = declared(basename)
    return found if found is not None and not found.is_group else None


def _member_of_group(name: str, separator: str) -> str | None:
    group_name, member_name = name.rsplit(separator, 1)
    group = declared(group_name.rsplit(separator, 1)[-1])
    return member_name if group is not None and any(member.name == member_name for member in group.members) else None


RETIRED_TOOL_NAMES: dict[str, str] = {
    "canvas__room": "presence",
    "canvas__marks": "annotation_list",
    "workspace__call": "call_operation",
    "workspace__search": "search_operations",
    "web_search_tool": "web_search",
}


def model_tool_name(name: str) -> str:
    if name in RETIRED_TOOL_NAMES:
        return RETIRED_TOOL_NAMES[name]
    members = (_member_of_group(name, separator) for separator in _GROUP_SEPARATORS if separator in name)
    return next((member for member in members if member), name)


@cache
def qualified_tool_name(name: str) -> str:
    return next(
        (
            f"{declaration.name}__{name}"
            for declaration in declared_tools()
            if any(member.name == name for member in declaration.members)
        ),
        name,
    )


@cache
def declared_member(name: str) -> Member | None:
    bare = model_tool_name(name)
    return next(
        (member for declaration in declared_tools() for member in declaration.members if member.name == bare), None
    )


def chat_tool_refs() -> list[str]:
    return [declaration.name for declaration in declared_tools() if declaration.chat and declaration.built_by_nat]


def chat_tool_names() -> list[str]:
    return [
        name
        for declaration in declared_tools()
        if declaration.chat
        for name in ([member.name for member in declaration.members] or [declaration.name])
    ]


def not_script_callable() -> frozenset[str]:
    return frozenset(
        name
        for declaration in declared_tools()
        for name, scripts in (
            [(member.name, member.scripts) for member in declaration.members]
            or [(declaration.name, declaration.scripts)]
        )
        if scripts is Scripts.NOT_CALLABLE
    )


def after_the_run() -> frozenset[str]:
    return frozenset(
        declaration.name for declaration in declared_tools() if declaration.scripts is Scripts.AFTER_THE_RUN
    )
