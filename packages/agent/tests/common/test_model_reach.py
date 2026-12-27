from __future__ import annotations

import httpcore
import httpx
import pytest
from pydantic import BaseModel

from agent.common import model_reach
from agent.common.llm_credentials import OrgLLMCredential
from agent.common.llm_credentials import apply_org_credential
from agent.common.model_reach import AsyncReachBackend
from agent.common.model_reach import AsyncReachTransport
from agent.common.model_reach import OutOfReach
from agent.common.model_reach import ReachBackend
from agent.common.model_reach import ReachTransport
from agent.common.openrouter import PLATFORM_FIXED
from agent.common.openrouter import _AsyncPinningTransport
from agent.common.openrouter import _PinningTransport
from agent.common.residency import MODEL_BASE_URL_ENVS

OK = b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok"
TO_INTERNAL = b"HTTP/1.1 302 Found\r\nLocation: https://internal.example/v1/models\r\nContent-Length: 0\r\n\r\n"
PUBLIC = "93.184.216.34"


@pytest.fixture(autouse=True)
def _no_operator_hosts(monkeypatch):
    for name in (*MODEL_BASE_URL_ENVS, model_reach.SETTING):
        monkeypatch.delenv(name, raising=False)


class Resolver:
    def __init__(self, answers: dict[str, list[str]]) -> None:
        self.answers = answers
        self.asked: list[str] = []

    def __call__(self, host: str, port: int) -> list[str]:
        self.asked.append(host)
        return list(self.answers.get(host, []))


class RecordedStream(httpcore.MockStream):
    def __init__(self, buffer: list[bytes], backend: Recording) -> None:
        super().__init__(buffer)
        self._backend = backend

    def write(self, buffer: bytes, timeout: float | None = None) -> None:
        self._backend.written += buffer

    def start_tls(self, ssl_context, server_hostname=None, timeout=None):
        self._backend.server_names.append(server_hostname)
        return self


class Recording(httpcore.NetworkBackend):
    def __init__(self, *responses: bytes) -> None:
        self.responses = list(responses)
        self.connected: list[str] = []
        self.server_names: list[str | None] = []
        self.written = b""

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        self.connected.append(host)
        return RecordedStream([self.responses.pop(0)], self)

    def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise AssertionError("no unix socket")

    def sleep(self, seconds: float) -> None:
        return None


class AsyncRecording(httpcore.AsyncNetworkBackend):
    def __init__(self) -> None:
        self.connected: list[str] = []

    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        self.connected.append(host)
        return httpcore.AsyncMockStream([OK])

    async def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise AssertionError("no unix socket")

    async def sleep(self, seconds: float) -> None:
        return None


def _client(inner: Recording, resolve: Resolver) -> httpx.Client:
    backend = ReachBackend(inner=inner, resolve=resolve)
    return httpx.Client(transport=ReachTransport(backend=backend), follow_redirects=True)


@pytest.mark.parametrize(
    "address",
    [
        pytest.param("127.0.0.1", id="loopback"),
        pytest.param("10.0.0.5", id="private-10"),
        pytest.param("172.16.0.1", id="private-172"),
        pytest.param("192.168.1.1", id="private-192"),
        pytest.param("169.254.169.254", id="cloud-metadata"),
        pytest.param("100.64.0.1", id="carrier-grade-nat"),
        pytest.param("0.0.0.0", id="unspecified"),
        pytest.param("::1", id="ipv6-loopback"),
        pytest.param("fd00::1", id="ipv6-unique-local"),
        pytest.param("fe80::1%eth0", id="ipv6-link-local"),
        pytest.param("::ffff:127.0.0.1", id="ipv4-mapped-loopback"),
        pytest.param("64:ff9b::a00:5", id="nat64-of-a-private-address"),
        pytest.param("224.0.0.1", id="multicast"),
    ],
)
def test_a_name_that_resolves_to_a_non_public_address_is_refused_before_any_connection(address):
    inner = Recording(OK)
    with pytest.raises(OutOfReach, match="not a public address"):
        _client(inner, Resolver({"models.office.example": [address]})).get("https://models.office.example/v1/models")
    assert inner.connected == []


def test_a_name_with_one_private_address_among_public_ones_is_refused():
    inner = Recording(OK)
    resolve = Resolver({"models.office.example": [PUBLIC, "10.1.2.3"]})
    with pytest.raises(OutOfReach):
        _client(inner, resolve).get("https://models.office.example/v1/models")
    assert inner.connected == []


def test_a_name_that_resolves_to_nothing_is_refused():
    with pytest.raises(OutOfReach, match="does not resolve"):
        _client(Recording(OK), Resolver({})).get("https://nowhere.example/v1/models")


def test_a_public_name_is_reached_at_the_address_checked_with_its_name_kept_for_tls_and_host():
    inner = Recording(OK)
    resolve = Resolver({"models.office.example": [PUBLIC]})
    response = _client(inner, resolve).get("https://models.office.example/v1/models")
    assert response.text == "ok"
    assert resolve.asked == ["models.office.example"]
    assert inner.connected == [PUBLIC]
    assert inner.server_names == ["models.office.example"]
    assert b"\r\nHost: models.office.example\r\n" in inner.written


def test_a_redirect_to_a_name_that_resolves_private_is_refused():
    inner = Recording(TO_INTERNAL, OK)
    resolve = Resolver({"models.office.example": [PUBLIC], "internal.example": ["10.0.0.7"]})
    with pytest.raises(OutOfReach):
        _client(inner, resolve).get("https://models.office.example/v1/models")
    assert inner.connected == [PUBLIC]


def test_a_host_the_operator_named_is_reached_as_configured(monkeypatch):
    monkeypatch.setenv("LLM_BASE_URL", "https://vllm.models.svc:8443/v1")
    inner = Recording(OK)
    resolve = Resolver({})
    assert _client(inner, resolve).get("https://vllm.models.svc:8443/v1/models").text == "ok"
    assert resolve.asked == []
    assert inner.connected == ["vllm.models.svc"]


def test_the_operator_switch_lets_an_office_reach_a_private_network(monkeypatch):
    monkeypatch.setenv(model_reach.SETTING, "true")
    inner = Recording(OK)
    assert _client(inner, Resolver({})).get("https://gateway.office.lan/v1/models").text == "ok"
    assert inner.connected == ["gateway.office.lan"]


async def test_the_async_backend_refuses_a_private_address_and_reaches_the_checked_public_one():

    async def resolve(host: str, port: int) -> list[str]:
        return {"models.office.example": [PUBLIC], "rebound.example": ["127.0.0.1"]}[host]

    inner = AsyncRecording()
    backend = AsyncReachBackend(inner=inner, resolve=resolve)
    async with httpx.AsyncClient(transport=AsyncReachTransport(backend=backend)) as client:
        assert (await client.get("http://models.office.example/v1/models")).text == "ok"
        with pytest.raises(OutOfReach):
            await client.get("http://rebound.example/v1/models")
    assert inner.connected == [PUBLIC]


def test_every_model_call_passes_the_guard_unless_a_caller_brings_its_own_transport():
    assert isinstance(_PinningTransport(PLATFORM_FIXED)._inner, ReachTransport)
    assert isinstance(_AsyncPinningTransport(PLATFORM_FIXED)._inner, AsyncReachTransport)


class ChatModelWithClients(BaseModel):
    model_config = {"arbitrary_types_allowed": True}
    openai_api_key: str | None = "sk-platform"
    openai_api_base: str | None = None
    http_client: object | None = None
    http_async_client: object | None = None


def test_a_chat_model_on_the_office_key_reaches_its_endpoint_through_the_guard():
    credential = OrgLLMCredential(
        credential_id="c", provider="custom", base_url="https://models.office.example/v1", api_key="sk-office"
    )
    swapped = apply_org_credential(ChatModelWithClients(), credential)
    assert isinstance(swapped.http_client._transport, ReachTransport)
    assert isinstance(swapped.http_async_client._transport, AsyncReachTransport)
