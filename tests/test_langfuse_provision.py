from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from agent.observability.langfuse_catalog import JUDGES
from agent.observability.langfuse_catalog import QUEUES
from agent.observability.langfuse_catalog import golden_dataset_items
from agent.observability.langfuse_catalog import judge_rules
from agent.observability.langfuse_scores import SCORE_DEFINITIONS

REPO_ROOT = Path(__file__).resolve().parents[1]


def _load(name: str, relative: str):
    spec = importlib.util.spec_from_file_location(name, REPO_ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


provision = _load("langfuse_provision", "scripts/langfuse-sync/provision.py")
DEFINED = {definition.name: definition for definition in SCORE_DEFINITIONS}


def _config(definition, **overrides):
    fields = {
        "id": f"id-{definition.name}",
        "name": definition.name,
        "data_type": definition.data_type,
        "categories": [SimpleNamespace(label=label) for label in definition.categories],
        "is_archived": False,
    }
    fields.update(overrides)
    return SimpleNamespace(**fields)


def _state(**overrides):
    state = {
        "score_configs": [],
        "queues": [],
        "evaluators": [],
        "rules": [],
        "llm_connections": 1,
        "dataset": False,
        "dataset_items": [],
    }
    state.update(overrides)
    return state


def _evaluator(judge, **overrides):
    output = provision._output_definition(DEFINED[judge.name])
    fields = {
        "id": f"id-{judge.name}",
        "name": judge.name,
        "prompt": [SimpleNamespace(role="user", content=judge.prompt)],
        "variable_mapping": provision._variable_mapping(judge),
        "output_definition": output,
    }
    fields.update(overrides)
    return SimpleNamespace(**fields)


def _rule(rule, **overrides):
    fields = {
        "name": rule.name,
        "sampling": rule.sampling,
        "filter": [SimpleNamespace(**condition) for condition in rule.filter],
        "evaluator_assignments": [SimpleNamespace(evaluator_id=f"id-{judge}") for judge in rule.judge_names],
    }
    fields.update(overrides)
    return SimpleNamespace(**fields)


def _older_filters():
    return [
        (rule, [SimpleNamespace(**condition) for condition in rule.filter if condition["operator"] != "none of"])
        for rule in judge_rules(False)
    ]


def _provisioned(**overrides):
    queues = [
        SimpleNamespace(name=queue.name, score_config_ids=[f"id-{score}" for score in queue.score_names])
        for queue in QUEUES
    ]
    state = _state(
        score_configs=[_config(definition) for definition in SCORE_DEFINITIONS],
        queues=queues,
        evaluators=[_evaluator(judge) for judge in JUDGES],
        rules=[_rule(rule) for rule in judge_rules(False)],
        dataset=True,
        dataset_items=[SimpleNamespace(**item) for item in golden_dataset_items(REPO_ROOT)],
    )
    state.update(overrides)
    return state


class TestPlan:
    def test_an_empty_project_gets_everything(self):
        plan = provision.plan_against(_state())

        assert [definition.name for definition in plan.score_configs] == list(DEFINED)
        assert plan.queues == [queue.name for queue in QUEUES]
        assert plan.judges == [judge.name for judge in JUDGES]
        assert plan.rules == [rule.name for rule in judge_rules(False)]
        assert plan.dataset
        assert len(plan.dataset_items) == len(golden_dataset_items(REPO_ROOT))

    def test_a_provisioned_project_is_left_alone(self):
        plan = provision.plan_against(_provisioned())

        assert plan.is_empty()
        assert not plan.drift
        assert provision.render(plan).startswith("Nothing to change")

    @pytest.mark.parametrize(
        ("changed", "named"),
        [
            (
                {"evaluators": [_evaluator(judge, prompt=[SimpleNamespace(content="old")]) for judge in JUDGES]},
                "prompt",
            ),
            ({"evaluators": [_evaluator(judge, variable_mapping=[]) for judge in JUDGES]}, "variables"),
            ({"rules": [_rule(rule, filter=rule_filter) for rule, rule_filter in _older_filters()]}, "filter"),
            ({"rules": [_rule(rule, sampling=1.0) for rule in judge_rules(False)]}, "sampling"),
            ({"rules": [_rule(rule, evaluator_assignments=[]) for rule in judge_rules(False)]}, "judges"),
            ({"queues": [SimpleNamespace(name=queue.name, score_config_ids=[]) for queue in QUEUES]}, "scores"),
            (
                {
                    "dataset_items": [
                        SimpleNamespace(**{**item, "expected_output": {"punkt": "1"}})
                        for item in golden_dataset_items(REPO_ROOT)
                    ]
                },
                "golden-questions",
            ),
        ],
    )
    def test_a_declaration_the_project_no_longer_matches_is_named(self, changed, named):
        plan = provision.plan_against(_provisioned(**changed))

        assert plan.is_empty()
        assert any(named in drift for drift in plan.drift), plan.drift
        assert "Nothing to change" not in provision.render(plan)

    def test_a_config_that_differs_is_drift_for_a_person_not_an_overwrite(self):
        reason = DEFINED["user-feedback-reason"]
        state = _state(score_configs=[_config(reason, categories=[SimpleNamespace(label="inaccurate")])])

        plan = provision.plan_against(state)

        assert reason not in plan.score_configs
        assert any("user-feedback-reason" in drift for drift in plan.drift)

    def test_judges_without_a_model_say_so(self):
        plan = provision.plan_against(_state(llm_connections=0))

        assert any("LLM connection" in note for note in plan.notes)


class TestCatalog:
    def test_queue_scores_are_reviewer_scores(self):
        for queue in QUEUES:
            assert {DEFINED[name].writer for name in queue.score_names} == {"annotation"}

    def test_every_judge_writes_a_defined_judge_score(self):
        for judge in JUDGES:
            assert DEFINED[judge.name].writer == "judge"

    def test_every_judge_variable_appears_in_its_prompt(self):
        for judge in JUDGES:
            for variable in judge.variables:
                assert f"{{{{{variable}}}}}" in judge.prompt, (judge.name, variable)

    def test_rules_are_written_in_filters_langfuse_accepts(self):
        from langfuse.api.evaluation_commons.types.evaluation_rule_filter import EvaluationRuleFilter
        from pydantic import TypeAdapter

        for rule in judge_rules(False) + judge_rules(True):
            for condition in rule.filter:
                TypeAdapter(EvaluationRuleFilter).validate_python(condition)

    def test_judge_outputs_build(self):
        for judge in JUDGES:
            provision._output_definition(DEFINED[judge.name])
            provision._variable_mapping(judge)

    def test_golden_items_have_stable_unique_ids(self):
        items = golden_dataset_items(REPO_ROOT)

        assert len({item["id"] for item in items}) == len(items)
        assert all(item["input"]["text"] for item in items)


def test_the_rule_provisioned_follows_the_cell_it_runs_in(monkeypatch):
    from agent.common import residency

    condition = {
        "type": "arrayOptions",
        "column": "tags",
        "operator": "any of",
        "value": [residency.QUALITY_EVALUATION_TAG],
    }
    monkeypatch.delenv(residency.RESIDENCY_CELL_ENV, raising=False)
    assert condition not in provision._rules()[0].filter
    monkeypatch.setenv(residency.RESIDENCY_CELL_ENV, "eu-at-1")
    assert condition in provision._rules()[0].filter
