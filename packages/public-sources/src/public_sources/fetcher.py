from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from functools import partial
from urllib.parse import urlparse

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.responses import Response
from starlette.routing import Route

from public_sources.egress import MAX_BODY_BYTES
from public_sources.egress import EgressRefused
from public_sources.egress import guarded_client
from public_sources.routing import FINAL_URL_HEADER
from public_sources.routing import REFUSED_HEADER
from public_sources.routing import RETURNED_HEADERS
from public_sources.source import _HOST_RE
from public_sources.source import REFUSED_CREDENTIAL_HEADERS
from public_sources.source import SourceError
from public_sources.source import get_source
from public_sources.source import url_on_hosts

logger = logging.getLogger("public_sources.fetcher")

DEFAULT_PORT = 8095
_HEADER_RE = re.compile(r"^[A-Za-z][A-Za-z0-9-]{1,40}$")


def _refused(reason: str) -> Response:
    return Response(reason, status_code=403, headers={REFUSED_HEADER: reason[:300]})


def make_app(*, transport: httpx.AsyncBaseTransport | None = None) -> Starlette:
    clients: dict[str, httpx.AsyncClient] = {}

    def client_for(source) -> httpx.AsyncClient:
        key = f"{source.id}|{','.join(source.hosts)}"
        if key not in clients:
            clients[key] = guarded_client(source, transport=transport)
        return clients[key]

    async def fetch(request: Request) -> Response:
        try:
            payload = await request.json()
            source = _source_of(payload)
        except (ValueError, KeyError, TypeError, SourceError) as exc:
            return _refused(f"bad request: {exc}")
        credential = _credential_of(payload)
        method = str(payload.get("method", "GET")).upper()
        url = str(payload.get("url", ""))
        if method not in {"GET", "POST"}:
            return _refused(f"{method} is not a read")
        if not source.allows(url):
            return _refused(f"{urlparse(url).hostname} is not a host of source {source.id}")
        headers = payload.get("headers") if isinstance(payload.get("headers"), dict) else {}
        body = str(payload.get("body") or "").encode("utf-8")
        try:
            upstream = await _send_for(source, credential, client_for, transport, (method, url, headers, body))
        except EgressRefused as exc:
            logger.warning("refused source=%s host=%s: %s", source.id, urlparse(url).hostname, exc)
            return _refused(str(exc))
        except (httpx.HTTPError, _TooLarge) as exc:
            logger.warning("unavailable source=%s host=%s: %s", source.id, urlparse(url).hostname, exc)
            return Response(f"source unavailable: {exc}", status_code=502)
        status, content, upstream_headers, reached = upstream
        _log_fetched(source.id, url, status, len(content))
        returned = {name: upstream_headers[name] for name in RETURNED_HEADERS if name in upstream_headers}
        return Response(content, status_code=status, headers={**returned, FINAL_URL_HEADER: reached})

    async def health(_: Request) -> Response:
        return JSONResponse({"ok": True})

    readers = _Readers()

    @contextlib.asynccontextmanager
    async def lifespan(_: Starlette):
        yield
        for client in clients.values():
            await client.aclose()
        readers.pool.shutdown(wait=False, cancel_futures=True)

    return Starlette(
        routes=[
            Route("/v1/fetch", fetch, methods=["POST"]),
            Route("/v1/extract", partial(_extract, readers=readers), methods=["POST"]),
            Route("/healthz", health, methods=["GET"]),
        ],
        lifespan=lifespan,
    )


class _TooLarge(Exception):
    pass


class _Readers:
    def __init__(self) -> None:
        from public_sources.pdf import MAX_PDF_READERS

        self.slots = asyncio.Semaphore(MAX_PDF_READERS)
        self.pool = ThreadPoolExecutor(max_workers=MAX_PDF_READERS, thread_name_prefix="pdf-reader")


def _busy() -> Response:
    from public_sources.pdf import MAX_PDF_READERS

    logger.info("extract refused: %s readers busy", MAX_PDF_READERS)
    message = f"all {MAX_PDF_READERS} PDF readers are busy; try again in a minute"
    return JSONResponse({"code": "pdf_parse_timeout", "message": message}, status_code=503)


async def _extract(request: Request, readers: _Readers) -> Response:
    from public_sources.pdf import MAX_PDF_PAGES
    from public_sources.pdf import PdfError
    from public_sources.pdf import parse_pdf

    if readers.slots.locked():
        return _busy()
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BODY_BYTES:
            return JSONResponse(
                {"code": "body_too_large", "message": f"the PDF is larger than {MAX_BODY_BYTES} bytes"}, 413
            )
        chunks.append(chunk)
    try:
        max_pages = min(max(int(request.query_params.get("max_pages", MAX_PDF_PAGES)), 1), MAX_PDF_PAGES)
    except ValueError:
        max_pages = MAX_PDF_PAGES
    if readers.slots.locked():
        return _busy()
    try:
        async with readers.slots:
            parse = partial(parse_pdf, b"".join(chunks), max_pages=max_pages)
            read = await asyncio.get_running_loop().run_in_executor(readers.pool, parse)
    except PdfError as exc:
        logger.info("extract refused bytes=%s code=%s", size, exc.code)
        return JSONResponse({"code": exc.code, "message": str(exc)}, status_code=422)
    logger.info("extracted bytes=%s pages=%s of=%s", size, len(read.pages), read.page_count)
    return JSONResponse({"pages": list(read.pages), "page_count": read.page_count, "title": read.title})


async def _send_for(source, credential, client_for, transport, request: tuple[str, str, dict, bytes]):
    method, url, headers, body = request
    if credential is None:
        return await _send(client_for(source), method, url, headers, body)
    async with guarded_client(source, transport=transport, credential=credential) as keyed:
        return await _send(keyed, method, url, headers, body)


def _log_fetched(source_id: str, url: str, status: int, size: int) -> None:
    parsed = urlparse(url)
    logger.info(
        "fetched source=%s host=%s path=%s status=%s bytes=%s", source_id, parsed.hostname, parsed.path, status, size
    )


@dataclass(frozen=True)
class _ConfiguredSource:
    id: str
    hosts: tuple[str, ...]

    def allows(self, url: str) -> bool:
        return url_on_hosts(url, self.hosts)


def _source_of(payload: dict):
    source_id = str(payload["source"])
    hosts = payload.get("hosts")
    if hosts is None:
        return get_source(source_id)
    if not isinstance(hosts, list) or not hosts or not all(isinstance(h, str) and _HOST_RE.fullmatch(h) for h in hosts):
        raise ValueError("hosts are exact lower-case DNS names")
    try:
        get_source(source_id)
    except SourceError:
        return _ConfiguredSource(id=source_id, hosts=tuple(hosts))
    raise SourceError(f"{source_id} is a repository record; its hosts are the record's")


def _credential_of(payload: dict) -> tuple[str, str] | None:
    credential = payload.get("credential")
    if not isinstance(credential, dict):
        return None
    header, value = str(credential.get("header", "")), str(credential.get("value", ""))
    if not _HEADER_RE.fullmatch(header) or not value or "\n" in value or "\r" in value:
        return None
    if header.lower() in REFUSED_CREDENTIAL_HEADERS or header.lower().startswith(("x-forwarded-", "proxy-")):
        return None
    return header, value


async def _send(client: httpx.AsyncClient, method: str, url: str, headers: dict, body: bytes):
    request = client.build_request(method, url, headers=headers, content=body or None)
    response = await client.send(request, stream=True)
    try:
        return response.status_code, await _bounded_body(response), response.headers, str(response.url)
    finally:
        await response.aclose()


async def _bounded_body(response: httpx.Response) -> bytes:
    chunks: list[bytes] = []
    size = 0
    async for chunk in response.aiter_bytes():
        size += len(chunk)
        if size > MAX_BODY_BYTES:
            raise _TooLarge(f"body exceeds {MAX_BODY_BYTES} bytes")
        chunks.append(chunk)
    return b"".join(chunks)


def main() -> None:  # pragma: no cover - process entry point
    import uvicorn

    logging.basicConfig(level=logging.INFO)
    uvicorn.run(make_app(), host="0.0.0.0", port=int(os.environ.get("PORT", DEFAULT_PORT)), access_log=False)


if __name__ == "__main__":  # pragma: no cover
    main()
