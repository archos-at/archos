from __future__ import annotations

import pytest
from agent_testing.intake import JOB
from agent_testing.intake import NEEDS_BODY
from agent_testing.intake import validator
from agent_testing.intake import wire_errors

from agent.agents.intake.proposing import propose_building
from agent.agents.intake.session import IntakeSession
from agent.agents.intake.tool_inputs import HeldValue
from agent.agents.intake.tool_inputs import ProposeBuildingInput

NAME_QUOTE = "Haus B – Hofhaus: 3 Obergeschoße, Fluchtniveau 7,0 m"


@pytest.fixture
def session() -> IntakeSession:
    session = IntakeSession(job_id=JOB, organization_id="org-1")
    session.remember_needs(NEEDS_BODY)
    return session


@pytest.fixture
def pages_read(read_log):
    read_log.log("Baubeschreibung.pdf", 1, f"Haus A – Turm: 9 Obergeschoße, Fluchtniveau 25,0 m\n{NAME_QUOTE}")
    return read_log


def _proposal(*values: HeldValue, quote: str = NAME_QUOTE) -> ProposeBuildingInput:
    return ProposeBuildingInput(
        name="Haus B –  Hofhaus", file_name="Baubeschreibung.pdf", page=1, quote=quote, values=list(values)
    )


def _held(key: str, value, quote: str = NAME_QUOTE) -> HeldValue:
    return HeldValue(key=key, value=value, file_name="Baubeschreibung.pdf", page=1, quote=quote)


def _held_all(outcome: str = "proposed"):
    return lambda body: {
        "outcome": outcome,
        "proposalId": "proposal-0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c",
        "buildingId": None,
        "values": [{"key": value["key"], "outcome": "held"} for value in body["values"]],
    }


class TestProposingABuilding:
    async def test_sends_the_name_its_quote_and_the_buildings_values_keyed_without_a_building_id(
        self, signed_run, route, session, pages_read, intake_schema
    ):
        fake = route(propose=_held_all())

        text = await propose_building(session, _proposal(_held("storeys_above_ground", "3")))

        (body,) = fake.bodies("propose")
        assert not wire_errors(intake_schema, fake)
        assert [name for name, _ in fake.door] == ["project-intake-reading-propose"]
        assert body == {
            "op": "propose",
            "jobId": JOB,
            "name": "Haus B – Hofhaus",
            "evidence": {"fileName": "Baubeschreibung.pdf", "page": 1, "quote": NAME_QUOTE},
            "values": [
                {
                    "key": "storeys_above_ground",
                    "value": 3,
                    "evidence": {"fileName": "Baubeschreibung.pdf", "page": 1, "quote": NAME_QUOTE},
                }
            ],
        }
        lines = text.splitlines()
        assert lines[0].startswith("Haus B – Hofhaus: proposed") and "no building until then" in lines[0]
        assert "held with the proposal" in lines[1]
        assert session.outcomes["building_proposed"] == 1

    async def test_the_answer_validates_against_the_wire_contract(self, intake_schema):
        answer = _held_all()({"values": [{"key": "escape_level_m"}]})
        assert not list(validator(intake_schema, "InternalIntakeProposeResponse").iter_errors(answer))

    async def test_a_name_quote_nobody_read_sends_nothing(self, signed_run, route, session, pages_read):
        fake = route(propose=_held_all())

        text = await propose_building(session, _proposal(quote="Haus C – Werkstatt"))

        assert text.startswith("Not sent: the quote naming the building")
        assert fake.bodies("propose") == []

    async def test_a_building_the_project_has_says_which_building_takes_its_values(
        self, signed_run, route, session, pages_read, intake_schema
    ):
        answer = {"outcome": "refused", "reason": "exists", "proposalId": None, "buildingId": "bldg2", "values": []}
        assert not list(validator(intake_schema, "InternalIntakeProposeResponse").iter_errors(answer))
        route(propose=answer)

        text = await propose_building(session, _proposal(_held("escape_level_m", 7)))

        assert "already has this building (bldg2)" in text and "@bldg2" in text
        assert "not held" in text
        assert session.refusals["propose:exists"] == 1

    async def test_a_dismissed_building_is_not_proposed_again(self, signed_run, route, session, pages_read):
        refused = {"outcome": "refused", "reason": "dismissed", "proposalId": None, "buildingId": None, "values": []}
        route(propose=refused)

        text = await propose_building(session, _proposal())

        assert "a person dismissed this building" in text and "do not propose it again" in text
