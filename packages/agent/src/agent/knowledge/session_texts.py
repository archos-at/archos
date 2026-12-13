from __future__ import annotations

import hashlib
import logging
import re
import uuid

from agent.common import file_service
from agent.common import files_contract

logger = logging.getLogger(__name__)

MEDIA = "text/plain"
_IDS = uuid.UUID("0b0d6f5e-7a53-4a37-8c0e-5d0d7f2f9c44")
_UNFIT_IN_A_HOME = re.compile(r"[^A-Za-z0-9_.:-]")
_HOME_CHARS = 200


def session_scope() -> str | None:
    from agent.knowledge.base import SESSION_COLLECTION_PREFIX
    from nat.plugin_api import Context

    try:
        context = Context.get()
        session_id = context.conversation_id if context else None
    except Exception:  # noqa: BLE001 - no turn is no session
        return None
    if not session_id:
        return None
    if session_id.startswith(SESSION_COLLECTION_PREFIX):
        return session_id
    return f"{SESSION_COLLECTION_PREFIX}{session_id}"


def chat_home(scope: str) -> str:
    from agent.knowledge.base import SESSION_COLLECTION_PREFIX

    conversation = _UNFIT_IN_A_HOME.sub("_", scope.removeprefix(SESSION_COLLECTION_PREFIX))
    return f"chat.{conversation}"[:_HOME_CHARS]


def document_id(scope: str, file_name: str) -> str:
    return str(uuid.uuid5(_IDS, f"document\0{scope}\0{file_name}"))


def keep(text: str, file_name: str, source_url: str) -> str | None:
    from agent.project_context import get_organization_id_from_context

    scope, organization_id = session_scope(), get_organization_id_from_context()
    if not scope or not organization_id:
        logger.debug("A fetched text is not kept: the turn names no chat or no organisation")
        return None
    content = f"Source: {source_url}\n\n{text}".encode()
    file_id = str(uuid.uuid5(_IDS, f"file\0{scope}\0{file_name}\0{hashlib.sha256(content).hexdigest()}"))
    file_service.store_file(organization_id, file_id, chat_home(scope), content, media=MEDIA)
    declared = files_contract.Declared(
        file=file_id,
        scope=scope,
        name=file_name,
        wanted="searchable",
        reading=files_contract.Reading(
            priority="normal", facts=files_contract.Facts(), screening=files_contract.ScreeningOff(check="off")
        ),
    )
    file_service.declare(organization_id, document_id(scope, file_name), declared)
    logger.info("Declared the fetched text '%s' to the file service in '%s'", file_name, scope)
    return file_name
