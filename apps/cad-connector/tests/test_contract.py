from typing import Literal, get_args

import pytest

from cad_connector import state_wire, wire, workspace
from cad_connector.addon_pipe import ConfirmLine, FromAddon, StatusLine
from cad_connector.calls import KINDS
from cad_connector.enrolment import SignInReason
from cad_connector.session import State
from contract import CONNECTOR, PIPE, REPOSITORY

EXAMPLES = {
    "enrollRequest": wire.EnrollRequest,
    "enrollResponse": wire.EnrollResponse,
    "syncRequest": wire.SyncRequest,
    "syncResponse": wire.SyncResponse,
    "resultCompleted": wire.Completed,
    "resultFailed": wire.Failed,
    "stateMissing": state_wire.PiecesWanted,
    "statePieces": state_wire.Pieces,
    "state": state_wire.ModelState,
    "stateAnswer": state_wire.StateAnswer,
    "reportRequest": wire.ReportRequest,
}
STAND_INS = {"basis": "0" * 64}


def flat_literal(words: object) -> list[str]:
    return [word for one in get_args(words) for word in (flat_literal(one) if get_args(one) else [one])]


def test_every_example_is_known():
    assert CONNECTOR["examples"].keys() == EXAMPLES.keys()


@pytest.mark.parametrize("name", EXAMPLES)
def test_an_example_parses_and_is_written_back_the_same(name):
    example = CONNECTOR["examples"][name]
    parsed = EXAMPLES[name].model_validate(example)
    assert (
        parsed.model_dump(by_alias=True, mode="json", exclude_defaults=name == "stateAnswer").keys() == example.keys()
    )
    if name != "syncResponse":
        assert parsed.model_dump(by_alias=True, mode="json", exclude_defaults=name == "stateAnswer") == example


def test_both_sides_count_the_same_hash_over_a_state():
    state, pieces = CONNECTOR["examples"]["state"], CONNECTOR["examples"]["statePieces"]["pieces"]
    assert [state_wire.hash_of(one) for one in pieces] == CONNECTOR["examples"]["stateMissing"]["hashes"]
    assert (
        state_wire.state_hash(state["frame"], state["elements"])
        == (CONNECTOR["examples"]["stateAnswer"]["contentHash"])
    )


def test_the_sync_names_only_input_fields_this_connector_reads():
    sent = wire.SyncRequest(
        connector_version="0.1.0", busy=False, working_on=[], wait_seconds=0, instances=[], problems=[]
    ).model_dump(by_alias=True)
    named = [*wire.ACCEPTED_INPUT_FIELDS, *wire.ACCEPTED_ANSWER_FIELDS]
    assert sent["accepts"] == named == CONNECTOR["examples"]["syncRequest"]["accepts"]
    for accepted in wire.ACCEPTED_INPUT_FIELDS:
        kind, field = accepted.split(".")
        assert field in {info.alias for info in KINDS[kind][0].model_fields.values()}
    answered = {info.alias or name for name, info in wire.SyncResponse.model_fields.items()}
    assert set(wire.ACCEPTED_ANSWER_FIELDS) <= answered


def test_the_update_words_are_the_contract_s():
    updates = CONNECTOR["updates"]
    assert list(get_args(wire.UpdatePart)) == updates["parts"]
    assert list(get_args(wire.UpdateOutcomeKind)) == updates["outcomes"]
    assert list(get_args(wire.MachineUpdates)) == updates["machineUpdates"]
    assert updates["mostPerSync"] == wire.MOST_OUTCOMES_A_SYNC
    assert updates["reasonPattern"] == wire.UPDATE_REASON
    assert flat_literal(wire.ConnectorReason) == updates["connectorReasons"]


def test_the_kinds_are_the_contract_s():
    assert KINDS.keys() == CONNECTOR["kinds"].keys() == set(get_args(wire.Kind))


@pytest.mark.parametrize("kind", CONNECTOR["kinds"])
def test_the_example_input_of_a_kind_parses(kind):
    KINDS[kind][0].model_validate({**CONNECTOR["kinds"][kind]["input"]})


def test_the_answer_to_an_apply_is_the_contract_s():
    result = CONNECTOR["kinds"]["apply"]["result"]
    assert wire.Applied.model_validate(result).model_dump(by_alias=True) == result


def test_what_a_step_reaches_is_told_as_in_the_contract():
    rehearse = CONNECTOR["kinds"]["rehearse"]
    (told,) = rehearse["result"]["unrehearsed"]
    assert wire.Unrehearsed.model_validate(told).model_dump(by_alias=True) == told
    assert set(get_args(wire.Reach)) == rehearse["reaches"].keys()


def test_the_answer_to_an_undo_is_the_contract_s():
    undo = CONNECTOR["kinds"]["undo"]
    assert wire.TakenBack.model_validate(undo["result"]).model_dump(by_alias=True) == undo["result"]
    assert wire.TakenBack.model_fields["why"].annotation == Literal[tuple(undo["why"])] | None


def test_limits_codes_and_paths_are_the_contract_s():
    limits, endpoints = CONNECTOR["limits"], CONNECTOR["endpoints"]
    assert CONNECTOR["protocol"] == wire.PROTOCOL
    assert limits["waitSeconds"] == wire.WAIT_SECONDS
    assert limits["resultBytes"] == wire.RESULT_BYTES
    assert (limits["rows"], limits["steps"], limits["propertyValues"]) == (wire.ROWS, wire.STEPS, wire.PROPERTY_VALUES)
    assert set(CONNECTOR["errorCodes"]) == set(get_args(wire.ErrorCode))
    assert CONNECTOR["changedValues"] == list(get_args(wire.Changed))
    assert CONNECTOR["kinds"]["elements"]["operators"] == list(get_args(wire.Operator))
    assert endpoints["enroll"]["path"] == endpoints["leave"]["path"] == workspace.ENROLL_PATH
    assert endpoints["sync"]["path"] == workspace.SYNC_PATH
    assert endpoints["report"]["path"] == workspace.REPORT_PATH
    for part in ("result", "file"):
        assert endpoints[part]["path"].replace("{callId}", "7") == workspace.CALL_PATH.format("7", part)


@pytest.mark.parametrize("message", PIPE["toConnector"].values(), ids=PIPE["toConnector"])
def test_the_add_on_s_lines_parse(message):
    assert FromAddon.validate_python(message).type == message["type"]


def test_the_lines_to_the_add_on_are_the_contract_s():
    lines = PIPE["toAddon"]
    assert StatusLine.model_validate(lines["status"]).model_dump(by_alias=True) == lines["status"]
    assert ConfirmLine.model_validate(lines["confirm"]).model_dump(by_alias=True) == lines["confirm"]
    assert PIPE["states"] == list(get_args(State))
    assert PIPE["reasons"]["signIn"]["values"] == list(get_args(SignInReason))


def test_the_bundled_identity_is_the_brand_s():
    source = REPOSITORY / "packages" / "brand" / "identity.json"
    copy = REPOSITORY / "apps" / "cad-connector" / "src" / "cad_connector" / "identity.json"
    assert copy.read_bytes() == source.read_bytes(), f"Copy {source} over {copy}."
