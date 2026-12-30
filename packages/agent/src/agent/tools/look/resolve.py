from __future__ import annotations

import asyncio
import unicodedata
from dataclasses import dataclass
from dataclasses import replace
from uuid import UUID

from agent import project_context
from agent.common.bff_http import SignedEnvelope
from agent.common.file_access import note_unopened
from agent.common.focus_file import get_focused_document_id
from agent.common.focus_file import get_focused_file_name
from agent.common.stored_file import UNCHECKED_REASONS
from agent.common.stored_file import AmbiguousDocumentName
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import ambiguous_name_message
from agent.common.stored_file import unchecked_message
from agent.common.version_ref import VersionSelector
from agent.common.version_ref import split_version

from ..canvas import target as canvas_target
from ..canvas.calls import Refused
from ..canvas.calls import envelope
from ..canvas.calls import list_marks
from ..canvas.target import Target
from ..canvas.target import Unresolved
from ..canvas.target import collection_of
from ..canvas.target import is_uuid
from ..canvas.target import match_document
from ..canvas.target import probe_collections
from ..canvas.target import resolve_target

NO_FILE = "I do not know which file this document is. Name it in `document` (the file name from the inventory)."
NOT_FOUND = (
    "Not found: '{name}' is neither a base-corpus document nor a file of this conversation. Name it exactly as the "
    "inventory or a hit's citation lists it, or ask which document is meant; do not guess. A project's file is "
    "found only with that project: in its own conversation, or with its `projectId` from outside one. A file of the "
    "person's own shelf is found only where no project is named."
)


@dataclass(frozen=True)
class Resolved:
    file_name: str
    collection: str = ""
    target: Target | None = None
    signed: SignedEnvelope | None = None
    read_by_bff: bool = False
    version: VersionSelector | None = None
    base_corpus: bool = False

    @property
    def document_id(self) -> str | None:
        return self.target.document_id if self.target is not None else None


def stated_document(file_name: str, collection: str, document_id: UUID | None) -> Resolved:
    target = Target(str(document_id), file_name, collection) if document_id else None
    return Resolved(file_name, collection, target)


def _key(value: str | None) -> str:
    return unicodedata.normalize("NFC", value or "").strip().casefold()


async def _is_base_corpus(name: str) -> bool:
    from knowledge_layer.view_image import _corpus_file

    return await asyncio.to_thread(_corpus_file, name) is not None


class _Unchecked(Exception):
    def __init__(self, file_name: str, reason: str) -> None:
        super().__init__(reason)
        self.file_name = file_name
        self.reason = reason


async def _holds(collection: str, file_name: str, document_id: str | None) -> bool | _Unchecked:
    from knowledge_layer.view_image import locate

    try:
        return await locate(collection, file_name, document_id=document_id) is not None
    except StoredFileUnavailable as unavailable:
        if unavailable.reason not in UNCHECKED_REASONS:
            raise
        return _Unchecked(file_name, unavailable.reason)


async def _probe(file_name: str, document_id: str | None = None) -> str:
    unchecked: _Unchecked | None = None
    for collection in probe_collections():
        held = await _holds(collection, file_name, document_id)
        if held is True:
            return collection
        if isinstance(held, _Unchecked):
            unchecked = unchecked or held
    if unchecked is not None:
        raise unchecked
    return ""


async def _collection(file_name: str, known: str | None, document_id: str | None) -> str:
    if known:
        return known
    if (listed := collection_of(file_name, document_id)) is not None:
        return listed
    return await _probe(file_name, document_id)


async def _file_name(target: Target) -> str | None:
    if target.file_name:
        return target.file_name
    body = await list_marks(target)
    name = body.get("documentName")
    return name if isinstance(name, str) and name else None


async def _named(name: str, signed: SignedEnvelope | None) -> Resolved | str:
    row = match_document(name)
    if isinstance(row, Unresolved):
        if row.ambiguous:
            return row.message
        file_name, collection, document_id = name, await _probe(name), None
        if not collection:
            return NOT_FOUND.format(name=name)
    else:
        file_name, collection, document_id = row.file_name, row.collection, row.document_id
    if document_id is None and signed is not None:
        document_id = await asyncio.to_thread(canvas_target.lookup_document_id, collection, file_name, signed)
    target = Target(document_id, file_name, collection) if document_id else None
    return Resolved(file_name, collection, target, signed if target else None)


async def _open(document: str) -> Resolved | str:
    signed = envelope()
    target = await resolve_target(document, signed)
    if isinstance(target, Unresolved):
        return target.message
    read_by_bff = not target.file_name
    try:
        file_name = await _file_name(target)
    except Refused as refused:
        if refused.code == "not_found":
            await _probe(document, target.document_id)
        if refused.code != "forbidden":
            raise
        return NOT_FOUND.format(name=document)
    if not file_name:
        return NO_FILE
    collection = await _collection(file_name, target.collection, target.document_id)
    base_corpus = not collection and await _is_base_corpus(file_name)
    return Resolved(file_name, collection, target, signed, read_by_bff, base_corpus=base_corpus)


def _lists_file(name: str) -> bool:
    match = match_document(name)
    return not isinstance(match, Unresolved) or match.ambiguous


async def resolve_document(document: str) -> Resolved | str:
    """`Plan.pdf@v3` resolves Plan.pdf and carries v3; a file literally called `Plan.pdf@v3` stays itself."""
    named, version = split_version(document or "", names_a_file=_lists_file)
    try:
        resolved = await _resolved(named)
    except AmbiguousDocumentName as ambiguous:
        return ambiguous_name_message(ambiguous.file_name)
    except _Unchecked as unchecked:
        note_unopened(unchecked.file_name, unchecked.reason)
        return unchecked_message(unchecked.file_name, unchecked.reason)
    return replace(resolved, version=version) if version is not None and isinstance(resolved, Resolved) else resolved


async def _resolved(document: str) -> Resolved | str:
    named = (document or "").strip()
    focus_id = get_focused_document_id()
    if named and focus_id and _key(named) == _key(get_focused_file_name()):
        return await _open(focus_id)
    if not named or is_uuid(named):
        return await _open(named)
    if await _is_base_corpus(named):
        return Resolved(named, base_corpus=True)
    return await _named(named, project_context.get_signed_envelope_from_context())
