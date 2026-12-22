from datetime import UTC, datetime, timedelta
from email.utils import format_datetime

import pytest

from cad_connector.wire import Call
from cad_connector.workspace import NotSecure, _seconds_left, backoff_seconds, workspace_origin


@pytest.mark.parametrize(
    ("given", "origin"),
    [
        ("https://App.Example.com/projects?x=1", "https://app.example.com"),
        ("app.example.com", "https://app.example.com"),
        ("http://localhost:3000", "http://localhost:3000"),
        ("http://127.0.0.1:3000/", "http://127.0.0.1:3000"),
    ],
)
def test_an_address_becomes_its_origin(given, origin):
    assert workspace_origin(given) == origin


@pytest.mark.parametrize(
    "given",
    [
        "http://app.example.com",
        "ftp://app.example.com",
        "https://",
        "https://me:secret@app.example.com",
        "http://localhost.example.com",
    ],
)
def test_an_address_that_is_not_secure_is_refused(given):
    with pytest.raises(NotSecure):
        workspace_origin(given)


def test_a_deadline_is_measured_with_the_workspace_s_clock():
    there = datetime(2030, 1, 1, tzinfo=UTC)
    call = Call(id="1", instance_id="2", kind="overview", input={}, deadline_at=there + timedelta(seconds=40))
    assert _seconds_left(call, format_datetime(there, usegmt=True)) == 40


def test_the_backoff_grows_with_jitter_and_stays_under_a_minute():
    assert backoff_seconds(1, 0.0) == 1
    assert backoff_seconds(1, 1.0) == 2
    assert (backoff_seconds(50, 0.0), backoff_seconds(50, 1.0)) == (5, 10)
