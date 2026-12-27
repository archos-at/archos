from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "ci" / "dependabot_merge.py"


@pytest.fixture(scope="module")
def mod():
    spec = importlib.util.spec_from_file_location("dependabot_merge", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("update_type", ["version-update:semver-minor", "version-update:semver-patch"])
@pytest.mark.parametrize("directory", ["/", "/apps/workspace", "/apps/website"])
def test_minor_and_patch_updates_merge(mod, update_type, directory):
    assert mod.decide(update_type, directory)[0] is True


@pytest.mark.parametrize("update_type", ["version-update:semver-major", ""])
def test_a_major_or_an_unclassified_jump_waits_for_a_person(mod, update_type):
    merge, reason = mod.decide(update_type, "/apps/workspace")
    assert merge is False
    assert "person" in reason


@pytest.mark.parametrize("directory", ["/deploy/pulumi", "/deploy/pulumi/policy"])
def test_the_pulumi_program_waits_for_a_person_even_on_a_patch(mod, directory):
    assert mod.decide("version-update:semver-patch", directory)[0] is False


def test_a_directory_that_only_shares_the_prefix_is_not_held(mod):
    assert mod.decide("version-update:semver-patch", "/deploy/pulumi-tools")[0] is True


@pytest.mark.parametrize(
    ("update_type", "expected"),
    [("version-update:semver-major", "merge=false"), ("version-update:semver-minor", "merge=true")],
)
def test_the_cli_prints_the_lines_the_workflow_appends_to_its_outputs(update_type, expected):
    lines = run_cli(update_type, "/").splitlines()
    assert lines[:2] == [expected, "ask=false"]
    assert lines[2].startswith("reason=")


@pytest.mark.parametrize(
    ("update_type", "group", "expected"),
    [
        ("version-update:semver-major", "workspace-security", "ask=true"),
        ("version-update:semver-major", "dependabot/bun/apps/workspace/workspace-security-1f2e", "ask=true"),
        ("version-update:semver-major", "dependabot/bun/apps/cms/graphql-17.1.0", "ask=false"),
        ("version-update:semver-major", "workspace-to-read", "ask=false"),
        ("version-update:semver-major", "", "ask=false"),
        ("version-update:semver-patch", "workspace-security", "ask=false"),
    ],
)
def test_only_a_held_security_fix_is_worth_a_message(update_type, group, expected):
    assert run_cli(update_type, "/apps/workspace", "undici", group).splitlines()[1] == expected


def run_cli(*args: str, stdin: str | None = None) -> str:
    result = subprocess.run(
        [sys.executable, str(SCRIPT), *args], input=stdin, capture_output=True, text=True, check=True
    )
    return result.stdout


def status_rule(*checks: dict) -> dict:
    return {"type": "required_status_checks", "parameters": {"required_status_checks": list(checks)}}


ACTIONS = 15368


def test_ci_ok_from_github_actions_is_the_only_required_check_that_counts(mod):
    assert mod.ci_ok_required([status_rule({"context": "CI OK", "integration_id": ACTIONS})])
    assert not mod.ci_ok_required([])
    assert not mod.ci_ok_required([{"type": "pull_request", "parameters": {}}])
    assert not mod.ci_ok_required([status_rule({"context": "Conventional PR title", "integration_id": ACTIONS})])
    assert not mod.ci_ok_required([status_rule({"context": "CI OK"})])
    assert not mod.ci_ok_required([status_rule({"context": "CI OK", "integration_id": 1})])


def test_the_required_reviews_are_the_most_any_rule_asks(mod):
    rules = [
        {"type": "pull_request", "parameters": {"required_approving_review_count": 0}},
        {"type": "pull_request", "parameters": {"required_approving_review_count": 2}},
        status_rule({"context": "CI OK", "integration_id": ACTIONS}),
    ]
    assert mod.required_reviews(rules) == 2
    assert mod.required_reviews([]) == 0


def test_the_rules_cli_prints_shell_assignments_the_workflow_sources():
    rules = json.dumps([status_rule({"context": "CI OK", "integration_id": ACTIONS})])
    assert run_cli("rules", stdin=rules).splitlines() == ["ci_ok_required=true", "reviews=0"]
    assert run_cli("rules", stdin="[]").splitlines() == ["ci_ok_required=false", "reviews=0"]


@pytest.mark.parametrize("dependencies", ["deepagents", "langgraph, deepagents"])
def test_an_exactly_pinned_agent_runtime_waits_for_a_person_even_on_a_patch(mod, dependencies):
    merge, reason = mod.decide("version-update:semver-patch", "/", dependencies)
    assert merge is False
    assert "person" in reason


def test_dependabot_keeps_the_agent_runtime_out_of_what_merges_itself():
    config = yaml.safe_load((ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8"))
    uv = next(update for update in config["updates"] if update["package-ecosystem"] == "uv")
    assert "deepagents" not in [rule["dependency-name"] for rule in uv["ignore"]]
    assert "deepagents" in uv["groups"]["python-routine"]["exclude-patterns"]


UPDATES = yaml.safe_load((ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8"))["updates"]
EVERY_VERSION = {f"version-update:semver-{level}" for level in ("major", "minor", "patch")}


def directories(update: dict) -> list[str]:
    return update.get("directories") or [update["directory"]]


@pytest.mark.parametrize(
    "update", UPDATES, ids=lambda update: f"{update['package-ecosystem']} {directories(update)[0]}"
)
def test_no_version_update_comes_as_a_pull_request_of_its_own(update):
    groups = [group for group in update["groups"].values() if group["applies-to"] == "version-updates"]
    assert groups[-1] == {"applies-to": "version-updates", "patterns": ["*"]}
    assert update["open-pull-requests-limit"] == 2
    assert update["schedule"]["interval"] == (
        "quarterly" if update["package-ecosystem"] == "github-actions" else "monthly"
    )


def test_every_security_group_is_named_as_the_policy_reads_it():
    for update in UPDATES:
        security = [name for name, group in update["groups"].items() if group["applies-to"] == "security-updates"]
        assert security and all(name.endswith("-security") for name in security), directories(update)


def test_a_package_we_patch_ourselves_stays_out_of_the_groups():
    for update in UPDATES:
        for directory in directories(update):
            manifest = ROOT / directory.strip("/") / "package.json"
            if update["package-ecosystem"] != "bun" or not manifest.exists():
                continue
            patched = json.loads(manifest.read_text(encoding="utf-8")).get("patchedDependencies", {})
            held = {
                rule["dependency-name"]
                for rule in update["ignore"]
                if EVERY_VERSION <= set(rule.get("update-types", []))
            }
            assert {name.rsplit("@", 1)[0] for name in patched} <= held, directory
