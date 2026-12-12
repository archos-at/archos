from __future__ import annotations

import os
import socket
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Mapping
from typing import Any
from urllib.parse import urlsplit

import anyio
import httpcore
import httpx
from public_sources.egress import is_public_address

from agent.common.residency import MODEL_BASE_URL_ENVS

SETTING = "BYOK_ALLOW_PRIVATE_BASE_URLS"
_LIMITS = httpx.Limits(max_connections=100, max_keepalive_connections=20)

Resolver = Callable[[str, int], list[str]]


class OutOfReach(httpx.TransportError): ...


def _host_of(url: str) -> str | None:
    host = urlsplit(url.strip()).hostname if "://" in url else None
    return host.rstrip(".").lower() if host else None


def operator_hosts(env: Mapping[str, str]) -> frozenset[str]:
    hosts = (_host_of(env.get(name) or "") for name in MODEL_BASE_URL_ENVS)
    return frozenset(host for host in hosts if host)


def reaches_any_address(host: str, env: Mapping[str, str] | None = None) -> bool:
    env = os.environ if env is None else env
    if (env.get(SETTING) or "").strip().lower() == "true":
        return True
    return host.rstrip(".").lower() in operator_hosts(env)


def checked(host: str, addresses: list[str]) -> list[str]:
    if not addresses:
        raise OutOfReach(f"{host} does not resolve")
    private = [address for address in addresses if not is_public_address(address)]
    if private:
        raise OutOfReach(f"{host} resolves to {private[0]}, which is not a public address; refused")
    return addresses


def _addresses(infos: Iterable[Any]) -> list[str]:
    return list(dict.fromkeys(str(info[4][0]) for info in infos))


def system_resolver(host: str, port: int) -> list[str]:
    return _addresses(socket.getaddrinfo(host, port, type=socket.SOCK_STREAM))


async def async_system_resolver(host: str, port: int) -> list[str]:
    return _addresses(await anyio.getaddrinfo(host, port, type=socket.SOCK_STREAM))


class ReachBackend(httpcore.NetworkBackend):
    def __init__(self, inner: httpcore.NetworkBackend | None = None, resolve: Resolver = system_resolver) -> None:
        self._inner = inner or httpcore.SyncBackend()
        self._resolve = resolve

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):

        def connect(address: str) -> httpcore.NetworkStream:
            return self._inner.connect_tcp(
                address, port, timeout=timeout, local_address=local_address, socket_options=socket_options
            )

        if reaches_any_address(host):
            return connect(host)
        try:
            addresses = self._resolve(host, port)
        except OSError as exc:
            raise httpcore.ConnectError(f"{host} could not be resolved: {exc}") from exc
        last_error: Exception | None = None
        for address in checked(host, addresses):
            try:
                return connect(address)
            except httpcore.ConnectError as exc:
                last_error = exc
        raise last_error or httpcore.ConnectError(f"{host} answered on no address")

    def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise OutOfReach("a model is reached over TCP only")

    def sleep(self, seconds: float) -> None:
        self._inner.sleep(seconds)


class AsyncReachBackend(httpcore.AsyncNetworkBackend):
    def __init__(self, inner: httpcore.AsyncNetworkBackend | None = None, resolve=async_system_resolver) -> None:
        self._inner = inner or httpcore.AnyIOBackend()
        self._resolve = resolve

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):

        async def connect(address: str) -> httpcore.AsyncNetworkStream:
            return await self._inner.connect_tcp(
                address, port, timeout=timeout, local_address=local_address, socket_options=socket_options
            )

        if reaches_any_address(host):
            return await connect(host)
        try:
            addresses = await self._resolve(host, port)
        except OSError as exc:
            raise httpcore.ConnectError(f"{host} could not be resolved: {exc}") from exc
        last_error: Exception | None = None
        for address in checked(host, addresses):
            try:
                return await connect(address)
            except httpcore.ConnectError as exc:
                last_error = exc
        raise last_error or httpcore.ConnectError(f"{host} answered on no address")

    async def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise OutOfReach("a model is reached over TCP only")

    async def sleep(self, seconds: float) -> None:
        await self._inner.sleep(seconds)


class ReachTransport(httpx.HTTPTransport):
    def __init__(self, backend: httpcore.NetworkBackend | None = None) -> None:
        super().__init__()
        self._pool = httpcore.ConnectionPool(
            ssl_context=httpx.create_ssl_context(),
            max_connections=_LIMITS.max_connections,
            max_keepalive_connections=_LIMITS.max_keepalive_connections,
            keepalive_expiry=_LIMITS.keepalive_expiry,
            network_backend=backend or ReachBackend(),
        )


class AsyncReachTransport(httpx.AsyncHTTPTransport):
    def __init__(self, backend: httpcore.AsyncNetworkBackend | None = None) -> None:
        super().__init__()
        self._pool = httpcore.AsyncConnectionPool(
            ssl_context=httpx.create_ssl_context(),
            max_connections=_LIMITS.max_connections,
            max_keepalive_connections=_LIMITS.max_keepalive_connections,
            keepalive_expiry=_LIMITS.keepalive_expiry,
            network_backend=backend or AsyncReachBackend(),
        )


def office_http_clients(fields: Iterable[str]) -> dict[str, Any]:
    builders = {
        "http_client": lambda: httpx.Client(transport=ReachTransport(), trust_env=False, follow_redirects=True),
        "http_async_client": lambda: httpx.AsyncClient(
            transport=AsyncReachTransport(), trust_env=False, follow_redirects=True
        ),
    }
    return {name: build() for name, build in builders.items() if name in fields}
