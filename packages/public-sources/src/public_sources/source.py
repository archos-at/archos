from __future__ import annotations

import base64
import binascii
import functools
import os
import re
from datetime import date
from pathlib import Path
from typing import Any
from typing import Literal
from urllib.parse import parse_qs
from urllib.parse import urlparse

import yaml
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field
from pydantic import PrivateAttr
from pydantic import ValidationInfo
from pydantic import field_validator
from pydantic import model_validator

from public_sources.lookup import Lookup

Licence = Literal["public_open", "public_restricted", "licensed"]
DataFlow = Literal["public_only", "site_keyed"]

DEFAULT_SOURCES_DIR = "configs/sources"
ENV_SOURCES_DIR = "PUBLIC_SOURCES_DIR"

_ID_RE = re.compile(r"^[a-z]{2}(-[a-z0-9]+)+$")
_TERRITORY_RE = re.compile(r"^[A-Z]{2}(-[A-Z0-9]{1,3})?$")
_HOST_RE = re.compile(r"^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")


def url_on_hosts(url: str, hosts: tuple[str, ...] | list[str]) -> bool:
    parsed = urlparse(url)
    try:
        port = parsed.port
    except ValueError:  # a port that is not a number
        return False
    return parsed.scheme == "https" and (parsed.hostname or "") in hosts and not parsed.username and port in (None, 443)


_RELEASED = "released"


class SourceError(ValueError): ...


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Terms(_Strict):
    url: str
    licence: Licence
    attribution: str = ""
    checked: date


class Probe(_Strict):
    operation: str
    args: dict[str, str] = Field(default_factory=dict)


class Monitor(_Strict):
    kind: Literal["none", "sha256", "etag", "version"] = "sha256"
    interval_hours: int = Field(default=24, ge=1, le=24 * 31)
    probe: Probe | None = None


class InlineResponse(_Strict):
    content_type: str
    text: str = Field(max_length=500_000)
    encoding: Literal["utf-8", "base64"] = "utf-8"

    @model_validator(mode="after")
    def _decodes(self) -> InlineResponse:
        if self.encoding == "base64":
            try:
                base64.b64decode(self.text, validate=True)
            except (binascii.Error, ValueError) as exc:
                raise ValueError(f"a base64 response body does not decode: {exc}") from exc
        return self

    def content(self) -> bytes:
        return base64.b64decode(self.text) if self.encoding == "base64" else self.text.encode("utf-8")


MAX_RECORDING_CHARS = 2_000_000


class CapturedResponse(_Strict):
    capture_id: str | None = Field(pattern=r"^[0-9a-fA-F-]{36}$")
    content_type: str = ""
    text: str | None = Field(default=None, max_length=MAX_RECORDING_CHARS)

    @property
    def recorded(self) -> bool:
        return self.capture_id is not None and self.text is not None


REFUSED_CREDENTIAL_HEADERS = frozenset(
    {
        "host",
        "cookie",
        "set-cookie",
        "connection",
        "keep-alive",
        "content-length",
        "content-type",
        "transfer-encoding",
        "te",
        "trailer",
        "upgrade",
        "via",
        "forwarded",
        "proxy-authorization",
        "proxy-authenticate",
        "proxy-connection",
        "accept",
        "accept-language",
        "if-none-match",
        "if-modified-since",
        "user-agent",
    }
)


class Credential(_Strict):
    header: str = Field(pattern=r"^[A-Za-z][A-Za-z0-9-]{1,40}$")
    prefix: str = Field(default="", max_length=20)

    @field_validator("header")
    @classmethod
    def _carries_a_key(cls, value: str) -> str:
        name = value.lower()
        if name in REFUSED_CREDENTIAL_HEADERS or name.startswith(("x-forwarded-", "proxy-")):
            raise ValueError(
                f"{value} routes, frames or proxies the request, or the guard sets it itself: it carries no key"
            )
        return value


class Fixture(_Strict):
    name: str
    operation: str
    args: dict[str, str] = Field(default_factory=dict)
    responses: dict[str, str | InlineResponse | CapturedResponse]
    expect: dict[str, Any]


class AddressIdentifier(_Strict):
    query: str = Field(min_length=1, max_length=80)


class Source(_Strict):
    id: str
    title: str
    territory: str
    protocol: str
    format: str
    hosts: tuple[str, ...]
    copy_hosts: tuple[str, ...] = ()
    data_flow: DataFlow = "public_only"
    identifiers: dict[str, AddressIdentifier] = Field(default_factory=dict)
    terms: Terms
    monitor: Monitor = Monitor()
    access: dict[str, Any]
    engine: dict[str, Any] = Field(default_factory=dict)
    fixtures: tuple[Fixture, ...]
    credential: Credential | None = None
    lookup: Lookup | None = None

    _directory: Path | None = PrivateAttr(default=None)

    @field_validator("id")
    @classmethod
    def _id_shape(cls, value: str) -> str:
        if not _ID_RE.fullmatch(value):
            raise ValueError(f"source id {value!r} must be '<iso2>-<name>' in lower case, e.g. 'at-ris'")
        return value

    @field_validator("territory")
    @classmethod
    def _territory_shape(cls, value: str) -> str:
        if not _TERRITORY_RE.fullmatch(value):
            raise ValueError(f"territory {value!r} is not an ISO 3166 code such as 'AT' or 'DE-BY'")
        return value

    @field_validator("hosts")
    @classmethod
    def _hosts_shape(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        if not value:
            raise ValueError("a source names at least one host")
        bad = [host for host in value if not _HOST_RE.fullmatch(host)]
        if bad:
            raise ValueError(f"hosts must be exact lower-case DNS names (no scheme, port or wildcard): {bad}")
        return value

    @field_validator("copy_hosts")
    @classmethod
    def _copy_hosts_shape(cls, value: tuple[str, ...], info: ValidationInfo) -> tuple[str, ...]:
        bad = [host for host in value if not _HOST_RE.fullmatch(host)]
        if bad:
            raise ValueError(f"copy_hosts must be exact lower-case DNS names (no scheme, port or wildcard): {bad}")
        own = sorted(set(value) & set(info.data.get("hosts") or ()))
        if own:
            raise ValueError(f"a host is the source's own or a copy of it, never both: {own}")
        return value

    @field_validator("fixtures")
    @classmethod
    def _has_fixtures(cls, value: tuple[Fixture, ...], info: ValidationInfo) -> tuple[Fixture, ...]:
        if not value and not (info.context or {}).get(_RELEASED):
            raise ValueError("a source is used only once a recorded fixture proves it: add at least one")
        return value

    @model_validator(mode="after")
    def _known_types_and_hosts(self) -> Source:
        from public_sources.access import access_type
        from public_sources.engines import engine_type

        access_cls = access_type(self.protocol)
        engine_cls = engine_type(self.format)
        config = access_cls.config_model.model_validate(self.access)
        engine_cls.config_model.model_validate(self.engine)
        for url in config.urls():
            self.require_allowed(url)
        self._lookup_fits(access_cls, config)
        return self

    def _lookup_fits(self, access_cls, config) -> None:
        if self.lookup is None:
            return
        offered = access_cls.operations_of(config)
        missing = [op for op in (self.lookup.search, self.lookup.document) if op and op not in offered]
        if missing:
            raise ValueError(f"lookup names operations the {self.protocol} access does not offer: {missing}")
        tables = getattr(config, "tables", None) or {}
        named = {
            "lookup.territory.table": self.lookup.territory.table if self.lookup.territory else "",
            "lookup.reference.prefix_table": self.lookup.reference.prefix_table,
        }
        for field, table in named.items():
            if table and table not in tables:
                raise ValueError(f"{field} {table!r} is not a table of the access")

    @property
    def directory(self) -> Path:
        if self._directory is None:
            raise SourceError(f"source {self.id!r} was not loaded from a file")
        return self._directory

    @property
    def namespace(self) -> str:
        return (self.lookup.namespace if self.lookup else "") or self.id

    def allows(self, url: str) -> bool:
        return url_on_hosts(url, self.hosts)

    def identifier_at(self, url: str, scheme: str) -> str | None:
        location = self.identifiers.get(scheme)
        if location is None or not self.allows(url):
            return None
        wanted = location.query.lower()
        values = next((found for name, found in parse_qs(urlparse(url).query).items() if name.lower() == wanted), [])
        return values[0] if values else None

    def require_allowed(self, url: str) -> None:
        if not self.allows(url):
            raise SourceError(
                f"{url!r} is not an https URL on a host of source {self.id!r} (hosts: {', '.join(self.hosts)})"
            )


def parse_source(raw: dict[str, Any], directory: Path | None = None) -> Source:
    try:
        source = Source.model_validate(raw)
    except Exception as exc:  # pydantic's ValidationError, or an unknown type
        name = raw.get("id", "?") if isinstance(raw, dict) else "?"
        raise SourceError(f"source {name!r} is invalid: {exc}") from exc
    source._directory = directory
    return source


def parse_inline_source(raw: dict[str, Any]) -> Source:
    source = parse_source(_without_retired_keys(raw))
    if source.terms.licence == "licensed":
        raise SourceError(
            f"source {source.id!r} is licensed: its text may not be kept in a configured record (ADR-0164)"
        )
    files = [name for fixture in source.fixtures for name in fixture.responses.values() if isinstance(name, str)]
    if files:
        raise SourceError(
            f"source {source.id!r} is configured in the database, so its fixtures carry responses inline: {files}"
        )
    try:
        repository = _cached_sources(str(sources_dir().resolve()))
    except SourceError:
        repository = {}
    if source.id in repository:
        raise SourceError(f"source id {source.id!r} is a repository record; a configured source takes another id")
    return source


# drop after release 2027-W02: stored revisions are append-only and may still carry these
_RETIRED_LOOKUP_KEYS = ("case_law_signals", "search_guidance")
_RETIRED_COLLECTION_KEYS = ("plannable", "guide")
_RETIRED_TERRITORY_KEYS = ("fact_keys", "fact_values")


def _without(block: Any, keys: tuple[str, ...]) -> Any:
    return {k: v for k, v in block.items() if k not in keys} if isinstance(block, dict) else block


def _without_retired_keys(raw: dict[str, Any]) -> dict[str, Any]:
    lookup = _without(raw.get("lookup"), _RETIRED_LOOKUP_KEYS)
    if not isinstance(lookup, dict):
        return raw
    if isinstance(lookup.get("collections"), list | tuple):
        lookup["collections"] = [_without(c, _RETIRED_COLLECTION_KEYS) for c in lookup["collections"]]
    if "territory" in lookup:
        lookup["territory"] = _without(lookup["territory"], _RETIRED_TERRITORY_KEYS)
    return {**raw, "lookup": lookup}


def parse_released_source(raw: dict[str, Any]) -> Source:
    try:
        raw = _without_retired_keys(raw)
        source = Source.model_validate({**raw, "fixtures": raw.get("fixtures") or ()}, context={_RELEASED: True})
    except Exception as exc:
        raise SourceError(f"source {raw.get('id', '?')!r} is invalid: {exc}") from exc
    if source.terms.licence == "licensed":
        raise SourceError(f"source {source.id!r} is licensed: its text may not be read by a configured record")
    return source


def sources_dir(path: str | os.PathLike[str] | None = None) -> Path:
    if path:
        return Path(path)
    env_value = os.environ.get(ENV_SOURCES_DIR)
    if env_value:
        return Path(env_value)
    default = Path(DEFAULT_SOURCES_DIR)
    if default.is_dir():
        return default
    return Path(__file__).resolve().parents[4] / DEFAULT_SOURCES_DIR


def load_sources(path: str | os.PathLike[str] | None = None) -> dict[str, Source]:
    root = sources_dir(path)
    sources: dict[str, Source] = {}
    for file in sorted(root.glob("*/*/source.yml")):
        raw = yaml.safe_load(file.read_text(encoding="utf-8"))
        try:
            source = parse_source(raw, directory=file.parent)
        except SourceError as exc:
            raise SourceError(f"{file}: {exc}") from exc
        if any(not isinstance(r, str) for fixture in source.fixtures for r in fixture.responses.values()):
            raise SourceError(f"{file}: a repository record's fixtures name files under fixtures/")
        if source.id in sources:
            raise SourceError(f"{file}: source id {source.id!r} is used twice")
        sources[source.id] = source
    return sources


@functools.cache
def _cached_sources(root: str) -> dict[str, Source]:
    return load_sources(root)


def get_source(source_id: str, path: str | os.PathLike[str] | None = None) -> Source:
    sources = _cached_sources(str(sources_dir(path).resolve()))
    try:
        return sources[source_id]
    except KeyError:
        known = ", ".join(sorted(sources)) or "none"
        raise SourceError(f"no source {source_id!r} under {sources_dir(path)} (known: {known})") from None
