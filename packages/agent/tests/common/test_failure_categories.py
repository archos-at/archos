import json

import pytest

from agent.common.failure_categories import credits_in_flight
from agent.common.failure_categories import failure_category


class ReadTimeout(Exception):
    pass


class TimeoutException(ReadTimeout):  # httpx's base sits above the concrete class
    pass


class APIConnectionError(Exception):
    pass


class RateLimitError(Exception):
    pass


class _StatusError(Exception):
    def __init__(self, status_code: int):
        super().__init__(f"Error code: {status_code}")
        self.status_code = status_code


class _Response:
    def __init__(self, status_code: int):
        self.status_code = status_code


class HTTPStatusError(Exception):
    def __init__(self, status_code: int):
        super().__init__("upstream refused")
        self.response = _Response(status_code)


@pytest.mark.parametrize(
    "exc",
    [
        TimeoutError("read timed out"),
        ConnectionResetError("connection reset by peer"),
        TimeoutException(""),
        APIConnectionError("Connection error."),
        RateLimitError("slow down"),
        _StatusError(408),
        _StatusError(409),
        _StatusError(425),
        _StatusError(429),
        _StatusError(503),
        HTTPStatusError(502),
        RuntimeError("Connection reset by peer"),
        RuntimeError("Bad Gateway"),
        RuntimeError("Error code: 503"),
        RuntimeError("Too many requests"),
        RuntimeError("the call timed out"),
    ],
    ids=str,
)
def test_a_failure_of_the_moment_is_transient(exc):
    assert failure_category(exc) == "transient"


@pytest.mark.parametrize("status", [400, 402, 413, 422])
def test_a_request_the_upstream_rejects_is_deterministic(status):
    assert failure_category(_StatusError(status)) == "deterministic"


@pytest.mark.parametrize("status", [401, 403, 404])
def test_a_missing_key_model_or_endpoint_is_configuration(status):
    assert failure_category(_StatusError(status)) == "configuration"
    assert failure_category(HTTPStatusError(status)) == "configuration"


class _NoAllowedProvider(_StatusError):
    def __init__(self, status_code: int):
        super().__init__(status_code)
        self.args = (f"Error code: {status_code} - No allowed providers are available for the selected model.",)


@pytest.mark.parametrize("status", [404, 503])
def test_no_allowed_eu_endpoint_now_is_transient(status):
    assert failure_category(_NoAllowedProvider(status)) == "transient"
    assert failure_category(RuntimeError("Error code: 404 - No allowed providers are available")) == "transient"


def test_a_model_without_a_zdr_endpoint_stays_configuration():
    error = _StatusError(404)
    error.args = ("Error code: 404 - No endpoints found matching your data policy",)
    assert failure_category(error) == "configuration"


def test_an_upstream_answer_that_fails_its_model_is_unknown():
    from pydantic import BaseModel
    from pydantic import ValidationError

    class _Answer(BaseModel):
        data: list[float]

    with pytest.raises(ValidationError) as caught:
        _Answer.model_validate({"data": "not a list"})
    assert failure_category(caught.value) == "unknown"


@pytest.mark.parametrize(
    "exc",
    [json.JSONDecodeError("Expecting value", "<html>", 0), RuntimeError("something odd"), RuntimeError()],
    ids=["garbled-answer", "odd", "empty"],
)
def test_what_nothing_recognises_is_unknown(exc):
    assert failure_category(exc) == "unknown"


class _PaymentRequired(Exception):
    def __init__(self, message: str):
        super().__init__(f"Error code: 402 - {{'error': {{'message': '{message}', 'code': 402}}}}")
        self.status_code = 402


_IN_FLIGHT = "Request would exceed your available credits given your current in-flight requests"


def test_a_402_for_credits_held_by_requests_in_flight_is_capacity():
    refused = _PaymentRequired(_IN_FLIGHT)
    assert failure_category(refused) == "transient"
    assert credits_in_flight(refused)

    wrapped = RuntimeError("the model call failed")
    wrapped.__cause__ = refused
    assert credits_in_flight(wrapped)


@pytest.mark.parametrize("message", ["Insufficient credits", "This request requires more credits"])
def test_a_402_for_an_account_out_of_credits_stays_refused(message):
    refused = _PaymentRequired(message)
    assert failure_category(refused) == "deterministic"
    assert not credits_in_flight(refused)
