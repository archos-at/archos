from __future__ import annotations

import logging
import time

import pytest

from agent.common import files_grant
from agent.common.bff_http import BffNotConfiguredError
from agent.common.bff_http import BffRefusedError
from agent.common.bff_http import BffUnreachableError

ORGANISATION = "org_granted"


@pytest.fixture(autouse=True)
def _fresh(monkeypatch: pytest.MonkeyPatch) -> None:
    files_grant.forget_grants()
    monkeypatch.delenv(files_grant.ACTOR_ENV, raising=False)


def _granting(monkeypatch: pytest.MonkeyPatch, answer: object) -> list[dict[str, str]]:
    asked: list[dict[str, str]] = []

    def get_json(path: str, *, timeout: float, query: dict[str, str], token_env: str) -> object:
        assert (path, token_env) == (files_grant.GRANT_PATH, "FILES_GRANT_TOKEN")
        asked.append(query)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(files_grant.bff_http, "get_json", get_json)
    return asked


def test_a_run_asks_the_bff_once_for_a_grant_bound_to_its_deadline(monkeypatch: pytest.MonkeyPatch) -> None:
    deadline = time.time() + 2700
    asked = _granting(monkeypatch, {"token": "granted", "expiresAt": deadline})

    with files_grant.run_until(deadline):
        assert files_grant.granted(ORGANISATION) == "granted"
        assert files_grant.granted(ORGANISATION) == "granted"

    assert asked == [{"organizationId": ORGANISATION, "actor": "agent", "until": str(int(deadline))}]


def test_a_call_outside_a_run_asks_for_the_short_grant(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _granting(monkeypatch, {"token": "granted", "expiresAt": time.time() + 300})

    assert files_grant.granted(ORGANISATION) == "granted"

    assert asked == [{"organizationId": ORGANISATION, "actor": "agent"}]


def test_a_backfill_asks_as_maintenance(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _granting(monkeypatch, {"token": "granted", "expiresAt": time.time() + 300})
    monkeypatch.setenv(files_grant.ACTOR_ENV, "maintenance")

    files_grant.granted(ORGANISATION)

    assert asked == [{"organizationId": ORGANISATION, "actor": "maintenance"}]


def test_a_grant_that_has_ended_is_asked_for_again(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _granting(monkeypatch, {"token": "granted", "expiresAt": time.time()})

    files_grant.granted(ORGANISATION)
    files_grant.granted(ORGANISATION)

    assert len(asked) == 2


def test_a_short_grant_is_kept_for_the_first_half_of_its_life(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _granting(monkeypatch, {"token": "granted", "expiresAt": time.time() + 20})

    files_grant.granted(ORGANISATION)
    files_grant.granted(ORGANISATION)

    assert len(asked) == 1


@pytest.mark.parametrize("left", [20, -5])
def test_a_run_forwards_its_deadline_however_near(monkeypatch: pytest.MonkeyPatch, left: int) -> None:
    deadline = time.time() + left
    asked = _granting(monkeypatch, BffRefusedError("refused", status=400, body={}))

    with files_grant.run_until(deadline):
        files_grant.granted(ORGANISATION)

    assert asked[0]["until"] == str(int(deadline))


def test_a_dropped_grant_is_asked_for_again(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _granting(monkeypatch, {"token": "granted", "expiresAt": time.time() + 300})

    files_grant.granted(ORGANISATION)
    files_grant.forget(ORGANISATION)
    files_grant.granted(ORGANISATION)

    assert len(asked) == 2


def test_a_refusal_is_remembered_and_logged_without_naming_a_credential(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    asked = _granting(monkeypatch, BffRefusedError("refused", status=404, body={}))

    with caplog.at_level(logging.WARNING, logger=files_grant.__name__):
        assert files_grant.granted(ORGANISATION) is None
        assert files_grant.granted(ORGANISATION) is None

    assert len(asked) == 1
    (logged,) = caplog.records
    assert ORGANISATION in logged.getMessage()
    assert "token" not in logged.getMessage()


def test_a_bff_that_gave_no_answer_is_asked_again_for_the_next_file(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _granting(monkeypatch, BffUnreachableError("no answer"))

    assert files_grant.granted(ORGANISATION) is None
    assert files_grant.granted(ORGANISATION) is None

    assert len(asked) == 2


@pytest.mark.parametrize(
    "answer",
    [BffNotConfiguredError("INTERNAL_API_TOKEN is not configured"), {"token": "", "expiresAt": 1}, ["granted"]],
)
def test_no_usable_answer_grants_nothing(monkeypatch: pytest.MonkeyPatch, answer: object) -> None:
    _granting(monkeypatch, answer)

    assert files_grant.granted(ORGANISATION) is None
