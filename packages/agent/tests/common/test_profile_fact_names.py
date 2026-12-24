from __future__ import annotations

import re

import pytest

from agent.agents.intake.tool_inputs import HeldValue
from agent.cards.card_examples import CARD_EXAMPLES
from agent.cards.catalog import shape_hint_for
from agent.cards.formula_card import UValueFormula
from agent.cards.model_cards import REFUSED_SHAPE
from agent.cards.model_cards import validate_model_card
from agent.common.law_gate import JURISDICTION_GROUNDING
from agent.profile_fact_names import fact_key_refusal
from agent.profile_fact_names import profile_fact
from agent.profile_fact_names import profile_fact_names
from agent.profile_fact_names import render_profile_fact_names

NAMES = profile_fact_names()

NAMES_THE_AGENT_WAS_SHOWN = (
    "main_use",
    "existing_or_new",
    "land_designation",
    "safety_category",
    "existing_age",
    "bed_count",
    "unit_count",
    "plot_boundary",
    "building_line",
    "protection_zone",
    "deviating_development_plan",
    "high_rise_details",
)


def _card(*patch: dict) -> dict:
    return {
        "type": "project_profile_patch",
        "title": "Projektkontext",
        "rationale": "Aus dem Gespräch.",
        "patch": list(patch),
    }


def test_the_list_holds_the_facts_the_card_feeds_and_the_class_it_derives():
    assert profile_fact("escape_level_m").scope == "building"
    assert profile_fact("dwelling_units").uses == ("residential",)
    assert "escape_level_m" in profile_fact("building_class").derived_from


@pytest.mark.parametrize("fact", NAMES.facts, ids=lambda fact: fact.key)
def test_every_fact_is_taken_under_the_key_the_workspace_reads_it_by(fact):
    assert fact_key_refusal(fact.key) is None


@pytest.mark.parametrize("fact", [fact for fact in NAMES.facts if fact.scope != "project"], ids=lambda fact: fact.name)
def test_a_fact_of_a_building_use_or_procedure_without_it_is_refused_with_the_key_to_write(fact):
    refusal = fact_key_refusal(fact.name)
    assert refusal is not None
    assert fact.key in refusal


def test_a_use_a_fact_is_not_asked_for_and_a_building_that_is_none_are_refused():
    assert fact_key_refusal("dwelling_units@bldg1@office") is not None
    assert fact_key_refusal("escape_level_m@bldg0") is not None
    assert fact_key_refusal("escape_level_m@bldg1@residential") is not None
    assert fact_key_refusal("filed_on@p2") is not None
    assert fact_key_refusal("country@bldg1") is not None


@pytest.mark.parametrize("name", NAMES_THE_AGENT_WAS_SHOWN)
def test_a_name_the_workspace_never_read_is_refused(name):
    assert fact_key_refusal(name) is not None
    assert fact_key_refusal(f"{name}@bldg1") is not None
    assert name not in {fact.name for fact in NAMES.facts}


def test_an_old_name_a_stored_profile_holds_is_still_taken_as_the_new_one():
    assert fact_key_refusal("fluchtniveau_m@bw1") is None
    assert fact_key_refusal("bundesland") is None
    assert fact_key_refusal("wohneinheiten@bw2@wohnen") is None


def test_the_card_names_every_fact_and_the_form_it_takes():
    rendered = render_profile_fact_names()
    for fact in NAMES.facts:
        assert re.search(rf"\b{fact.name}\b", rendered), fact.name
    assert "@bldgN@<use>" in rendered
    assert rendered in shape_hint_for("project_profile_patch")


def test_the_card_refuses_a_fact_the_workspace_does_not_read_and_the_repair_gets_the_list():
    card, refusal = validate_model_card(_card({"op": "add", "path": "/facts/main_use", "value": "residential"}))
    assert card is None
    assert refusal is not None and refusal.kind == REFUSED_SHAPE
    assert "main_use" in refusal.detail
    assert "escape_level_m" in refusal.for_repair()

    card, refusal = validate_model_card(_card({"op": "add", "path": "/assumptions/escape_level_m", "value": 25}))
    assert card is None and refusal is not None
    assert "escape_level_m@bldg1" in refusal.detail


def test_the_card_takes_the_facts_the_workspace_reads_and_may_clear_an_old_one():
    card, refusal = validate_model_card(
        _card(
            {"op": "add", "path": "/facts/escape_level_m@bldg1", "value": 25},
            {"op": "add", "path": "/facts/uses@bldg1", "value": ["residential"]},
            {"op": "add", "path": "/facts/dwelling_units@bldg1@residential/value", "value": 6},
            {"op": "remove", "path": "/facts/main_use"},
            {"op": "add", "path": "/unknowns/-", "value": "elevator@bldg1"},
        )
    )
    assert refusal is None and card is not None


def test_the_worked_example_proposes_facts_the_workspace_reads():
    card, refusal = validate_model_card(CARD_EXAMPLES["project_profile_patch"])
    assert refusal is None and card is not None


def test_the_names_the_agent_is_told_in_prose_are_the_workspace_names():
    wizard_line = JURISDICTION_GROUNDING.split("Wizard facts", 1)[1].split("\n- ", 1)[0]
    named = {name.strip() for bold in re.findall(r"\*\*([^*]+)\*\*", wizard_line) for name in bold.split("/")}
    held_examples = (HeldValue.model_fields["key"].description or "").split(":", 1)[1]
    held = re.findall(r"\b[a-z]+(?:_[a-z0-9]+)+\b", held_examples)
    measure = UValueFormula.model_fields["measure"].description or ""
    for name in named | {name.split("@")[0] for name in held}:
        assert profile_fact(name), name
    assert "construction_status@bldgN" in measure and "major_renovation@bldgN" in measure


def test_a_fact_only_the_address_register_writes_is_sent_to_the_call_that_sets_the_site():
    assert {"municipality", "site_territory"} <= set(NAMES.site.register)
    for name in NAMES.site.register:
        refusal = fact_key_refusal(name) or ""
        assert "address register" in refusal and NAMES.site.set_by in refusal


def test_the_card_refuses_a_value_the_workspace_refuses_and_names_the_values_it_takes():
    card, refusal = validate_model_card(_card({"op": "add", "path": "/facts/federal_state", "value": "Wien"}))
    assert card is None and refusal is not None
    assert "vienna" in refusal.detail and '"Wien"' in refusal.detail

    card, refusal = validate_model_card(_card({"op": "add", "path": "/facts/escape_level_m@bldg1", "value": "25 m"}))
    assert card is None and refusal is not None and "escape_level_m takes number" in refusal.detail

    card, refusal = validate_model_card(
        _card(
            {"op": "add", "path": "/facts/country", "value": "at"},
            {"op": "add", "path": "/facts/federal_state", "value": "vienna"},
        )
    )
    assert refusal is None and card is not None
