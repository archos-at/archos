from __future__ import annotations

import os
import ssl
from collections.abc import Iterable
from collections.abc import Iterator
from contextlib import contextmanager
from functools import cache
from typing import Any
from typing import Literal

import httpx
from pydantic import BaseModel
from pydantic import ValidationError

from agent.common import bff_http

URL_ENV = "FILES_URL"
TOKEN_HEADER = "x-internal-token"
ORGANISATION_HEADER = "x-organization-id"

PAGES_AT_ONCE = 200
PDF_MEDIA = "application/pdf"

Form = Literal["original", "pdf"]
PageKind = Literal["drawing", "text", "table", "photo", "form"]


class StoredFile(BaseModel):
    id: str
    home: str
    media: str
    size: int
    sha256: str
    pages: int | None = None


class Depiction(BaseModel):
    words: str


class PageLook(BaseModel):
    kind: PageKind | None = None


class PageRead(BaseModel):
    transcript: str | None = None
    depiction: Depiction | None = None
    look: PageLook | None = None
    not_read: str | None = None


class PageText(BaseModel):
    number: int
    width: float
    height: float
    text: str
    read: PageRead | None = None


class Pages(BaseModel):
    pages: list[PageText]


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


def _configured() -> tuple[str, str]:
    url, token = base_url(), bff_http.internal_token()
    if not url:
        raise FileServiceNotConfiguredError(f"{URL_ENV} is not configured")
    if not token:
        raise FileServiceNotConfiguredError(f"{bff_http.INTERNAL_TOKEN_ENV} is not configured")
    return url, token


@cache
def _tls() -> ssl.SSLContext:
    return httpx.create_ssl_context(trust_env=False)


@contextmanager
def _client(organization_id: str, timeout: float) -> Iterator[httpx.Client]:
    url, token = _configured()
    headers = {TOKEN_HEADER: token, ORGANISATION_HEADER: organization_id}
    client = httpx.Client(
        base_url=url, headers=headers, timeout=timeout, trust_env=False, follow_redirects=False, verify=_tls()
    )
    try:
        yield client
    except httpx.HTTPError as exc:
        raise FileServiceUnreachableError(f"the file service gave no answer ({type(exc).__name__})") from exc
    finally:
        client.close()


def _refusal(response: httpx.Response) -> FileServiceRefusedError:
    try:
        body: Any = response.json()
    except ValueError:
        body = None
    code = body.get("error") if isinstance(body, dict) else None
    return FileServiceRefusedError(
        f"the file service refused the call ({response.status_code})",
        status=response.status_code,
        code=code if isinstance(code, str) else None,
    )


def _answered(response: httpx.Response) -> httpx.Response:
    if not response.is_success:
        raise _refusal(response)
    return response


def _parsed[Shape: BaseModel](shape: type[Shape], response: httpx.Response) -> Shape:
    try:
        return shape.model_validate_json(_answered(response).content)
    except ValidationError as exc:
        raise FileServiceMalformedError(
            f"the file service answered with something that is no {shape.__name__}", status=response.status_code
        ) from exc


def stored_file(organization_id: str, file_id: str, *, timeout: float) -> StoredFile:
    with _client(organization_id, timeout) as client:
        return _parsed(StoredFile, client.get(f"/v1/files/{file_id}"))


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


def page_texts(
    organization_id: str, file_id: str, *, timeout: float, wanted: Iterable[int] | None = None
) -> list[PageText]:
    numbers = sorted({number for number in wanted if number > 0}) if wanted is not None else None
    found: list[PageText] = []
    window = _window(numbers, 1)
    with _client(organization_id, timeout) as client:
        while window is not None:
            start, limit = window
            response = client.get(f"/v1/files/{file_id}/pages", params={"from": start, "limit": limit})
            served = _parsed(Pages, response).pages
            found.extend(page for page in served if numbers is None or page.number in numbers)
            window = _window(numbers, served[-1].number + 1) if len(served) == limit else None
    return found


def page_picture(organization_id: str, file_id: str, number: int, *, long_side: int, timeout: float) -> bytes:
    with _client(organization_id, timeout) as client:
        response = client.get(f"/v1/files/{file_id}/pages/{number}/picture", params={"long_side": long_side})
        return _answered(response).content
