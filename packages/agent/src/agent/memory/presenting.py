from __future__ import annotations

import asyncio
import logging
from typing import Any
from typing import NoReturn

from pydantic import ValidationError

from agent import project_context
from agent.cards.models import answer_card_adapter
from agent.cards.registry import get_card_registry
from agent.knowledge import project_memory as memory_log
from agent.knowledge import scoping
from agent.knowledge.restricted_collections import restricted_collections_in
from agent.knowledge.restricted_use import drew_on_other_projects
from agent.memory.notes import CROSS_PROJECT_MEMORY
from agent.memory.notes import MAX_CONTENT_CHARS
from agent.memory.notes import MEMORY_NOTE
from agent.memory.notes import ORG_MEMORY_DISABLED
from agent.memory.notes import TEMPORARY_CONVERSATION
from agent.memory.notes import NoteRefused
from agent.memory.notes import forget_of
from agent.memory.notes import personal_write_of
from agent.memory.notes import refusal_of
from agent.memory.restriction import RestrictionDecision
from agent.memory.restriction import RestrictionEvidence
from agent.memory.restriction import restricted_digest_notes
from agent.memory.restriction import restriction_decisions
from agent.memory.restriction import restriction_evidence
from agent.memory.shown_notes import turn_shown_notes
from agent.tools.proposals_client import add_card
from agent.tools.workspace.client import ToolResult

logger = logging.getLogger(__name__)

MAX_SUPERSEDES_CHARS = 500

CARD_SHOWN_RESULT = (
    "A confirmation was shown to the user asking whether to remember this org-wide or save it to "
    "this project. It has NOT been saved yet — do not claim it was saved; the user decides."
)
ORG_DISABLED_RESULT = (
    "Error: organization-wide memory is disabled by the administrator in this "
    "deployment; the finding was NOT saved. Tell the user that firm-wide rules "
    "currently have to be added by hand in the organization memory panel. Do not retry."
)
CROSS_PROJECT_RESULT = (
    "Not saved: This conversation draws on other projects, so nothing from it is saved "
    "to project or office memory. Tell the user so in one sentence if they asked you "
    "to remember something. Do not retry."
)
UNAVAILABLE_RESULT = (
    "Error: the finding was NOT saved — long-term memory is unavailable. Do not tell "
    "the user it has been noted; if they asked you to remember this, tell them it could "
    "not be stored. Continue the main task."
)
NO_PROJECT_RESULT = (
    "Error: no project in scope for this conversation — memory can only be "
    "recorded in project-scoped chats. Do not retry."
)
OTHER_PROJECT_RESULT = (
    "Error: nothing was saved. Project memory is kept in this conversation's project only. Do not retry."
)
TEMPORARY_RESULT = "Not saved: this conversation is temporary, nothing from it is kept. Do not retry."
SECRET_RESULT = (
    "Not saved: the finding looks like a secret (a password, a key, an account or identity number), "
    "and no memory keeps one. Do not retry."
)
PERSONAL_DATA_RESULT = (
    "Not saved: the finding looks like personal data or a secret (an email address, a phone number, "
    "an account or identity number, a password), and {scope} memory is read by other people. If it is "
    "about the person asking, record it with scope personal, which only they read; a secret is never recorded."
)
EMPTY_RESULT = "Error: nothing was saved; the content must not be empty."
TOO_LONG_RESULT = (
    f"Error: nothing was changed; the content is longer than {MAX_CONTENT_CHARS} characters. "
    "Say it shorter and call again."
)
UNKNOWN_PROJECT_RESULT = "Error: unknown project — nothing recorded."
FORBIDDEN_RESULT = (
    "Not saved: the person you act for may not write this memory, and you write it only as them. "
    "Tell them so; do not retry."
)
PERSONAL_REMOVED_RESULT = "Removed the earlier personal note. Tell the person it is gone."
PERSONAL_NOT_FOUND_RESULT = (
    "Error: nothing was changed. No personal note says what '{field}' quotes. Quote the note "
    "VERBATIM from PERSONAL_MEMORY, without its [kind] tag and quotes, and call again. Do not record "
    "a contradicting note instead."
)
PERSONAL_CURATED_RESULT = (
    "Not changed: the person wrote or pinned that note themselves, so only they remove or edit it, in "
    "their personal memory settings. Tell them so; do not record a contradicting note."
)
RESTRICTED_NO_PROJECT_RESULT = (
    "Error: the finding was NOT saved. It draws on a restricted folder, and restricted memory "
    "can only be kept in a project, but no project is in scope. Do not retry."
)
READERS = {
    "personal": "only this person can read it",
    "project": "the project's members can read it",
    "organization": "everyone in the organization can read it",
}

_judge: dict[str, Any] = {}


def bind_memory_judge(base: Any) -> None:
    _judge["base"] = base


async def build_memory_judge(builder: Any, ref: Any) -> Any:
    if ref is None:
        return None
    try:
        from agent.common import get_langchain_llm

        return await get_langchain_llm(builder, ref)
    except Exception:  # noqa: BLE001 - the judge is optional; without it restricted findings fail closed
        logger.warning("Could not build the memory restriction judge; restricted findings fail closed", exc_info=True)
        return None


def _turn_judge_llm() -> Any:
    base = _judge.get("base")
    if base is None:
        return None
    from agent.common.model_overrides import AgentGroup
    from agent.stages.runner import resolve_group_llm

    return resolve_group_llm(base, AgentGroup.SMALL, label="memory judge")


def _refuse(text: str) -> NoReturn:
    from agent.tools.workspace.presenters import PresenterRefusal

    raise PresenterRefusal(text)


def _input(arguments: dict[str, Any]) -> dict[str, Any]:
    given = arguments.get("input")
    return given if isinstance(given, dict) else {}


def _body(arguments: dict[str, Any]) -> dict[str, Any]:
    body = _input(arguments).get("body")
    return body if isinstance(body, dict) else {}


def _content(body: dict[str, Any]) -> str:
    content = str(body.get("content") or "").strip()
    if not content:
        _refuse(EMPTY_RESULT)
    if len(content) > MAX_CONTENT_CHARS:
        _refuse(TOO_LONG_RESULT)
    return content


def _with(
    arguments: dict[str, Any], name: str, body: dict[str, Any], params: dict[str, str] | None = None
) -> dict[str, Any]:
    given = {key: value for key, value in _input(arguments).items() if key not in ("params", "body")}
    return {**arguments, "name": name, "input": {**given, **({"params": params} if params else {}), "body": body}}


def _note(arguments: dict[str, Any], scope: str, body: dict[str, Any], project_id: str | None = None) -> dict[str, Any]:
    given = {key: value for key, value in _input(arguments).items() if key not in ("params", "body")}
    kept = {"scope": scope, **({"projectId": project_id} if project_id else {}), **body}
    return {**arguments, "name": MEMORY_NOTE, "input": {**given, "body": kept}}


def _shared_body(arguments: dict[str, Any], scope: str) -> dict[str, Any]:
    if memory_log.turn_is_temporary():
        _refuse(TEMPORARY_RESULT)
    if drew_on_other_projects():
        _refuse(CROSS_PROJECT_RESULT)
    body = _body(arguments)
    content = _content(body)
    if memory_log.looks_like_personal_data(content):
        logger.info("memory: a %s finding matching a personal-data shape was not recorded", scope)
        _refuse(PERSONAL_DATA_RESULT.format(scope=scope))
    kept = {key: body[key] for key in ("kind", "confidence", "supersedesContent") if body.get(key)}
    if topic := memory_log.memory_topic(body.get("topic")):
        kept["topic"] = topic
    return {**kept, "content": content}


def _turn_restriction_evidence() -> RestrictionEvidence:
    scope = scoping.get_collection_scope_from_context()
    earlier = turn_shown_notes()
    if not restricted_collections_in(scope) and earlier.empty:
        return RestrictionEvidence()
    from agent.citations.session import get_session_registry
    from agent.citations.session import get_turn_captures
    from agent.knowledge.turn_inventory import get_turn_documents

    sources = list(get_turn_captures())
    registry = get_session_registry()
    if registry is not None:
        sources.extend(registry.all_sources())
    return restriction_evidence(
        scope,
        source_collections=(source.collection for source in sources),
        listed_documents=get_turn_documents(),
        restricted_notes=(
            *restricted_digest_notes(memory_log.turn_memory_digest()),
            *memory_log.turn_restricted_memory_writes(),
        ),
        earlier_notes=earlier.notes,
        always=earlier.overflowed,
    )


async def _restriction_of(content: str) -> RestrictionDecision:
    evidence = _turn_restriction_evidence()
    if not evidence.restricted:
        return RestrictionDecision(None)
    [decision] = await restriction_decisions([content], evidence, llm=await asyncio.to_thread(_turn_judge_llm))
    return decision


def _restricted(body: dict[str, Any], decision: RestrictionDecision) -> dict[str, Any]:
    restricted = {**body}
    if decision.restriction:
        restricted["restrictedCollections"] = sorted(set(decision.restriction))
    if decision.judge is not None:
        restricted["restrictionJudge"] = decision.judge.as_payload()
    return restricted


def _turn_project(arguments: dict[str, Any]) -> str:
    project_id = project_context.get_project_id_from_context()
    if not project_id:
        _refuse(NO_PROJECT_RESULT)
    named = str(_body(arguments).get("projectId") or "").strip()
    if named and named != project_id:
        _refuse(OTHER_PROJECT_RESULT)
    return project_id


async def prepare_project_note(arguments: dict[str, Any]) -> dict[str, Any]:
    body = _shared_body(arguments, "project")
    project_id = _turn_project(arguments)
    decision = await _restriction_of(body["content"])
    return _note(arguments, "project", _restricted(body, decision), project_id)


async def prepare_office_note(arguments: dict[str, Any]) -> dict[str, Any]:
    body = _shared_body(arguments, "organization")
    decision = await _restriction_of(body["content"])
    if decision.restriction is None:
        return _note(arguments, "organization", _restricted(body, decision))
    project_id = project_context.get_project_id_from_context()
    if not project_id:
        _refuse(RESTRICTED_NO_PROJECT_RESULT)
    logger.info("memory: a restricted organization-scoped finding is filed as restricted project memory")
    return _note(arguments, "project", _restricted(body, decision), project_id)


async def _emit_memory_proposal_card(body: dict[str, Any]) -> bool:
    registry = get_card_registry()
    if registry is None:
        return False
    supersedes = str(body.get("supersedesContent") or "")
    if len(supersedes) > MAX_SUPERSEDES_CHARS:
        logger.warning("memory: the superseded note is too long for a proposal; proposing the note alone")
        supersedes = ""
    note = {"kind": body.get("kind"), "content": body.get("content"), "confidence": body.get("confidence") or "medium"}
    topic = body.get("topic") or None
    card = {
        "type": "memory_proposal",
        "title": "Neue Erkenntnis merken",
        **note,
        "supersedes": supersedes or None,
        "topic": topic,
    }
    try:
        validated = answer_card_adapter.validate_python(card).model_dump(exclude_none=True)
    except ValidationError:
        logger.exception("Failed to build memory_proposal card")
        return False
    payload = {"scope": "organization", **note, **({"supersedes": supersedes} if supersedes else {})}
    if topic:
        payload["topic"] = topic
    proposal_id = await add_card(registry, validated, kind="memory", payload=payload)
    logger.info("Emitted memory_proposal card (proposal=%s) for an organization note held from the agent", proposal_id)
    return True


async def _shared_refusal(refused: NoteRefused, arguments: dict[str, Any]) -> str:
    if refused.code == TEMPORARY_CONVERSATION:
        return TEMPORARY_RESULT
    if refused.code == CROSS_PROJECT_MEMORY:
        return CROSS_PROJECT_RESULT
    if refused.code == ORG_MEMORY_DISABLED:
        logger.warning("memory: an organization-scoped note was refused by the deployment (org memory disabled)")
        shown = _body(arguments).get("scope") == "organization" and await _emit_memory_proposal_card(_body(arguments))
        return CARD_SHOWN_RESULT if shown else ORG_DISABLED_RESULT
    if refused.status == 404:
        return UNKNOWN_PROJECT_RESULT
    if refused.status == 403:
        return FORBIDDEN_RESULT
    logger.error("Failed to record a memory note (status=%s, code=%s)", refused.status, refused.code)
    return UNAVAILABLE_RESULT


def success_result(kind: str, scope: str, *, supersedes: bool, restricted: bool = False, demoted: bool = False) -> str:
    result = f"Recorded {kind} in {scope} memory"
    if supersedes:
        result += ", replacing the earlier note where it still matched"
    if not restricted:
        return f"{result}; {READERS[scope]}."
    result += (
        ". It draws on a restricted folder, so it is kept as restricted memory: only people cleared "
        "for that folder are shown it or given it in their chats."
    )
    if demoted:
        result += " It was kept in this project, not organization-wide, because it draws on a restricted folder."
    return result


def _presenting_shared(asked: str):
    async def present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
        refused = refusal_of(result)
        if refused is not None:
            outcome.update({"refused": refused.code or refused.status})
            return await _shared_refusal(refused, arguments)
        body = _body(arguments)
        scope = str(body["scope"])
        item_id = memory_log.record_note_write(result.structured or {}, body, scope=scope)
        if item_id is None:
            return UNAVAILABLE_RESULT
        restricted = bool(body.get("restrictedCollections"))
        outcome.update({"scope": scope, "restricted": restricted})
        return success_result(
            str(body.get("kind")),
            scope,
            supersedes=bool(body.get("supersedesContent")),
            restricted=restricted,
            demoted=scope != asked,
        )

    return present


present_project_note = _presenting_shared("project")
present_office_note = _presenting_shared("organization")


async def prepare_personal_note(arguments: dict[str, Any]) -> dict[str, Any]:
    if memory_log.turn_is_temporary():
        _refuse(TEMPORARY_RESULT)
    body = _body(arguments)
    content = _content(body)
    if memory_log.looks_like_secret(content):
        _refuse(SECRET_RESULT)
    kept = {"kind": body.get("kind"), "content": content}
    if quoted := body.get("supersedesContent"):
        kept["supersedesContent"] = quoted
    if topic := memory_log.memory_topic(body.get("topic")):
        kept["topic"] = topic
    return _note(arguments, "personal", kept)


async def present_personal_note(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    refused = refusal_of(result)
    if refused is not None:
        outcome.update({"refused": refused.code or refused.status})
        if refused.code == TEMPORARY_CONVERSATION:
            return TEMPORARY_RESULT
        if refused.status == 404:
            return PERSONAL_NOT_FOUND_RESULT.format(field="supersedesContent")
        if refused.status == 409:
            return PERSONAL_CURATED_RESULT
        logger.error("Failed to record a personal note (status=%s, code=%s)", refused.status, refused.code)
        return UNAVAILABLE_RESULT
    body = _body(arguments)
    written = personal_write_of(result.structured or {})
    if written is None:
        return UNAVAILABLE_RESULT
    memory_log.record_turn_memory_write(str(body.get("content") or ""))
    kind = str(body.get("kind"))
    corrects = bool(body.get("supersedesContent"))
    if not written.created:
        became = "the note it corrects was removed" if corrects else "it was refreshed"
        return f"Personal memory already held this {kind}; {became}. {READERS['personal'].capitalize()}."
    replacing = ", replacing the earlier note" if corrects else ""
    return f"Recorded {kind} in personal memory{replacing}; {READERS['personal']}."


async def prepare_forget(arguments: dict[str, Any]) -> dict[str, Any]:
    return _with(arguments, str(arguments.get("name")), {"content": _content(_body(arguments))})


async def present_forget(result: ToolResult, _arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    refused = refusal_of(result)
    forgot = forget_of(result.structured or {}) if refused is None else None
    if forgot is None:
        logger.error("Failed to remove a personal note (%s)", result.text)
        return UNAVAILABLE_RESULT
    outcome.update({"forgot": forgot.refused or "removed"})
    if forgot.refused == "curated":
        return PERSONAL_CURATED_RESULT
    if forgot.refused == "not_found":
        return PERSONAL_NOT_FOUND_RESULT.format(field="content")
    logger.info("Removed personal memory item %s on the agent's correction", forgot.removed_id)
    return PERSONAL_REMOVED_RESULT
