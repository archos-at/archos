from __future__ import annotations

import asyncio
import threading
from collections import OrderedDict
from dataclasses import dataclass

from agent import project_context
from agent.common.file_access import note_opened
from agent.common.file_access import note_unopened
from agent.common.file_access import noting_unopened
from agent.common.stored_file import MISSING_FILE_MESSAGE
from agent.common.stored_file import UNCHECKED_REASONS
from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable
from agent.common.stored_file import ambiguous_name_message
from agent.common.stored_file import locate_stored_file
from agent.common.stored_file import read_stored_file
from agent.common.stored_file import unchecked_message
from agent.common.version_ref import VersionSelector
from agent.drawings.dxf_source import UnreadableDrawingError
from agent.drawings.dxf_source import read_dxf
from agent.drawings.site import Site
from agent.drawings.site import build_site
from agent.knowledge.restricted_use import note_collections_read

from ..canvas.calls import Refused
from ..look.resolve import NOT_FOUND
from ..look.resolve import resolve_document

MAX_DXF_BYTES = 150 * 1024 * 1024

CACHE_SIZE = 4
CACHE_BYTES = 300 * 1024 * 1024

PARSE_TIMEOUT_S = 90

_CacheKey = tuple[str, str, tuple[str, ...]]
_CACHE: OrderedDict[_CacheKey, tuple[Site, int]] = OrderedDict()
_CACHE_LOCK = threading.Lock()
_PARSING: dict[_CacheKey, threading.Lock] = {}

NO_ENVELOPE = (
    "dxf_measure acts for the person in this conversation, and this run carries no signed request "
    "context to act with, so no project file can be read."
)


@dataclass(frozen=True)
class LoadedSite:
    file_name: str
    site: Site


class SiteUnavailableError(Exception): ...


async def load_site(document: str, building_layers: tuple[str, ...] = ()) -> LoadedSite | str:
    try:
        resolved = await resolve_document(document)
    except Refused as refused:
        return str(refused)
    if isinstance(resolved, str):
        return resolved
    if resolved.base_corpus:
        return f"'{resolved.file_name}' is a base-corpus document, not a drawing the office has filed."
    if not resolved.collection:
        return NOT_FOUND.format(name=resolved.file_name)
    if not resolved.file_name.lower().endswith(".dxf"):
        return (
            f"'{resolved.file_name}' is no DXF. dxf_measure reads .dxf files; for an IFC model use ifc_measure, "
            "for a PDF or an image use look."
        )
    signed = project_context.get_signed_envelope_from_context()
    if signed is None:
        return NO_ENVELOPE
    headers = signed.headers()
    try:
        site = await asyncio.wait_for(
            asyncio.to_thread(
                _site,
                resolved.collection,
                resolved.file_name,
                headers,
                building_layers,
                resolved.document_id,
                resolved.version,
            ),
            PARSE_TIMEOUT_S,
        )
    except SiteUnavailableError as exc:
        return str(exc)
    except TimeoutError:
        note_unopened(resolved.file_name, "read_failed")
        return f"'{resolved.file_name}' takes too long to read; ask for an extract of the area in question."
    note_collections_read([resolved.collection])
    note_opened(resolved.file_name)
    return LoadedSite(resolved.file_name, site)


def _site(
    collection: str,
    file_name: str,
    headers: dict[str, str],
    building_layers: tuple[str, ...],
    document_id: str | None = None,
    version: VersionSelector | None = None,
) -> Site:
    stored = _locate(collection, file_name, headers, document_id, version)
    cache_key = (stored.organization_id, stored.file_id, tuple(layer.upper() for layer in building_layers))
    with _CACHE_LOCK:
        parsing = _PARSING.setdefault(cache_key, threading.Lock())
    try:
        with parsing:
            return _cached(cache_key) or _parse(stored, cache_key, file_name, building_layers)
    finally:
        with _CACHE_LOCK:
            _PARSING.pop(cache_key, None)


def _parse(stored: StoredFile, cache_key: _CacheKey, file_name: str, building_layers: tuple[str, ...]) -> Site:
    data = _read(stored, file_name)
    try:
        site = build_site(read_dxf(data), building_layers)
    except UnreadableDrawingError as exc:
        note_unopened(file_name, "unread")
        raise SiteUnavailableError(f"'{file_name}' could not be read as DXF. Ask for it to be exported again.") from exc
    _remember(cache_key, site, len(data))
    return site


def _cached(cache_key: _CacheKey) -> Site | None:
    with _CACHE_LOCK:
        if cache_key not in _CACHE:
            return None
        _CACHE.move_to_end(cache_key)
        return _CACHE[cache_key][0]


def _remember(cache_key: _CacheKey, site: Site, size: int) -> None:
    with _CACHE_LOCK:
        _CACHE[cache_key] = (site, size)
        while len(_CACHE) > CACHE_SIZE or (len(_CACHE) > 1 and sum(n for _s, n in _CACHE.values()) > CACHE_BYTES):
            _CACHE.popitem(last=False)


_REASONS = {
    "refused": "'{name}' is not a file this conversation may read.",
    "unreachable": "The document service could not be reached; try again shortly.",
    "missing": MISSING_FILE_MESSAGE,
    "no_store": "This deployment cannot read stored files (the file service is not configured).",
    "no_organization": "This run names no office, so no stored file can be read.",
    "too_large": "The DXF is larger than 150 MB; ask for an extract of the area in question.",
    "read_failed": "The stored DXF could not be read; try again shortly.",
    "ambiguous": ambiguous_name_message("{name}"),
    "no_such_version": "That version of '{name}' does not exist. `document-version-get` with `view: list` lists them.",
    "version_held": "That version of '{name}' has not passed screening, so no model may read it; tell the person.",
    **{reason: unchecked_message("{name}", reason) for reason in UNCHECKED_REASONS},
}


def _locate(
    collection: str,
    file_name: str,
    headers: dict[str, str],
    document_id: str | None,
    version: VersionSelector | None = None,
) -> StoredFile:
    try:
        with noting_unopened(file_name):
            return locate_stored_file(collection, file_name, headers, document_id=document_id, version=version)
    except StoredFileUnavailable as exc:
        raise SiteUnavailableError(_REASONS[exc.reason].format(name=file_name)) from exc


def _read(stored: StoredFile, file_name: str) -> bytes:
    try:
        with noting_unopened(file_name):
            return read_stored_file(stored, MAX_DXF_BYTES)
    except StoredFileUnavailable as exc:
        raise SiteUnavailableError(_REASONS[exc.reason]) from exc


def clear_cache() -> None:
    with _CACHE_LOCK:
        _CACHE.clear()
        _PARSING.clear()
