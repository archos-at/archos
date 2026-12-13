from __future__ import annotations

import os
import ssl
import threading
from collections.abc import Iterable
from collections.abc import Iterator
from contextlib import contextmanager
from functools import cache
from typing import Any
from typing import TypeAliasType

import httpx
from pydantic import BaseModel
from pydantic import TypeAdapter
from pydantic import ValidationError

from agent.common import files_grant
from agent.common.files_contract import Declared
from agent.common.files_contract import Document
from agent.common.files_contract import File
from agent.common.files_contract import Form
from agent.common.files_contract import Pages
from agent.common.files_contract import PageText
from agent.common.files_contract import PageWords
from agent.common.files_contract import RefusalCode
from agent.common.files_contract import Refused

URL_ENV = "FILES_URL"
TOKEN_ENV = "FILES_TOKEN"
TOKEN_HEADER = "x-internal-token"
ORGANISATION_HEADER = "x-organization-id"
AUTHORIZATION_HEADER = "authorization"

PAGES_AT_ONCE = 200
PDF_MEDIA = "application/pdf"

STORE_TIMEOUT_SECONDS = 300.0
CALL_TIMEOUT_SECONDS = 30.0

Region = tuple[float, float, float, float]


class FileServiceError(RuntimeError):
    def __init__(self, message: str, *, status: int | None = None, code: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


class FileServiceNotConfiguredError(FileServiceError): ...


class FileServiceUnreachableError(FileServiceError): ...


class FileServiceMalformedError(FileServiceError): ...


class FileServiceRefusedError(FileServiceError):
    @property
    def no_such_file(self) -> bool:
        return self.status == 404


class FileTooLargeError(FileServiceError):
    def __init__(self, size: int, limit: int) -> None:
        super().__init__(f"the file holds {size} bytes, more than the {limit} this read may take")
        self.size = size
        self.limit = limit


def base_url() -> str | None:
    return os.environ.get(URL_ENV, "").strip().rstrip("/") or None


def _credentials(organization_id: str) -> dict[str, str]:
    token, retiring = files_grant.granted(organization_id), os.environ.get(TOKEN_ENV) or None
    if token is None and retiring is None:
        raise FileServiceNotConfiguredError(f"the BFF granted no file service grant and {TOKEN_ENV} is not configured")
    headers = {TOKEN_HEADER: retiring, ORGANISATION_HEADER: organization_id} if retiring else {}
    if token is not None:
        headers[AUTHORIZATION_HEADER] = f"Bearer {token}"
    return headers


def _configured() -> str:
    url = base_url()
    if not url:
        raise FileServiceNotConfiguredError(f"{URL_ENV} is not configured")
    return url


@cache
def _tls() -> ssl.SSLContext:
    return httpx.create_ssl_context(trust_env=False)


_pools: dict[str, httpx.Client] = {}
_pools_lock = threading.Lock()


def _pool(url: str) -> httpx.Client:
    with _pools_lock:
        pool = _pools.get(url)
        if pool is None:
            pool = httpx.Client(base_url=url, trust_env=False, follow_redirects=False, verify=_tls())
            _pools[url] = pool
        return pool


@contextmanager
def _client(organization_id: str, timeout: float) -> Iterator[_Asking]:
    asking = _Asking(_pool(_configured()), organization_id, timeout)
    try:
        yield asking
    except httpx.HTTPError as exc:
        raise FileServiceUnreachableError(f"the file service gave no answer ({type(exc).__name__})") from exc


class _Asking:
    def __init__(self, pool: httpx.Client, organization_id: str, timeout: float) -> None:
        self._pool = pool
        self._organization_id = organization_id
        self._headers = _credentials(organization_id)
        self._timeout = timeout

    def _with(self, headers: dict[str, str] | None) -> dict[str, str]:
        return {**self._headers, **(headers or {})}

    def _renewed(self, response: httpx.Response) -> bool:
        if response.status_code != httpx.codes.UNAUTHORIZED or AUTHORIZATION_HEADER not in self._headers:
            return False
        files_grant.forget(self._organization_id)
        self._headers = _credentials(self._organization_id)
        return True

    def request(self, method: str, path: str, **asked: Any) -> httpx.Response:
        headers = asked.pop("headers", None)
        response = self._pool.request(method, path, headers=self._with(headers), timeout=self._timeout, **asked)
        if self._renewed(response):
            response = self._pool.request(method, path, headers=self._with(headers), timeout=self._timeout, **asked)
        return response

    def get(self, path: str, **asked: Any) -> httpx.Response:
        return self.request("GET", path, **asked)

    @contextmanager
    def stream(self, method: str, path: str, **asked: Any) -> Iterator[httpx.Response]:
        headers = asked.pop("headers", None)
        with self._pool.stream(method, path, headers=self._with(headers), timeout=self._timeout, **asked) as response:
            if not self._renewed(response):
                yield response
                return
        with self._pool.stream(method, path, headers=self._with(headers), timeout=self._timeout, **asked) as response:
            yield response


def _refusal(response: httpx.Response) -> FileServiceRefusedError:
    try:
        code: RefusalCode | None = Refused.model_validate_json(response.content).error
    except ValidationError:
        code = None
    return FileServiceRefusedError(
        f"the file service refused the call ({response.status_code})", status=response.status_code, code=code
    )


def _answered(response: httpx.Response) -> httpx.Response:
    if not response.is_success:
        raise _refusal(response)
    return response


@cache
def _reader(shape: type[BaseModel] | TypeAliasType) -> TypeAdapter[Any]:
    return TypeAdapter(shape)


def _parsed[Shape](shape: type[Shape] | TypeAliasType, response: httpx.Response) -> Shape:
    try:
        return _reader(shape).validate_json(_answered(response).content)
    except ValidationError as exc:
        raise FileServiceMalformedError(
            f"the file service answered with something that is no {shape.__name__}", status=response.status_code
        ) from exc


def stored_file(organization_id: str, file_id: str, *, timeout: float) -> File:
    with _client(organization_id, timeout) as client:
        return _parsed(File, client.get(f"/v1/files/{file_id}"))


def _bounded(response: httpx.Response, max_bytes: int) -> bytes:
    declared = response.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > max_bytes:
        raise FileTooLargeError(int(declared), max_bytes)
    held = bytearray()
    for chunk in response.iter_bytes():
        held.extend(chunk)
        if len(held) > max_bytes:
            raise FileTooLargeError(len(held), max_bytes)
    return bytes(held)


def file_bytes(organization_id: str, file_id: str, *, max_bytes: int, timeout: float, form: Form = "original") -> bytes:
    query = {"form": form} if form != "original" else None
    with (
        _client(organization_id, timeout) as client,
        client.stream("GET", f"/v1/files/{file_id}/bytes", params=query) as response,
    ):
        if not response.is_success:
            response.read()
            raise _refusal(response)
        return _bounded(response, max_bytes)


def file_range(organization_id: str, file_id: str, first: int, last: int, *, timeout: float) -> bytes:
    asked = f"{first}-{last}"
    with (
        _client(organization_id, timeout) as client,
        client.stream("GET", f"/v1/files/{file_id}/bytes", headers={"Range": f"bytes={asked}"}) as response,
    ):
        if not response.is_success:
            response.read()
            raise _refusal(response)
        served = response.headers.get("content-range", "").partition("/")[0]
        if response.status_code != httpx.codes.PARTIAL_CONTENT or served != f"bytes {asked}":
            raise FileServiceMalformedError(
                f"the file service answered the range {asked} with {response.status_code} and {served or 'no range'}",
                status=response.status_code,
            )
        held = response.read()
    if len(held) != last - first + 1:
        raise FileServiceMalformedError(f"the file service answered the range {asked} with {len(held)} bytes")
    return held


def _window(numbers: list[int] | None, start: int) -> tuple[int, int] | None:
    if numbers is None:
        return start, PAGES_AT_ONCE
    ahead = [number for number in numbers if number >= start]
    if not ahead:
        return None
    first = ahead[0]
    return first, max(number for number in ahead if number < first + PAGES_AT_ONCE) - first + 1


def page_texts(organization_id: str, file_id: str, *, timeout: float, wanted: Iterable[int] | None = None) -> Pages:
    numbers = sorted({number for number in wanted if number > 0}) if wanted is not None else None
    found: list[PageText] = []
    count: int | None = None
    window = _window(numbers, 1)
    with _client(organization_id, timeout) as client:
        while window is not None:
            start, limit = window
            served = _parsed(Pages, client.get(f"/v1/files/{file_id}/pages", params={"from": start, "limit": limit}))
            count = served.count
            found.extend(page for page in served.pages if numbers is None or page.number in numbers)
            more = len(served.pages) == limit
            window = _window(numbers, served.pages[-1].number + 1) if more else None
    return Pages(count=count, pages=found)


def first_pages(organization_id: str, file_id: str, *, limit: int, timeout: float) -> Pages:
    with _client(organization_id, timeout) as client:
        return _parsed(Pages, client.get(f"/v1/files/{file_id}/pages", params={"from": 1, "limit": limit}))


def _part(region: Region | None) -> dict[str, float]:
    if region is None:
        return {}
    x, y, width, height = region
    return {"x": x, "y": y, "width": width, "height": height}


def page_picture(
    organization_id: str, file_id: str, number: int, *, long_side: int, timeout: float, region: Region | None = None
) -> bytes:
    query = {"long_side": long_side, **_part(region)}
    with _client(organization_id, timeout) as client:
        return _answered(client.get(f"/v1/files/{file_id}/pages/{number}/picture", params=query)).content


def page_words(
    organization_id: str, file_id: str, number: int, *, timeout: float, region: Region | None = None
) -> PageWords:
    with _client(organization_id, timeout) as client:
        return _parsed(PageWords, client.get(f"/v1/files/{file_id}/pages/{number}/words", params=_part(region)))


def store_file(organization_id: str, file_id: str, home: str, content: bytes, *, media: str) -> None:
    with _client(organization_id, STORE_TIMEOUT_SECONDS) as client:
        response = client.request(
            "PUT", f"/v1/files/{file_id}", params={"home": home}, content=content, headers={"content-type": media}
        )
    if response.status_code == 409 and _refusal(response).code == RefusalCode.already_stored:
        return
    _parsed(File, response)


def object_waits(organization_id: str, key: str) -> bool:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        response = client.get("/v1/adoptable", params={"key": key})
    if response.status_code == 404 and _refusal(response).code == RefusalCode.no_such_file:
        return False
    _answered(response)
    return True


def adopt_object(organization_id: str, file_id: str, home: str, key: str, *, media: str) -> bool:
    with _client(organization_id, STORE_TIMEOUT_SECONDS) as client:
        response = client.request(
            "PUT",
            f"/v1/files/{file_id}",
            params={"home": home, "adopt": key},
            content=b"",
            headers={"content-type": media},
        )
    if response.status_code == 409 and _refusal(response).code == RefusalCode.already_stored:
        return True
    if response.status_code == 404 and _refusal(response).code == RefusalCode.no_such_file:
        return False
    _parsed(File, response)
    return True


def declare(organization_id: str, document_id: str, declared: Declared) -> Document:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        response = client.request(
            "PUT", f"/v1/documents/{document_id}", json=declared.model_dump(mode="json", exclude_none=True)
        )
    return _parsed(Document, response)


def document(organization_id: str, document_id: str) -> Document | None:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        response = client.get(f"/v1/documents/{document_id}")
    if response.status_code == 404:
        return None
    return _parsed(Document, response)


def _forget(organization_id: str, path: str) -> None:
    with _client(organization_id, CALL_TIMEOUT_SECONDS) as client:
        response = client.request("DELETE", path)
    if response.status_code not in (204, 404):
        raise _refusal(response)


def forget_document(organization_id: str, document_id: str) -> None:
    _forget(organization_id, f"/v1/documents/{document_id}")


def forget_file(organization_id: str, file_id: str) -> None:
    _forget(organization_id, f"/v1/files/{file_id}")
