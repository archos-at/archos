from __future__ import annotations

import logging
from functools import cache

from agent.common.tool_declaration import declared_tools

logger = logging.getLogger(__name__)


KEY_DOCUMENTS_PREFIX = "status.documents."


KEY_DOCUMENTS_WAITING = "status.documents.waiting"


KEY_RETRIEVAL_WITH_QUERY = "status.retrieval.withQuery"


KEY_RETRIEVAL_PLAIN = "status.retrieval.plain"


KEY_RETRIEVAL_CLAUSE = "status.retrieval.clause"


KEY_RETRIEVAL_PAGE = "status.retrieval.page"


KEY_RETRIEVAL_READ = "status.retrieval.read"


KEY_RETRIEVAL_REQUERY = "status.retrieval.requery"


KEY_ACTION_CARD = "status.action.card"


KEY_ACTION_FILE_MAKE = "status.action.fileMake"


KEY_ACTION_FILES_MAKE = "status.action.filesMake"


KEY_ACTION_FILE_EDIT = "status.action.fileEdit"


KEY_ACTION_FILE_CHECK = "status.action.fileCheck"


KEY_ACTION_FILE_RETRY = "status.action.fileRetry"


KEY_ACTION_CALCULATION = "status.action.calculation"


KEY_ACTION_RESULTS_READ = "status.action.resultsRead"


KEY_ACTION_HISTORY_READ = "status.action.historyRead"


KEY_CITATIONS = "status.citations"


KEY_REPAIR = "status.repair"


KEY_ESCALATION = "status.escalation"


KEY_SYNTHESIS = "status.synthesis"


_TURN_STATUS_KEYS: tuple[str, ...] = (
    "status.documents.officeShelf",
    "status.documents.project",
    "status.documents.session",
    "status.documents.several",
    "status.documents.waiting",
    "status.retrieval.withQuery",
    "status.retrieval.plain",
    "status.retrieval.clause",
    "status.retrieval.page",
    "status.retrieval.read",
    "status.retrieval.requery",
    "status.action.card",
    "status.action.fileMake",
    "status.action.filesMake",
    "status.action.fileEdit",
    "status.action.fileCheck",
    "status.action.fileRetry",
    "status.action.calculation",
    "status.action.resultsRead",
    "status.action.historyRead",
    "status.citations",
    "status.repair",
    "status.escalation",
    "status.synthesis",
)


_NOTE_SAVED = "status.action.remember"
_TASK_CREATED = "status.action.taskCreated"
_ANNOTATIONS_READ = "status.action.annotationsRead"
_ANNOTATIONS_SET = "status.action.annotationsSet"
_OTHER_PROJECTS = "status.action.otherProjects"

OPERATION_STATUS_KEYS: dict[str, str] = {
    "memory-note-create": _NOTE_SAVED,
    "personal-memory-create": _NOTE_SAVED,
    "project-memory-create": _NOTE_SAVED,
    "task-create": _TASK_CREATED,
    "task-delegate": _TASK_CREATED,
    "annotation-list": _ANNOTATIONS_READ,
    "annotation-get": _ANNOTATIONS_READ,
    "annotation-create": _ANNOTATIONS_SET,
    "annotation-batch-create": _ANNOTATIONS_SET,
    "annotation-update": "status.action.annotationsUpdate",
    "annotation-delete": "status.action.annotationsDelete",
    "annotation-reply-create": "status.action.annotationsReply",
    "bim-model-query": "status.action.modelQuery",
    "conversation-draft-file": "status.action.draftFiled",
    "cross-project-search": _OTHER_PROJECTS,
    "cross-project-brief": _OTHER_PROJECTS,
    "cross-project-projects": _OTHER_PROJECTS,
}


@cache
def all_status_keys() -> tuple[str, ...]:
    declared = {
        tool.status
        for declaration in declared_tools()
        for tool in (declaration, *declaration.members)
        if tool.status is not None
    }
    return (*_TURN_STATUS_KEYS, *sorted(declared | set(OPERATION_STATUS_KEYS.values())))
