from __future__ import annotations

import atexit
import logging
import os
import tempfile
import threading
from typing import Any

from agent.common import bff_http
from agent.common import file_service
from agent.common.bff_http import SignedEnvelope
from agent.common.files_contract import File

logger = logging.getLogger(__name__)

_RESOLVE_TIMEOUT_SECONDS = 10

_DOWNLOAD_TIMEOUT_SECONDS = 120

PARSE_FOOTPRINT_RATIO = 20

_MIN_MODEL_BYTES = 16 * 1024 * 1024
_MAX_MODEL_BYTES_CAP = 512 * 1024 * 1024


def _container_memory_bytes() -> int | None:
    for path in ("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"):
        try:
            with open(path, encoding="ascii") as handle:
                raw = handle.read().strip()
        except OSError:
            continue
        if raw == "max":
            break
        try:
            value = int(raw)
        except ValueError:
            continue
        if 0 < value < (1 << 62):
            return value
    try:
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except ValueError, OSError, AttributeError:
        return None


def _derive_max_model_bytes() -> int:
    override = os.environ.get("BIM_SPATIAL_MAX_MODEL_BYTES", "").strip()
    if override:
        try:
            chosen = int(override)
        except ValueError:
            logger.warning("BIM_SPATIAL_MAX_MODEL_BYTES is not a number: %r — ignored", override)
        else:
            if chosen > 0:
                return chosen
            logger.warning("BIM_SPATIAL_MAX_MODEL_BYTES must be positive: %r — ignored", override)

    available = _container_memory_bytes()
    if not available:
        return _MIN_MODEL_BYTES
    derived = int(available * 0.5) // PARSE_FOOTPRINT_RATIO
    return max(_MIN_MODEL_BYTES, min(_MAX_MODEL_BYTES_CAP, derived))


MAX_MODEL_BYTES = _derive_max_model_bytes()


class ModelSourceUnavailableError(bff_http.BffError): ...


class ModelSourceRejectedError(bff_http.BffError, ValueError): ...


def _issue_summary(details: Any) -> str:
    if not isinstance(details, list):
        return ""
    parts: list[str] = []
    for issue in details[:3]:
        if not isinstance(issue, dict):
            continue
        message = issue.get("message")
        if not isinstance(message, str) or not message:
            continue
        path = issue.get("path")
        where = ".".join(str(step) for step in path) if isinstance(path, list) else ""
        parts.append(f"{where}: {message}" if where else message)
    return "; ".join(parts)[:300]


def rejection_message(exc: bff_http.BffRefusedError) -> str:
    body = exc.body
    headline = body.get("error") or body.get("message")
    headline = headline if isinstance(headline, str) and 0 < len(headline) <= 300 else ""
    issues = _issue_summary(body.get("details"))

    if headline and issues:
        return f"{headline} — {issues}"
    return headline or issues or f"the query was refused ({exc.status})"


def is_correctable(exc: bff_http.BffRefusedError) -> bool:
    return 400 <= exc.status < 500 and exc.status not in (401, 403, 429)


class SpatialEngineUnavailableError(RuntimeError): ...


class ModelTooLargeError(ModelSourceUnavailableError):
    def __init__(self, model_bytes: int | None, limit_bytes: int) -> None:
        self.model_bytes = model_bytes
        self.limit_bytes = limit_bytes
        size = f"{model_bytes / (1024 * 1024):.0f} MB" if model_bytes else "the model"
        super().__init__(f"{size} exceeds the {limit_bytes // (1024 * 1024)} MB this worker can hold")


class ModelUnreadableError(ModelSourceUnavailableError): ...


class SpatialToolError(ValueError): ...


def resolve_model_source(
    *,
    organization_id: str,
    project_id: str | None,
    envelope: SignedEnvelope,
    model_name: str | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {"organizationId": organization_id}
    if project_id:
        payload["projectId"] = project_id
    if model_name:
        payload["modelName"] = model_name

    try:
        parsed = bff_http.post_json(
            "/api/internal/bim/source", payload, timeout=_RESOLVE_TIMEOUT_SECONDS, headers=envelope.headers()
        )
    except bff_http.BffNotConfiguredError as exc:
        raise ModelSourceUnavailableError(str(exc)) from exc
    except bff_http.BffRefusedError as exc:
        logger.warning("BIM source lookup refused by the frontend (status=%s)", exc.status)
        if is_correctable(exc):
            raise ModelSourceRejectedError(rejection_message(exc)) from exc
        raise ModelSourceUnavailableError(f"internal BIM source endpoint returned {exc.status}") from exc
    except bff_http.BffMalformedResponseError as exc:
        raise ModelSourceUnavailableError("internal BIM source endpoint returned a non-JSON body") from exc
    except bff_http.BffError as exc:
        logger.warning("BIM source lookup could not reach the frontend: %s", type(exc.__cause__).__name__)
        raise ModelSourceUnavailableError("internal BIM source endpoint unreachable") from exc
    if not isinstance(parsed, dict):
        raise ModelSourceUnavailableError("internal BIM source endpoint returned an unexpected body")
    return parsed


def model_file(organization_id: str, result: dict[str, Any]) -> File:
    file_id = (result.get("source") or {}).get("fileId")
    if not isinstance(file_id, str) or not file_id:
        raise ModelSourceUnavailableError("the model source named no file")
    try:
        return file_service.stored_file(organization_id, file_id, timeout=_RESOLVE_TIMEOUT_SECONDS)
    except file_service.FileServiceError as exc:
        logger.warning("the model file could not be found in the file service: %s", type(exc).__name__)
        raise ModelSourceUnavailableError("the model file could not be found") from exc


def source_identity(stored: File) -> str:
    return f"sha256:{stored.sha256}"


def _download(organization_id: str, stored: File) -> bytes:
    if stored.size > MAX_MODEL_BYTES:
        raise ModelTooLargeError(stored.size, MAX_MODEL_BYTES)
    try:
        return file_service.file_bytes(
            organization_id, stored.id, max_bytes=MAX_MODEL_BYTES, timeout=_DOWNLOAD_TIMEOUT_SECONDS
        )
    except file_service.FileTooLargeError as exc:
        raise ModelTooLargeError(exc.size, MAX_MODEL_BYTES) from exc
    except file_service.FileServiceError as exc:
        logger.warning("the model file could not be downloaded: %s", type(exc).__name__)
        raise ModelSourceUnavailableError("the model file could not be downloaded") from exc


MAX_RESIDENT_MODELS = 2

_LOCK = threading.Lock()

_OPEN_LOCK = threading.Lock()

_PATH_BY_SOURCE: dict[str, str] = {}
_HANDLE_BY_SOURCE: dict[str, str] = {}
_OPEN_HANDLES: list[str] = []
_SPILLED: list[str] = []
_CACHE: Any = None
_TOOLS: Any = None


@atexit.register
def _remove_spilled_files() -> None:
    for path in _SPILLED:
        try:
            os.unlink(path)
        except OSError:
            pass


def _engine() -> tuple[Any, Any]:
    global _CACHE, _TOOLS
    with _LOCK:
        if _TOOLS is None:
            try:
                from ifc_spatial.cache import SpatialCache
                from ifc_spatial.tools import create_tools
            except ImportError as exc:  # pragma: no cover — deployment shape
                raise SpatialEngineUnavailableError(str(exc)) from exc
            _CACHE = SpatialCache(max_entries=MAX_RESIDENT_MODELS)
            _TOOLS = create_tools(_CACHE)
        return _CACHE, _TOOLS


def _spill(identity: str, data: bytes) -> str:
    with _LOCK:
        existing = _PATH_BY_SOURCE.get(identity)
    if existing and os.path.isfile(existing):
        return existing

    handle, path = tempfile.mkstemp(prefix="ifc-", suffix=".ifc")
    with os.fdopen(handle, "wb") as file:
        file.write(data)
    with _LOCK:
        _PATH_BY_SOURCE[identity] = path
        _SPILLED.append(path)
    return path


def _open_failure(refusal: Exception) -> ModelSourceUnavailableError:
    from ifc_spatial.model import ModelTooLargeError as EngineTooLargeError
    from ifc_spatial.model import ModelUnreadableError as EngineUnreadableError

    cause = refusal.__cause__
    if isinstance(cause, EngineTooLargeError):
        return ModelTooLargeError(cause.size, cause.limit)
    if isinstance(cause, EngineUnreadableError):
        return ModelUnreadableError(cause.reason)
    return ModelSourceUnavailableError(str(refusal))


def open_model(organization_id: str, result: dict[str, Any]) -> str:
    global _TOOLS

    cache, _ = _engine()
    stored = model_file(organization_id, result)
    identity = source_identity(stored)

    with _LOCK:
        known = _HANDLE_BY_SOURCE.get(identity)
        if known and known in _OPEN_HANDLES:
            return known
        path = _PATH_BY_SOURCE.get(identity)

    if not path or not os.path.isfile(path):
        path = _spill(identity, _download(organization_id, stored))

    from ifc_spatial.tools import ToolError
    from ifc_spatial.tools import call
    from ifc_spatial.tools import create_tools

    with _OPEN_LOCK:
        with _LOCK:
            known = _HANDLE_BY_SOURCE.get(identity)
            if known and known in _OPEN_HANDLES:
                return known
            if len(_OPEN_HANDLES) >= MAX_RESIDENT_MODELS:
                _TOOLS = create_tools(cache)
                _OPEN_HANDLES.clear()
            tools = _TOOLS

        try:
            opened = call(tools, "open_model", {"path": path})
        except ToolError as exc:
            raise _open_failure(exc) from None

        handle = str(opened.get("contentHash") or "")
        with _LOCK:
            _HANDLE_BY_SOURCE[identity] = handle
            if handle not in _OPEN_HANDLES:
                _OPEN_HANDLES.append(handle)
        return handle


def call_spatial_tool(handle: str, name: str, args: dict[str, Any]) -> Any:
    _engine()
    with _LOCK:
        tools = _TOOLS

    from ifc_spatial.tools import ToolError
    from ifc_spatial.tools import call

    try:
        return call(tools, name, {**args, "model": handle})
    except ToolError as exc:
        raise SpatialToolError(str(exc)) from None


def reset_cache_for_tests() -> None:
    global _CACHE, _TOOLS
    with _LOCK:
        if _CACHE is not None:
            _CACHE.clear()
        _PATH_BY_SOURCE.clear()
        _HANDLE_BY_SOURCE.clear()
        _OPEN_HANDLES.clear()
        _CACHE = None
        _TOOLS = None


__all__ = [
    "MAX_MODEL_BYTES",
    "MAX_RESIDENT_MODELS",
    "ModelTooLargeError",
    "ModelUnreadableError",
    "PARSE_FOOTPRINT_RATIO",
    "SpatialEngineUnavailableError",
    "SpatialToolError",
    "call_spatial_tool",
    "model_file",
    "open_model",
    "reset_cache_for_tests",
    "resolve_model_source",
    "source_identity",
]
