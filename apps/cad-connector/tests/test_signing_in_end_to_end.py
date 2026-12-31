import json

import pytest

from cad_connector.connector import shown_status
from cad_connector.session import Status
from fake_workspace import CODE, OFFICE, PERSON
from running_connector import RunningConnector

pytestmark = pytest.mark.e2e


@pytest.fixture
def connector(tmp_path, workspace):
    running = RunningConnector(tmp_path, workspace)
    yield running
    running.stop()


def asks_again(connector, workspace, code: str) -> None:
    workspace.codes.add(code)
    connector.say(type="enroll", code=code)
    connector.hears(lambda line: line["type"] == "confirm")


def test_a_no_to_another_sign_in_keeps_the_connection_there_is(connector, workspace):
    connector.enroll()
    asks_again(connector, workspace, "second")
    connector.say(type="confirmed", yes=False)
    assert connector.hears(lambda line: line["type"] == "status")["state"] == "connected"
    assert len(workspace.tokens) == 1


def test_a_refused_code_keeps_the_connection_there_is(connector):
    connector.enroll()
    connector.say(type="enroll", code="used up")
    line = connector.reaches("connected")
    assert (line["organizationName"], line["reason"]) == (OFFICE, "code_refused")


def test_signing_in_again_as_the_same_person_ends_connected(connector, workspace):
    connector.enroll()
    asks_again(connector, workspace, "second")
    connector.say(type="confirmed", yes=True)
    assert connector.reaches("connected")["personName"] == PERSON
    assert len(workspace.tokens) == 1


def test_a_code_that_does_not_work_says_so(connector):
    connector.reaches("not-connected")
    connector.say(type="enroll", code="used up")
    assert connector.reaches("not-connected")["reason"] == "code_refused"


@pytest.mark.parametrize("status", [503, 429])
def test_a_workspace_that_is_away_is_not_a_used_up_code(connector, workspace, status):
    connector.reaches("not-connected")
    workspace.refusals = [("/enroll", status)]
    connector.say(type="enroll", code=CODE)
    assert connector.reaches("not-connected")["reason"] == "sign_in_unreachable"


@pytest.mark.parametrize("answer", ["<html>Sign in to the guest network</html>", '{"token": "t", "personName": null}'])
def test_an_answer_it_cannot_read_does_not_end_the_connector(connector, workspace, answer):
    connector.reaches("not-connected")
    workspace.enroll_answer = answer
    connector.say(type="enroll", code=CODE)
    assert connector.reaches("not-connected")["reason"] == "sign_in_unreachable"
    assert connector.process.poll() is None
    workspace.enroll_answer = None
    asks_again(connector, workspace, "second")
    connector.say(type="confirmed", yes=True)
    connector.reaches("connected")


def test_a_no_in_a_second_archicad_keeps_the_connection_of_the_first(office, workspace, tmp_path):
    second = RunningConnector(tmp_path, workspace)
    try:
        second.reaches("connected")
        for number, yes in enumerate((False, True)):
            asks_again(second, workspace, f"again-{number}")
            second.say(type="confirmed", yes=yes)
            assert second.reaches("connected")["personName"] == PERSON
    finally:
        second.stop()


def test_a_status_of_a_later_connector_is_read_by_an_earlier_one(tmp_path):
    path = tmp_path / "status.json"
    path.write_text(json.dumps({"state": "connected", "person_name": PERSON, "said_since": "later"}), encoding="utf-8")
    assert shown_status(path) == Status("connected", person_name=PERSON)
