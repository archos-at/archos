import asyncio
import logging
import os
import threading
import time
from dataclasses import dataclass
from dataclasses import field

from agent.common import bff_http

logger = logging.getLogger(__name__)

FRESH_SECONDS = 60.0
FAILURE_MEMORY_SECONDS = 5.0
STALE_LIMIT_SECONDS = 900.0
_REQUEST_TIMEOUT_SECONDS = 3.0

_API_KEY_FIELDS = ("openai_api_key", "api_key")
_BASE_URL_FIELDS = ("openai_api_base", "base_url")

_CLIENT_FIELDS = {"client", "root_client", "async_client", "root_async_client", "http_client", "http_async_client"}


class OrgCredentialUnavailable(RuntimeError): ...


@dataclass(frozen=True)
class OrgLLMCredential:
    credential_id: str
    provider: str
    base_url: str
    api_key: str = field(repr=False)
    key_fingerprint: str = ""


@dataclass(frozen=True)
class PlatformKey:
    api_key: str = field(repr=False)
    key_fingerprint: str = ""


def _of_this_deployment(key: object) -> bool:
    return any(key == value.strip() for value in os.environ.values())


@dataclass(frozen=True)
class OrgKeys:
    byok: OrgLLMCredential | None = None
    platform: PlatformKey | None = None
    platform_unavailable: bool = False

    def replacement_for(self, sent_key: object) -> str | None:
        if self.byok is not None and sent_key == self.byok.api_key:
            return None
        if self.byok is not None and sent_key != self._ours() and not _of_this_deployment(sent_key):
            raise OrgCredentialUnavailable("the organization replaced its own key while this work was running")
        if self.platform_unavailable:
            raise OrgCredentialUnavailable("the key held for the organization could not be had")
        if self.platform is None or sent_key == self.platform.api_key:
            return None
        return self.platform.api_key

    def _ours(self) -> str | None:
        return self.platform.api_key if self.platform is not None else None


@dataclass
class _CacheEntry:
    keys: OrgKeys | None = None
    fetched_at: float | None = None
    retry_at: float | None = None

    def due(self, now: float) -> bool:
        return self.retry_at is None or now >= self.retry_at

    def usable(self, now: float) -> OrgKeys | None:
        if self.fetched_at is None or now - self.fetched_at >= STALE_LIMIT_SECONDS:
            return None
        return self.keys


_cache: dict[str, _CacheEntry] = {}
_cache_lock = threading.Lock()


def reset_credential_cache() -> None:
    with _cache_lock:
        _cache.clear()


def _byok_of(data: object) -> OrgLLMCredential | None:
    if data is None:
        return None
    fields = data if isinstance(data, dict) else {}
    api_key = fields.get("apiKey")
    base_url = fields.get("baseUrl")
    if not isinstance(api_key, str) or not api_key or not isinstance(base_url, str) or not base_url:
        raise bff_http.BffMalformedResponseError("the credential answer lacks a key or a base URL")
    from agent.common import residency

    return OrgLLMCredential(
        credential_id=str(fields.get("id") or ""),
        provider=str(fields.get("provider") or "custom"),
        base_url=residency.routed_url(base_url, residency.active_cell()),
        api_key=api_key,
        key_fingerprint=str(fields.get("keyFingerprint") or ""),
    )


def _platform_key_of(data: object) -> PlatformKey | None:
    if data is None:
        return None
    fields = data if isinstance(data, dict) else {}
    api_key = fields.get("apiKey")
    if not isinstance(api_key, str) or not api_key:
        raise bff_http.BffMalformedResponseError("the platform key answer lacks a key")
    return PlatformKey(api_key=api_key, key_fingerprint=str(fields.get("keyFingerprint") or ""))


def _fetch_keys(organization_id: str) -> OrgKeys:
    if not bff_http.internal_token():
        return OrgKeys()
    payload = bff_http.get_json(
        "/api/internal/llm-credential", query={"organizationId": organization_id}, timeout=_REQUEST_TIMEOUT_SECONDS
    )
    if not isinstance(payload, dict):
        raise bff_http.BffMalformedResponseError("the credential answer is not an object")
    return OrgKeys(
        byok=_byok_of(payload.get("credential")),
        platform=_platform_key_of(payload.get("platformKey")),
        platform_unavailable=payload.get("platformKeyUnavailable") is True,
    )


def _remember(organization_id: str, keys: OrgKeys) -> None:
    now = time.monotonic()
    with _cache_lock:
        _cache[organization_id] = _CacheEntry(keys, fetched_at=now, retry_at=now + FRESH_SECONDS)
        if len(_cache) > 512:
            dead = [org for org, entry in _cache.items() if entry.due(now) and entry.usable(now) is None]
            for org in dead:
                del _cache[org]


def _remember_failure(organization_id: str, failure: Exception) -> _CacheEntry:
    with _cache_lock:
        entry = _cache.setdefault(organization_id, _CacheEntry())
        if getattr(failure, "status", None) == 503 and not (entry.keys and (entry.keys.byok or entry.keys.platform)):
            entry.fetched_at = None
        retry_at = time.monotonic() + FAILURE_MEMORY_SECONDS
        entry.retry_at = retry_at if entry.retry_at is None else max(entry.retry_at, retry_at)
        return entry


def _served(entry: _CacheEntry, cause: Exception | None = None) -> OrgKeys:
    keys = entry.usable(time.monotonic())
    if keys is None:
        raise OrgCredentialUnavailable("the organization's model key could not be read") from cause
    return keys


def resolve_org_keys(organization_id: str | None) -> OrgKeys:
    if not organization_id:
        return OrgKeys()

    now = time.monotonic()
    with _cache_lock:
        entry = _cache.get(organization_id)
        due = entry is None or entry.due(now)
        if due and entry is not None and entry.usable(now) is not None:
            entry.retry_at = now + FAILURE_MEMORY_SECONDS
    if entry is not None and not due:
        return _served(entry)

    try:
        keys = _fetch_keys(organization_id)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Model-key lookup failed for org %s: %s", organization_id, type(exc).__name__)
        return _served(_remember_failure(organization_id, exc), exc)

    _remember(organization_id, keys)
    if keys.byok is not None:
        logger.info(
            "BYOK credential active for org %s (provider=%s, fingerprint=%s)",
            organization_id,
            keys.byok.provider,
            keys.byok.key_fingerprint,
        )
    return keys


def resolve_org_llm_credential(organization_id: str | None) -> OrgLLMCredential | None:
    return resolve_org_keys(organization_id).byok


def get_org_llm_credential_from_context() -> OrgLLMCredential | None:
    from agent.project_context import get_organization_id_from_context

    return resolve_org_llm_credential(get_organization_id_from_context())


def ambient_organization_id() -> str | None:
    from agent.common.cost_tracking import cost_tracker_var
    from agent.project_context import get_organization_id_from_context

    tracker = cost_tracker_var.get()
    if tracker is not None and tracker.organization_id:
        return tracker.organization_id
    return get_organization_id_from_context()


def office_key_instead_of(sent_key: object) -> str | None:
    return resolve_org_keys(ambient_organization_id()).replacement_for(sent_key)


async def aoffice_key_instead_of(sent_key: object) -> str | None:
    organization_id = ambient_organization_id()
    if not organization_id:
        return None
    keys = await asyncio.to_thread(resolve_org_keys, organization_id)
    return keys.replacement_for(sent_key)


def apply_org_credential(llm: object, credential: OrgLLMCredential | None) -> object:
    if credential is None:
        return llm

    fields = getattr(type(llm), "model_fields", None)
    if not fields:
        raise OrgCredentialUnavailable(f"a BYOK key cannot be applied to {type(llm).__name__}: not a pydantic model")

    key_field = next((name for name in _API_KEY_FIELDS if name in fields), None)
    base_field = next((name for name in _BASE_URL_FIELDS if name in fields), None)
    if key_field is None or base_field is None:
        raise OrgCredentialUnavailable(f"a BYOK key cannot be applied to {type(llm).__name__}: no credential fields")

    from agent.common.model_overrides import _rebind_instance_method_patches
    from agent.common.model_reach import office_http_clients

    try:
        data = {}
        for name in fields:
            if name in _CLIENT_FIELDS:
                continue
            try:
                data[name] = getattr(llm, name)
            except AttributeError:
                continue
        data[key_field] = credential.api_key
        data[base_field] = credential.base_url
        data.update(office_http_clients(fields))
        rebuilt = type(llm)(**data)
        _rebind_instance_method_patches(llm, rebuilt)
        return rebuilt
    except Exception as exc:
        raise OrgCredentialUnavailable(
            f"the BYOK key (fingerprint={credential.key_fingerprint}) could not be applied to {type(llm).__name__}"
        ) from exc
