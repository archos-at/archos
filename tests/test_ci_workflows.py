from __future__ import annotations

import fnmatch
import json
import os
import re
import subprocess
import sys
from collections.abc import Iterable
from pathlib import Path

import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ci"))

import ci_depth  # noqa: E402
import passed_tiers  # noqa: E402
from repo_files import repo_files  # noqa: E402

WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"


def load(name: str) -> dict:
    data = yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))
    if True in data:
        data["on"] = data.pop(True)
    return data


class Ctx(dict):
    def __getattr__(self, key):
        value = self.get(key, {})
        return Ctx(value) if isinstance(value, dict) else value

    __getitem__ = __getattr__


class Vars(dict):
    def __getattr__(self, key):
        return self.get(key, "")


def evaluate(expression: str, **context) -> object:
    text = " ".join(str(expression).split())
    if text.startswith("${{"):
        text = text[3:-2]
    text = text.replace("&&", " and ").replace("||", " or ")
    text = re.sub(r"!(?!=)", " not ", text)
    text = re.sub(r"\.(\w+(?:-\w+)+)", r"['\1']", text)
    text = text.replace("needs.*.result", "[job.result for job in needs.values()]")
    text = re.sub(r"([\w.]+)\.labels\.\*\.name", r"[label['name'] for label in \1.labels]", text)
    text = re.sub(r"fromJSON\(([\w.]+)\)\.\*\.(\w+)", r"[item['\2'] for item in fromJSON(\1)]", text)
    names = {key: Ctx(value) if isinstance(value, dict) else value for key, value in context.items()}
    names["vars"] = Vars(context.get("vars", {}))
    names["inputs"] = Vars(context.get("inputs", {}))
    names["runner"] = Ctx(context.get("runner", {}))
    names |= {
        "always": lambda: True,
        "cancelled": lambda: False,
        "success": lambda: True,
        "contains": lambda haystack, needle: needle in haystack,
        "startsWith": lambda text, prefix: text.startswith(prefix),
        "fromJSON": json.loads,
    }
    return eval(text, {"__builtins__": {}}, names)  # noqa: S307 - our own workflow files


CI = load("ci.yml")
JOBS = CI["jobs"]
PLAN = JOBS["changes"]
STEPS = {step["id"]: step for step in PLAN["steps"] if "id" in step}
TIERS = [
    "backend",
    "workspace",
    "site",
    "cms",
    "infra",
    "packages",
    "files",
    "files_memory",
    "browser_renderer",
    "sast",
    "skills",
    "runner_e2e",
]
BUILD = json.dumps([{"name": "backend"}])
EVERYTHING = [*TIERS, "tree"]


def plan(
    *,
    event: str,
    proven: Iterable[str] = passed_tiers.PARTLY_RUN_BY_A_PULL_REQUEST,
    passed: Iterable[str] = (),
    ref: str = "refs/heads/develop",
    build: str = BUILD,
    py_mode: str | None = None,
    ui_mode: str | None = None,
    reference: str | None = None,
    depth: str | None = None,
    keep: Iterable[str] = (),
) -> dict:
    github = {"event_name": event, "ref": ref}
    steps: dict = {}
    if depth:
        steps["depth"] = {"outputs": {"depth": depth}}
    if evaluate(STEPS["green"]["if"], github=github):
        steps["green"] = {"outputs": {"sha": "f" * 40}}
    if evaluate(STEPS["filter"]["if"], github=github, steps=steps):
        steps["filter"] = {"outputs": dict.fromkeys(TIERS, "true")}
    keys = {tier: tier for tier in [*TIERS, "tree"]}
    whole = passed_tiers.runs_whole(event, ref)
    owed, record = passed_tiers.decide(
        event=event, whole=whole, touched=set(TIERS), keys=keys, passed=set(passed), proven=set(proven)
    )
    steps["owed"] = {
        "outputs": {tier: str(runs).lower() for tier, runs in owed.items() if tier != "tree"}
        | {"reused": str(not owed["tree"]).lower(), "record": json.dumps(record)}
        | {"rls": str(owed["workspace"] or event != "pull_request").lower()}
        | {"slow": json.dumps(ci_depth.owed_slow(whole=whole, depth=depth or "full", touched=set(TIERS), keep=keep))}
    }
    if evaluate(STEPS["pysel"]["if"], github=github, steps=steps) and (py_mode or ui_mode):
        selected = {"py_mode": py_mode or "", "ui_mode": ui_mode or "", "reference": reference or ""}
        steps["pysel"] = {"outputs": selected | {"py_matrix": '[{"suite": "core"}]'}}
    steps["images"] = {"outputs": {"build": build, "images": "[]"}}
    if evaluate(STEPS["pins"]["if"], github=github, steps=steps):
        steps["pins"] = {"outputs": {"pins": '["x@sha256:' + "0" * 64 + '"]'}}
    return {name: evaluate(expr, github=github, steps=steps) for name, expr in PLAN["outputs"].items()}


def runs(job: str, *, event: str, outputs: dict) -> bool:
    condition = JOBS[job].get("if")
    if condition is None:
        return True
    needs = {"changes": {"outputs": outputs, "result": "success"}}
    return bool(evaluate(condition, github={"event_name": event}, needs=needs))


PULL_REQUEST_ONLY = ("infra-preview",)
PUBLISHING = ("publish", "image", "image-push", "release-notes-publish", "report-unpublished")
REPORTING = ("report-nightly",)
CHECKS = [job for job in JOBS if job not in ("changes", "ci-ok", *PUBLISHING, *REPORTING, *PULL_REQUEST_ONLY)]
FULL_PY = ["backend", "backend-coverage", "backend-suites"]
FULL_ONLY = ["agent-engine", "image"]
SLOW = [job for job in ci_depth.LEFT_TO_PROMOTION if job not in ("browser-renderer", "infra-preview")]


def _jobs_run(outputs: dict, event: str = "pull_request") -> set[str]:
    return {job for job in JOBS if runs(job, event=event, outputs=outputs)}


@pytest.mark.parametrize("mode", ["select", "full"])
def test_a_light_run_leaves_the_slow_jobs_out(mode):
    light = _jobs_run(plan(event="pull_request", py_mode=mode, ui_mode=mode, depth="light"))
    full = _jobs_run(plan(event="pull_request", py_mode=mode, ui_mode=mode, depth="full"))

    suite = set(FULL_PY) if mode == "full" else set()
    assert full - light == {*SLOW, "infra-preview", "image"} | suite
    assert light - full == ({"backend-affected"} if mode == "full" else set())
    assert "backend-affected" in light, "no light run goes without a backend test"
    assert {"workspace", "workspace-test", "workspace-rls", "files", "files-lint", "infra", "site", "cms"} <= light


def test_a_light_run_keeps_the_job_whose_own_tests_it_changes():
    light = plan(event="pull_request", depth="light", passed=EVERYTHING)
    kept = plan(event="pull_request", depth="light", passed=EVERYTHING, keep=["workspace-e2e"])

    assert _jobs_run(kept) - _jobs_run(light) == {"workspace-e2e"}


def test_a_failed_selection_on_a_light_run_runs_the_whole_backend_suite():
    ran = _jobs_run(plan(event="pull_request", depth="light"))

    assert set(FULL_PY) <= ran and "backend-affected" not in ran


@pytest.mark.parametrize("mode", ["select", "full"])
def test_a_push_to_develop_runs_the_light_set_and_still_publishes(mode):
    push = plan(event="push", py_mode=mode, ui_mode=mode, depth="light", proven=())
    ran = {job for job in CHECKS if runs(job, event="push", outputs=push)}

    assert not ran & {*SLOW, *FULL_PY, "browser-renderer"}
    assert {"backend-affected", "workspace-test", "workspace-rls", "repo", "files", "infra"} <= ran


@pytest.mark.parametrize("job", [job for job in ci_depth.required_for_production() if job != "ci-ok"])
@pytest.mark.parametrize(
    ("event", "ref"), [("push", "refs/heads/release/promote-1"), ("schedule", "refs/heads/develop")]
)
def test_a_promotion_and_the_night_owe_every_job_production_needs_whatever_passed(job, event, ref):
    assert runs(job, event=event, outputs=plan(event=event, ref=ref, depth="full", passed=EVERYTHING))


@pytest.mark.parametrize("ref", ["refs/heads/develop", "refs/heads/feat/anything"])
def test_a_run_by_hand_is_full_on_any_branch(ref):
    by_hand = plan(event="workflow_dispatch", ref=ref, depth="full", passed=EVERYTHING)
    ran = {job for job in CHECKS if runs(job, event="workflow_dispatch", outputs=by_hand)}

    assert "workflow_dispatch" in CI["on"]
    assert {*SLOW, *FULL_PY, "workspace-test", "workspace-rls", "repo", "files", "site"} <= ran


LABELLED = load("full-run-on-label.yml")["jobs"]["start"]


@pytest.mark.parametrize(
    ("label", "head", "starts"),
    [("ci:full", "acme/grid", True), ("backend", "acme/grid", False), ("ci:full", "x/grid", False)],
)
def test_only_the_full_label_of_an_own_branch_starts_a_run(label, head, starts):
    event = {"label": {"name": label}, "pull_request": {"head": {"repo": {"full_name": head}}}}

    assert bool(evaluate(LABELLED["if"], github={"repository": "acme/grid", "event": event})) is starts
    assert load("full-run-on-label.yml")["on"]["pull_request"]["types"] == ["labeled"]
    assert ci_depth.FULL_LABEL == "ci:full"


@pytest.mark.parametrize(
    ("head", "run", "states", "calls"),
    [
        ("sha", "5", "completed", ["run rerun 5"]),
        ("sha", "5", "in_progress completed", ["api -X POST repos/o/r/actions/runs/5/force-cancel", "run rerun 5"]),
        ("newer", "5", "completed", []),
        ("newer", "5", "in_progress completed", ["api -X POST repos/o/r/actions/runs/5/force-cancel"]),
        ("sha", "", "completed", []),
    ],
)
def test_the_full_label_reruns_this_heads_run(tmp_path, head, run, states, calls):
    (tmp_path / "states").write_text("\n".join(states.split()) + "\n", encoding="utf-8")
    gh = f"""case "$*" in
  *force-cancel*) echo "$*" >> calls ;;
  *pulls/*) echo {head} ;;
  *workflows/ci.yml/runs*) echo '{run}' ;;
  *actions/runs/*) head -n 1 states; [ "$(wc -l < states)" -gt 1 ] && sed -i 1d states; true ;;
  *) echo "$*" >> calls ;;
esac"""
    _stubs(tmp_path, {"gh": gh, "sleep": "true"})
    env = os.environ | {"PATH": f"{tmp_path}:{os.environ['PATH']}", "GH_REPO": "o/r", "NUMBER": "1", "SHA": "sha"}

    subprocess.run(["bash", "-c", LABELLED["steps"][0]["run"]], cwd=tmp_path, env=env, check=True)

    called = tmp_path / "calls"
    assert (called.read_text(encoding="utf-8").splitlines() if called.exists() else []) == calls


def test_the_production_deploy_asks_for_proof_before_it_touches_anything():
    steps = DEPLOY["jobs"]["deploy-prod"]["steps"]
    proof = next(i for i, step in enumerate(steps) if "ci/promotion_proof.py" in step.get("run", ""))

    assert proof == 1, "right after the checkout"
    assert steps[0]["with"].get("persist-credentials", True), "its blobless checkout fetches with these"
    assert "git_auth" not in steps[proof]["run"], "a second credential on top is refused"
    assert evaluate(steps[proof]["if"], env={"ROLLBACK_TAG": ""})
    assert not evaluate(steps[proof]["if"], env={"ROLLBACK_TAG": "sha-" + "a" * 40}), "a rollback is not held up"
    assert not evaluate(steps[proof]["continue-on-error"], github={"event_name": "push"})
    assert evaluate(steps[proof]["continue-on-error"], github={"event_name": "workflow_dispatch"}), "the emergency path"
    assert DEPLOY["jobs"]["deploy-prod"]["permissions"]["actions"] == "read"


@pytest.mark.parametrize(("level", "code"), [("error", 1), ("warning", 0)])
def test_a_deploy_of_a_commit_without_the_proof_script_stops_a_push_and_warns_a_hand(tmp_path, level, code):
    steps = DEPLOY["jobs"]["deploy-prod"]["steps"]
    script = next(step["run"] for step in steps if "ci/promotion_proof.py" in step.get("run", ""))
    env = os.environ | {"LEVEL": level}

    ran = subprocess.run(["bash", "-e", "-c", script], cwd=tmp_path, env=env, capture_output=True, check=False)

    assert ran.returncode == code


def test_the_night_run_alone_keeps_the_nightly_issue():
    job = JOBS["report-nightly"]
    needs = {"changes": Ctx(result="success", outputs={})}

    for event in ("schedule", "push", "pull_request", "workflow_dispatch"):
        assert bool(evaluate(job["if"], github={"event_name": event}, needs=needs)) is (event == "schedule")
    assert set(job["needs"]) == set(JOBS) - {"ci-ok", "report-nightly"}


@pytest.mark.parametrize(
    ("said", "open_issue", "command"),
    [("red", "", "issue create"), ("red", "7", "issue comment 7"), ("", "7", "issue close 7"), ("", "", "")],
)
def test_the_nightly_keeps_one_issue_and_closes_it_when_green(tmp_path, said, open_issue, command):
    job = JOBS["report-nightly"]
    listed = json.dumps([{"number": int(open_issue), "title": job["env"]["TITLE"]}] if open_issue else [])
    _stubs(
        tmp_path,
        {
            "gh": f'[ "$2" = list ] && {{ echo \'{listed}\'; exit; }}\necho "$*" >> calls',
            "python3": f"printf '%s' '{said}'",
        },
    )
    env = os.environ | {"PATH": f"{tmp_path}:{os.environ['PATH']}", "TITLE": job["env"]["TITLE"]}
    env |= {"RUNNER_TEMP": str(tmp_path), "GITHUB_SHA": "a" * 40, "GITHUB_SERVER_URL": "https://example.test"}
    env |= {"GITHUB_REPOSITORY": "o/r", "GITHUB_RUN_ID": "1"}

    subprocess.run(["bash", "-c", job["steps"][-1]["run"]], cwd=tmp_path, env=env, check=True)

    calls = tmp_path / "calls"
    assert (calls.read_text(encoding="utf-8") if calls.exists() else "").startswith(command)
    assert calls.exists() is bool(command)


def test_every_job_a_light_run_leaves_out_is_named_in_one_table():
    asked = {
        name: re.findall(r"fromJSON\(needs\.changes\.outputs\.slow\), '([\w-]+)'", str(job.get("if", "")))
        for name, job in JOBS.items()
    }

    assert {name: found for name, found in asked.items() if found} == {job: [job] for job in ci_depth.LEFT_TO_PROMOTION}


@pytest.mark.parametrize("job", ci_depth.LEFT_TO_PROMOTION)
def test_the_tests_that_keep_a_job_exist_and_start_its_tier(job):
    starts_it, patterns = ci_depth.LEFT_TO_PROMOTION[job]
    filters = passed_tiers.parse_filters((ROOT / passed_tiers.FILTERS).read_text(encoding="utf-8"))
    matches = passed_tiers.matcher(pattern for tier in starts_it for pattern in filters[tier])
    files = repo_files(ROOT)

    for pattern in patterns:
        own = [path for path in files if fnmatch.fnmatchcase(path, pattern)]
        assert own, f"{job}: {pattern} names no file"
        assert [path for path in own if not matches(path)] == [], f"{job}: a change to these starts no tier of it"


@pytest.mark.parametrize(
    ("event", "ref"),
    [
        ("push", "refs/heads/release/promote-1"),
        ("schedule", "refs/heads/develop"),
        ("workflow_dispatch", "refs/heads/develop"),
    ],
)
def test_a_promotion_and_every_night_run_the_full_suite(event, ref):
    whole = plan(event=event, ref=ref, depth="full", passed=EVERYTHING, py_mode="select")

    for job in [*FULL_PY, *SLOW, "workspace-test", "workspace-rls", "files", "site", "repo"]:
        assert runs(job, event=event, outputs=whole), job
    assert not runs("backend-affected", event=event, outputs=whole)


def test_the_night_run_publishes_and_deploys_nothing():
    night = plan(event="schedule", depth="full")

    assert CI["on"]["schedule"]
    assert not [job for job in PUBLISHING if runs(job, event="schedule", outputs=night)]
    assert "workflow_run.event == 'push'" in load("deploy.yml")["jobs"]["deploy"]["if"]


def test_a_failed_depth_step_reads_as_full():
    assert plan(event="pull_request")["depth"] == "full"


def test_the_depth_step_reads_labels_with_the_least_permission_it_needs():
    assert PLAN["permissions"]["pull-requests"] == "read"
    assert "statuses" not in PLAN["permissions"]
    assert "types" not in CI["on"]["pull_request"]


GREEN = {"green": {"outputs": {"sha": "green"}}}


@pytest.mark.parametrize("ref", ["refs/heads/develop", "refs/heads/release/promote-1"])
@pytest.mark.parametrize("base", [STEPS["filter"]["with"]["base"], STEPS["pins"]["env"]["BASE"]])
def test_a_pull_request_or_queue_diffs_its_whole_base(base, ref):
    pull = {"ref": ref, "event": {"pull_request": {"base": {"sha": "base"}}}}
    queue = {"ref": ref, "event": {"merge_group": {"base_sha": "queued"}}}

    assert evaluate(base, github=pull, steps={}) == "base"
    assert evaluate(base, github=queue, steps={}) == "queued"


def test_a_push_diffs_its_last_green_commit_and_a_promotion_scans_the_pins_prod_does_not_run():
    develop = {"ref": "refs/heads/develop", "event": {}}
    promotion = {"ref": "refs/heads/release/promote-1", "event": {}}
    pins = STEPS["pins"]["env"]["BASE"]

    assert evaluate(STEPS["filter"]["with"]["base"], github=promotion, steps=GREEN) == "green"
    assert evaluate(pins, github=develop, steps=GREEN) == "green"
    assert evaluate(pins, github=promotion, steps=GREEN) == "origin/prod"


def test_a_merge_queue_run_is_full_and_pushes_the_images_its_push_adopts():
    outputs = plan(event="merge_group", depth="full")

    assert "checks_requested" in CI["on"]["merge_group"]["types"]
    assert all(runs(job, event="merge_group", outputs=outputs) for job in FULL_ONLY if job != "image")
    assert not runs("backend-affected", event="merge_group", outputs=outputs)
    assert not runs("infra-preview", event="merge_group", outputs=outputs)
    assert runs("image-push", event="merge_group", outputs=outputs)
    assert not runs("image", event="merge_group", outputs=outputs)
    assert not runs("publish", event="merge_group", outputs=outputs)


def test_no_workflow_diffs_against_the_previous_push():
    for path in WORKFLOWS.glob("*.yml"):
        assert "github.event.before" not in path.read_text(encoding="utf-8"), path.name


def test_the_last_green_lookup_runs_on_push_and_may_not_fail_quietly():
    green = STEPS["green"]

    assert evaluate(green["if"], github={"event_name": "push"})
    assert not evaluate(green["if"], github={"event_name": "pull_request"})
    assert "continue-on-error" not in green
    assert green["run"] == "python3 ci/last_green.py"


def test_nothing_a_release_waits_for_commits_the_translations():
    script = "ci/commit_release_note_translations.sh"
    kept = load("release-note-translations.yml")

    assert not [name for name, job in JOBS.items() if any(script in step.get("run", "") for step in job["steps"])]
    assert kept["on"]["workflow_run"]["branches"] == ["develop"]
    assert "workflow_run.event == 'push'" in kept["jobs"]["keep"]["if"]
    assert script in kept["jobs"]["keep"]["steps"][-1]["run"]


def test_a_branch_coalesces_its_pushes_and_a_pull_request_cancels_its_older_run():
    concurrency = CI["concurrency"]

    assert "github.sha" not in concurrency["group"]
    assert "github.ref" in concurrency["group"] and "github.event_name" in concurrency["group"]
    assert concurrency["cancel-in-progress"] == "${{ github.event_name == 'pull_request' }}"


def test_closing_a_pull_request_cancels_its_ci_run():
    cancel = load("ci-cancel.yml")

    assert cancel["concurrency"] == {"group": CI["concurrency"]["group"], "cancel-in-progress": True}
    assert cancel["on"]["pull_request"]["types"] == ["closed"]
    assert cancel["on"]["pull_request"]["branches"] == CI["on"]["pull_request"]["branches"]
    assert "closed" not in CI["on"]["pull_request"].get("types", [])


def test_a_merge_of_what_just_passed_repeats_only_what_a_pull_request_leaves_out():
    outputs = plan(event="push", passed=EVERYTHING)

    assert outputs["reused"] == "true"
    assert outputs["pins"] == "[]"
    again = {job for job in CHECKS if runs(job, event="push", outputs=outputs)}
    assert again == {"workspace-rls", *SLOW}
    assert runs("image-push", event="push", outputs=outputs)


def test_the_next_push_of_a_pull_request_repeats_only_the_checks_of_the_whole_tree():
    outputs = plan(event="pull_request", passed=EVERYTHING, depth="light")
    again = [job for job in CHECKS if runs(job, event="pull_request", outputs=outputs)]

    assert [job for job in again if job not in ("semgrep", "trivy", *SLOW)] == ["repo", "repo-tests", "release-notes"]


def test_only_a_pull_request_runs_part_of_the_isolation_suite():
    step = next(step for step in JOBS["workspace-rls"]["steps"] if "RLS_SINCE" in step.get("env", {}))
    since = step["env"]["RLS_SINCE"]
    outputs = {"rls_mode": "select", "ui_since": "b4se"}

    def given(event, **more):
        return resolve(since, github={"event_name": event}, needs={"changes": {"outputs": outputs | more}})

    assert given("pull_request") == "b4se"
    assert given("pull_request", rls_mode="full") == ""
    assert given("push") == ""


@pytest.mark.parametrize("job", ["workspace-test", "workspace-rls"])
def test_a_selecting_job_fetches_the_commit_bun_diffs_from_before_it_runs(job):
    steps = JOBS[job]["steps"]
    reads = [i for i, step in enumerate(steps) if "needs.changes.outputs.ui_since" in str(step.get("env", {}))]
    fetches = [i for i in reads if 'git fetch --no-tags --quiet --depth=1 origin "$SINCE"' in steps[i]["run"]]

    assert fetches
    assert fetches[0] == reads[0]
    assert ". ci/git_auth.sh" in steps[fetches[0]]["run"]
    assert steps[fetches[0]]["env"]["GH_TOKEN"] == "${{ github.token }}"


def test_every_output_the_jobs_read_from_the_plan_is_one_it_writes():
    plan = (ROOT / "ci" / "pr_selection.py").read_text(encoding="utf-8")
    outputs = JOBS["changes"]["outputs"]

    for name in ("ui_mode", "ui_specs", "ui_since", "rls_mode"):
        assert f"steps.pysel.outputs.{name}" in outputs[name]
        assert f"{name}=" in plan


def test_a_selected_result_counts_only_where_it_is_proven():
    outputs = plan(event="push", proven=(), passed=EVERYTHING)

    assert outputs["reused"] == "true"
    assert outputs["backend"] == outputs["workspace"] == "true"
    assert outputs["files"] == outputs["site"] == "false"


def test_a_push_nothing_vouches_for_runs_every_check_the_filter_selects():
    outputs = plan(event="push", proven=())
    skipped = [job for job in CHECKS if not runs(job, event="push", outputs=outputs)]

    assert skipped == ["semgrep", "backend-affected", "browser-renderer"]  # the last runs with CI on the cluster


def test_a_pull_request_runs_every_check_the_filter_selects():
    outputs = plan(event="pull_request")

    assert outputs["backend_mode"] == "full"
    skipped = [job for job in CHECKS if not runs(job, event="pull_request", outputs=outputs)]
    assert skipped == ["backend-affected", "browser-renderer"]
    assert runs("image", event="pull_request", outputs=outputs)
    assert not runs("image-push", event="pull_request", outputs=outputs)


def test_a_selected_pull_request_runs_the_affected_tests_instead_of_the_full_suite():
    selected = plan(event="pull_request", py_mode="select")
    full = plan(event="pull_request", py_mode="full")

    assert runs("backend-affected", event="pull_request", outputs=selected)
    assert not any(runs(job, event="pull_request", outputs=selected) for job in FULL_PY)
    assert not runs("backend-affected", event="pull_request", outputs=full)
    assert all(runs(job, event="pull_request", outputs=full) for job in FULL_PY)


@pytest.mark.parametrize(("reference", "own"), [("green", True), ("base", False), (None, False)])
def test_a_suite_reads_its_own_database_only_against_the_last_green_run(reference, own):
    outputs = plan(event="pull_request", py_mode="select", reference=reference)
    step = next(s for s in JOBS["backend-affected"]["steps"] if s.get("id") == "own-db")
    needs = {"changes": {"outputs": outputs}}

    assert bool(evaluate(step["if"], matrix={"suite": "api"}, needs=needs)) is own
    assert not evaluate(step["if"], matrix={"suite": "core", "shard": 1}, needs=needs)


def test_a_merge_runs_the_tests_it_reaches_not_the_whole_suite():
    outputs = plan(event="push", proven=(), py_mode="select", ui_mode="select")

    assert runs("backend-affected", event="push", outputs=outputs)
    assert not any(runs(job, event="push", outputs=outputs) for job in FULL_PY)
    steps = {step["name"]: step for step in JOBS["workspace-test"]["steps"] if "name" in step}
    ran = [
        name
        for name, step in steps.items()
        if "if" in step and evaluate(step["if"], needs={"changes": {"outputs": outputs}})
    ]
    assert ran == ["The specs this change reaches, shard ${{ matrix.shard }}/4"]


def test_the_test_database_follows_every_develop_push_and_holds_nobody_up():
    testmon = load("testmon.yml")
    job = testmon["jobs"]["backend-testmon"]

    assert testmon["on"]["push"]["branches"] == ["develop"]
    assert "**/*.py" in testmon["on"]["push"]["paths"] and "uv.lock" in testmon["on"]["push"]["paths"]
    assert "backend-testmon" not in JOBS
    assert not any("be:test:testmon" in json.dumps(other) for other in JOBS.values())
    assert testmon["concurrency"]["group"] != CI["concurrency"]["group"]
    steps = job["steps"]
    run = next(i for i, step in enumerate(steps) if step.get("run") == "task be:test:testmon")
    save = next(i for i, step in enumerate(steps) if step.get("uses", "").startswith("actions/cache/save"))
    assert save > run and "if" not in steps[save]
    restore = next(
        step for step in JOBS["backend-affected"]["steps"] if step.get("name") == "Restore develop's test database"
    )
    assert steps[save]["with"]["path"] == restore["with"]["path"]
    assert steps[save]["with"]["key"].startswith(restore["with"]["restore-keys"].strip())


def test_a_ui_selection_runs_the_shards():
    selected = plan(event="pull_request", ui_mode="select")
    nothing = plan(event="pull_request", ui_mode="none")
    full = plan(event="pull_request", ui_mode="full")

    assert runs("workspace-test", event="pull_request", outputs=selected)
    assert not runs("workspace-test", event="pull_request", outputs=nothing)
    assert runs("workspace-test", event="pull_request", outputs=full)
    assert runs("workspace", event="pull_request", outputs=nothing)


def test_a_failed_selection_step_reads_as_the_full_suite():
    assert STEPS["pysel"]["continue-on-error"] is True
    assert PLAN["outputs"]["backend_mode"] == "${{ steps.pysel.outputs.py_mode || 'full' }}"
    assert PLAN["outputs"]["ui_mode"] == "${{ steps.pysel.outputs.ui_mode || 'full' }}"


def test_no_taskfile_declares_a_variable_a_task_takes_from_its_caller():
    taskfiles = {
        path.relative_to(ROOT).as_posix(): yaml.safe_load(path.read_text(encoding="utf-8"))
        for path in [ROOT / "Taskfile.yml", *sorted((ROOT / "taskfiles").glob("*.yml"))]
    }
    declared = {name: file for file, taskfile in taskfiles.items() for name in taskfile.get("vars") or {}}
    inputs = [
        (task, entry if isinstance(entry, str) else entry["name"])
        for taskfile in taskfiles.values()
        for task, body in (taskfile.get("tasks") or {}).items()
        if isinstance(body, dict)
        for entry in (body.get("requires") or {}).get("vars") or []
    ]
    shadowed = sorted(f"{task} takes {name}, {declared[name]} declares it" for task, name in inputs if name in declared)

    assert shadowed == [], (
        f"{shadowed}: a caller's NAME=value loses to a Taskfile var of that name, to the root's always and to an "
        "included file's in some runs, since go-task merges flattened includes in no fixed order "
        "(workspace:test:related got FILES=apps/files and ran no spec). Rename the Taskfile var"
    )


def test_the_plan_reads_what_passed_and_a_failed_plan_is_red():
    owed = STEPS["owed"]

    assert owed["run"].splitlines() == [". ci/git_auth.sh", "python3 ci/passed_tiers.py"]
    assert "continue-on-error" not in owed
    assert PLAN["permissions"] == {
        "contents": "read",
        "actions": "read",
        "packages": "read",
        "pull-requests": "read",
    }


def test_the_gate_records_a_tier_only_when_all_its_jobs_passed(tmp_path):
    gate = JOBS["ci-ok"]
    step = next(step for step in gate["steps"] if step.get("id") == "passed")
    upload = gate["steps"][-1]
    script = step["run"].split("<<'PY'\n")[1].rsplit("PY", 1)[0]
    results = {"files": "success", "files-lint": "failure", "site": "success", "infra": "cancelled", "cms": "skipped"}
    record = {"aa": ["files", "files-lint"], "bb": ["site"], "cc": ["infra"], "dd": ["cms", "site"]}
    out = tmp_path / "out"
    needs = {job: {"result": result} for job, result in results.items()}
    needs["changes"] = {"result": "success", "outputs": {"backend": "false", "backend_mode": "full"}}
    env = {
        "NEEDS": json.dumps(needs),
        "RECORD": json.dumps(record),
        "RUNNER_TEMP": str(tmp_path),
        "GITHUB_OUTPUT": str(out),
    }
    subprocess.run([sys.executable, "-c", script], env=env, check=True)

    assert out.read_text() == "keys=bb-dd\n"
    assert gate["if"] == "always()"
    assert set(gate["needs"]) == set(JOBS) - {"ci-ok"}
    assert "github.event_name == 'pull_request'" in step["if"]
    assert upload["with"]["name"] == "ci-passed-${{ github.sha }}-${{ steps.passed.outputs.keys }}"
    for other in WORKFLOWS.glob("*.yml"):
        if other.name != "ci.yml":
            assert "ci-passed-" not in other.read_text(encoding="utf-8")


def test_only_a_push_can_write_to_the_registry():
    for name, job in JOBS.items():
        packages = (job.get("permissions") or {}).get("packages")
        if packages == "write":
            assert name in ("image-push", "publish")
            assert not runs(name, event="pull_request", outputs=plan(event="pull_request"))
    assert CI.get("permissions") == {"contents": "read"}
    assert JOBS["image"]["permissions"]["packages"] == "read"
    pushes = [step for step in JOBS["image"]["steps"] if step.get("with", {}).get("push")]
    assert pushes == []


def test_no_image_job_runs_with_an_empty_build_plan():
    outputs = plan(event="push", build="[]")

    assert not runs("image-push", event="push", outputs=outputs)
    assert not runs("image", event="pull_request", outputs=plan(event="pull_request", build="[]"))


def test_the_commit_is_tagged_only_after_every_check_on_its_push_passed():
    publish = JOBS["publish"]
    plans = [plan(event="push"), plan(event="push", proven=(), py_mode="select", ui_mode="select")]
    can_run_on_push = {job for job in CHECKS if any(runs(job, event="push", outputs=outputs) for outputs in plans)}

    assert can_run_on_push <= set(publish["needs"])
    assert "image-push" in publish["needs"]
    condition = " ".join(publish["if"].split())
    assert "github.event_name == 'push'" in condition
    assert "needs.changes.result == 'success'" in condition
    assert "!contains(needs.*.result, 'failure')" in condition
    assert "!contains(needs.*.result, 'cancelled')" in condition
    assert "publish" in JOBS["ci-ok"]["needs"]


def test_the_engine_suites_run_on_the_engine_production_runs():
    root = WORKFLOWS.parents[1]
    production = re.search(
        r'HATCHET_IMAGE_TAG = "([^"]+)"', (root / "deploy/pulumi/src/config/background-work.ts").read_text()
    )
    pins = {
        path: re.findall(r"hatchet-lite:(v[\w.]+)", (root / path).read_text())
        for path in ("ci/hatchet_engine.sh", "deploy/compose/docker-compose.yaml")
    }

    assert production
    assert pins == dict.fromkeys(pins, [production[1]])


def test_the_engine_suites_run_by_hand_outside_ci():
    engine = load("hatchet-engine.yml")

    assert "hatchet" not in JOBS
    assert set(engine["on"]) == {"workflow_dispatch"}
    assert lands_on(engine["jobs"]["hatchet"], {}) == "ubuntu-latest"
    for step in engine["jobs"]["hatchet"]["steps"]:
        run = step.get("run", "")
        if "hatchet_engine.sh start" in run or "hatchet_engine.sh logs" in run:
            assert resolve(step["env"]["NO_DOCKER"], **run_context(CLUSTER)) is True, run
            assert resolve(step["env"]["NO_DOCKER"], **run_context({})) is False, run


def test_a_report_with_a_skipped_test_fails_and_an_expected_failure_does_not(tmp_path):
    def require_ran(case: str) -> int:
        report = tmp_path / "report.xml"
        report.write_text(f'<testsuite><testcase name="a">{case}</testcase></testsuite>', encoding="utf-8")
        script = WORKFLOWS.parents[1] / "ci/hatchet_engine.sh"
        return subprocess.run(["bash", script, "require-ran", report], capture_output=True, check=False).returncode

    assert require_ran("") == 0
    assert require_ran('<skipped type="pytest.xfail" message="a known bug"/>') == 0
    assert require_ran('<skipped type="pytest.skip" message="no engine"/>') == 1
    assert require_ran("<skipped/>") == 1


def test_the_agent_engine_job_runs_every_suite_that_skips_without_the_engine():
    root = WORKFLOWS.parents[1]
    gated = {
        path.relative_to(root).as_posix()
        for tests in ("packages/agent/tests", "apps/agent-host/tests")
        for path in (root / tests).rglob("test_*.py")
        if 'importorskip("ifc_spatial' in path.read_text(encoding="utf-8")
    }
    steps = JOBS["agent-engine"]["steps"]
    suites = next(step["run"] for step in steps if "pytest" in step.get("run", ""))
    named = {
        match.relative_to(root).as_posix()
        for pattern in re.findall(r"\S+/test_\S+\.py", suites)
        for match in root.glob(pattern)
    }

    assert "packages/agent/tests/tools/bim/test_question_battery.py" in gated
    assert named == gated
    assert any("require-ran" in step.get("run", "") for step in steps)


def test_the_agent_engine_job_installs_the_engine_the_way_the_image_does():
    dockerfile = (WORKFLOWS.parents[1] / "apps/agent-host/Dockerfile").read_text(encoding="utf-8")
    install = re.search(r"(uv pip install -e \S*ifc-spatial-py\S*)$", dockerfile, re.MULTILINE)
    steps = JOBS["agent-engine"]["steps"]

    assert install
    assert any(install[1] in step.get("run", "") for step in steps)
    assert not [step for step in steps if "setup-python-env" in step.get("uses", "")]


@pytest.mark.parametrize(
    ("touched", "engine"), [({"backend"}, True), ({"packages"}, True), ({"workspace", "infra"}, False)]
)
def test_the_agent_engine_job_runs_when_either_side_of_the_path_changes(touched, engine):
    slow = ci_depth.owed_slow(whole=False, depth="full", touched=touched, keep=())

    assert ("agent-engine" in slow) is engine


def test_the_agent_engine_job_waits_for_a_full_run_or_its_own_suites():
    suites = [word for step in JOBS["agent-engine"]["steps"] for word in step.get("run", "").split()]
    named = [word for word in suites if word.startswith("packages/agent/tests/")]

    assert not runs("agent-engine", event="pull_request", outputs=plan(event="pull_request", depth="light"))
    assert runs("agent-engine", event="pull_request", outputs=plan(event="pull_request", depth="full"))
    assert sorted(ci_depth.LEFT_TO_PROMOTION["agent-engine"][1]) == sorted(named)


def test_the_agent_engine_job_runs_when_the_script_it_calls_changes():
    filters = yaml.safe_load((WORKFLOWS.parent / "filters.yml").read_text(encoding="utf-8"))

    assert any("ci/hatchet_engine.sh" in step.get("run", "") for step in JOBS["agent-engine"]["steps"])
    assert "ci/hatchet_engine.sh" in filters["packages"]


@pytest.mark.parametrize("name", ["files-lint", "files", "files-memory"])
def test_the_files_jobs_hold_no_secret_so_no_test_can_reach_a_paid_provider(name):
    job = json.dumps(JOBS[name])

    assert "secrets." not in job
    assert "_API_KEY" not in job
    assert JOBS[name]["permissions"] == {"contents": "read"}


def _tasks_of(name: str, variables: dict | None = None) -> list[str]:
    steps = [step for step in JOBS[name]["steps"] if _may_run(step, variables or {})]
    return [task for step in steps for task in TASK.findall(step.get("run", ""))]


def test_the_files_jobs_run_the_tasks_a_contributor_runs():
    tasks = yaml.safe_load((ROOT / "taskfiles" / "files.yml").read_text(encoding="utf-8"))["tasks"]
    assert [command["task"] for command in tasks["files:test"]["cmds"]] == ["files:test:memory", "files:test:code"]
    assert _tasks_of("files-memory") == ["files:test:memory"]
    assert _tasks_of("files-lint") == ["files:deny", "files:lint", "files:clean:own"]
    tests = ["files:test:build", "files:test:code", "files:test:contract", "files:test:index", "files:clean:own"]
    assert _tasks_of("files") == ["files:stores:up", *tests]
    assert _tasks_of("files", {"CI_RUNNER": "dev-cluster"}) == ["files:stores:up:binaries", *tests]


def _files_task(name: str) -> dict:
    return yaml.safe_load((ROOT / "taskfiles" / "files.yml").read_text(encoding="utf-8"))["tasks"][name]


def _cargo_tests(*tasks: str) -> list[str]:
    return [
        found.strip()
        for task in tasks
        for command in _files_task(task)["cmds"]
        for found in re.findall(r'cargo test[^"]*', command)
    ]


def _targets(commands: list[str]) -> set[str]:
    found = re.findall(r"--(?:test ('[^']+'|[\w*]+)|(lib|bins))", " ".join(commands))
    return {(test or kind).strip("'") for test, kind in found}


def test_the_files_job_compiles_every_test_it_then_runs_side_by_side():
    built = _targets(_cargo_tests("files:test:build"))
    run = _targets(_cargo_tests("files:test:code", "files:test:index"))

    assert run
    assert sorted(target for target in run if not any(fnmatch.fnmatch(target, name) for name in built)) == []


def test_the_test_groups_that_run_side_by_side_share_no_vector_store():
    index, contract = _files_task("files:test:index"), _files_task("files:test:contract")
    named = [*index["cmds"], contract["env"]["FILES_INDEX_QDRANT_URL"]]
    used = re.findall(r"http://127\.0\.0\.1:(\d+)", " ".join(named))
    compose = (ROOT / "apps" / "files" / "test-stores.yaml").read_text(encoding="utf-8")
    served = re.findall(r'"127\.0\.0\.1:(\d+):6334"', compose)
    script = (ROOT / "scripts" / "local-stack" / "files-test-stores.sh").read_text(encoding="utf-8")

    assert len(used) == len(_cargo_tests("files:test:index")) + 1
    assert len(used) == len(set(used))
    assert set(used) <= set(served)
    assert [str(int(port) + 1) for port in re.findall(r"qdrant[\w-]*:(\d+)", script)] == served


def test_every_test_file_of_the_file_service_is_one_a_task_runs():
    tasks = yaml.safe_load((ROOT / "taskfiles" / "files.yml").read_text(encoding="utf-8"))["tasks"]
    commands = [command for task in tasks.values() for command in task.get("cmds", []) if isinstance(command, str)]
    running = "\n".join(command for command in commands if "--no-run" not in command)
    named = [name.strip("'") for name in re.findall(r"--test ('[^']+'|[\w*]+)", running)]
    found = {
        path.parent.name if path.name == "main.rs" else path.stem
        for pattern in ("*/tests/*.rs", "*/tests/*/main.rs")
        for path in (ROOT / "apps" / "files").glob(pattern)
    }

    by_script = {"proof"}  # service/tests/proof.sh
    assert found > by_script
    assert sorted(test for test in found - by_script if not any(fnmatch.fnmatch(test, name) for name in named)) == []


def test_the_file_service_tests_compile_one_set_of_crates():
    tasks = yaml.safe_load((ROOT / "taskfiles" / "files.yml").read_text(encoding="utf-8"))["tasks"]
    commands = [
        command
        for name in ("files:test:memory", "files:test:build", "files:test:code", "files:test:index")
        for command in tasks[name]["cmds"]
        for command in re.findall(r'cargo test[^"]*', command)
    ]

    assert len(commands) > 5
    assert [command for command in commands if "--workspace" not in command] == []


def test_the_memory_job_measures_the_allocator_the_service_has():
    main = (ROOT / "apps" / "files" / "service" / "src" / "main.rs").read_text(encoding="utf-8")
    tasks = yaml.safe_load((ROOT / "taskfiles" / "files.yml").read_text(encoding="utf-8"))["tasks"]

    assert "global_allocator" not in main, "measure the allocator main.rs names in files:test:memory instead"
    assert "--test resident_system" in tasks["files:test:memory"]["cmds"][0]


def test_the_memory_job_runs_when_a_crate_it_is_built_from_changes():
    filters = yaml.safe_load((WORKFLOWS.parent / "filters.yml").read_text(encoding="utf-8"))
    crates = ROOT / "apps" / "files"
    built_from, queue = set(), ["memory"]
    while queue:
        crate = queue.pop()
        if crate not in built_from:
            built_from.add(crate)
            queue += re.findall(r'path = "\.\./(\w+)"', (crates / crate / "Cargo.toml").read_text(encoding="utf-8"))

    assert {f"apps/files/{crate}/**" for crate in built_from} <= set(filters["files_memory"])


@pytest.mark.parametrize("name", ["files-lint", "files"])
def test_the_files_jobs_save_their_crates_after_a_miss_on_a_push_a_nightly_or_a_hand_run(name):
    action = yaml.safe_load((ROOT / ".github" / "actions" / "setup-rust" / "action.yml").read_text(encoding="utf-8"))
    restore = next(step for step in action["runs"]["steps"] if step.get("id") == "crates")
    steps = JOBS[name]["steps"]
    save = next(step for step in steps if "actions/cache/save" in step.get("uses", ""))

    def saves(event: str, hit: str, ref: str = "refs/heads/develop") -> object:
        return evaluate(
            action["outputs"]["save"]["value"],
            github={"event_name": event, "ref": ref},
            steps={"crates": {"outputs": {"cache-hit": hit}}},
        )

    assert saves("push", "") and saves("schedule", "")
    assert not saves("push", "true") and not saves("schedule", "true")
    assert saves("workflow_dispatch", "") and not saves("workflow_dispatch", "", "refs/heads/feature")
    assert not saves("pull_request", "")
    assert save["if"] == "steps.rust.outputs.save == 'true'"
    assert save["with"]["path"] == restore["with"]["path"]
    assert "hashFiles('apps/files/Cargo.lock')" in restore["with"]["key"]
    older = restore["with"]["restore-keys"].removeprefix("${{").removesuffix("}}")
    assert "Cargo.lock" not in older
    for event in ("push", "schedule", "workflow_dispatch"):
        assert evaluate(older, github={"event_name": event, "ref": "refs/heads/develop"}) == "", event

    clean = next(step for step in steps if step.get("run") == "task files:clean:own")
    assert clean["if"] == save["if"] and steps.index(clean) < steps.index(save)


def test_a_push_lints_its_release_notes_and_a_pull_request_must_add_one():
    steps = JOBS["release-notes"]["steps"]
    lint = next(step for step in steps if step.get("name") == "Release notes (lint)")
    require = next(step for step in steps if "require_release_note.py" in step.get("run", ""))

    assert "if" not in lint
    assert lint["run"] == "task release:lint"
    assert evaluate(require["if"], github={"event_name": "pull_request"})
    assert not evaluate(require["if"], github={"event_name": "push"})
    assert "labels.*.name" not in require["if"]
    assert "no-release-note" in require["run"]


@pytest.mark.parametrize("job", ["repo", "release-notes"])
def test_a_pull_requests_repo_checks_fetch_only_down_to_the_merge_base(job):
    steps = JOBS[job]["steps"]
    fetch = steps[1]
    assert evaluate(fetch["if"], github={"event_name": "pull_request"})
    assert 'ci/fetch_merge_base.sh "$BASE_SHA" "$HEAD_SHA"' in fetch["run"]
    assert ". ci/git_auth.sh" in fetch["run"]
    readers = [
        i
        for i, step in enumerate(steps)
        if "require_release_note.py" in step.get("run", "") or "gitleaks" in step.get("run", "")
    ]
    assert readers and min(readers) > 1


def test_repo_checks_run_as_legs_side_by_side_and_all_gate():
    legs = {"repo", "repo-tests", "release-notes"}

    for leg in legs:
        assert JOBS[leg]["needs"] == "changes"
        assert JOBS[leg]["if"] == "needs.changes.outputs.reused != 'true'"
        assert JOBS[leg]["name"].startswith("Repo checks (")
        assert leg in JOBS["publish"]["needs"] and leg in JOBS["ci-ok"]["needs"]
    assert "be:test:harness" in json.dumps(JOBS["repo-tests"])
    assert "be:test:harness" not in json.dumps(JOBS["repo"]) + json.dumps(JOBS["release-notes"])


def test_the_skill_lockfile_is_audited_only_when_something_it_hashes_changed():
    audit = next(step for step in JOBS["release-notes"]["steps"] if step.get("run") == "task agents:audit")
    filters = yaml.safe_load((WORKFLOWS.parent / "filters.yml").read_text(encoding="utf-8"))

    assert audit["if"] == "needs.changes.outputs.skills == 'true'"
    assert {"skills/**", "apm.yml", "apm.lock.yaml", "Taskfile.yml"} <= set(filters["skills"])
    assert evaluate(PLAN["outputs"]["skills"], steps={"owed": {"outputs": {"skills": "true"}}}) == "true"


def test_only_the_helper_unshallows_a_clone():
    root = WORKFLOWS.parents[1]
    sources = [
        *WORKFLOWS.glob("*.yml"),
        *(root / ".github" / "actions").rglob("*.yml"),
        *(root / "ci").glob("*"),
        *(root / "taskfiles").glob("*.yml"),
        root / "Taskfile.yml",
    ]
    bare = [
        f"{path.relative_to(root)}:{number}"
        for path in sources
        if path.is_file() and path.name != "unshallow.sh"
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if "--unshallow" in line
    ]

    assert bare == [], (
        f"{bare} run `git fetch --unshallow`, which aborts on a clone an earlier step completed: "
        "call ci/unshallow.sh instead"
    )


def test_semgrep_finds_its_own_merge_base_from_a_shallow_clone():
    steps = JOBS["semgrep"]["steps"]
    checkout = steps[0]
    assert "fetch-depth" not in checkout.get("with", {})
    scan = next(step for step in steps if "semgrep ci" in step.get("run", ""))
    assert scan["env"]["GH_TOKEN"] == "${{ github.token }}"


def test_no_repo_check_waits_for_the_whole_history_on_a_push():
    depth = JOBS["repo"]["steps"][0]["with"]["fetch-depth"].removeprefix("${{").removesuffix("}}")
    fetched = {e: evaluate(depth, github={"event_name": e}) for e in ("pull_request", "push", "schedule")}
    assert fetched == {"pull_request": 1, "push": 100, "schedule": 0}
    assert "fetch-depth" not in JOBS["release-notes"]["steps"][0]["with"]

    for scan in [step for step in JOBS["repo"]["steps"] if "gitleaks" in step.get("run", "")]:
        assert f'= push ]; then range="-n {fetched["push"] - 1} HEAD"' in scan["run"]


def test_the_pr_secret_scan_reads_only_the_history_under_test():
    scans = [step for step in JOBS["repo"]["steps"] if "gitleaks" in step.get("run", "")]

    assert len(scans) == 2
    for scan in scans:
        assert scan["env"]["BASE_SHA"] == "${{ github.event.pull_request.base.sha }}"
        assert 'range="$BASE_SHA..HEAD"' in scan["run"]
        assert 'range="--full-history HEAD"' in scan["run"]
        assert '--log-opts="$range"' in scan["run"]


def test_security_is_surveillance_and_the_gate_lives_in_ci():
    triggers = set(load("security.yml")["on"])

    assert triggers == {"schedule", "workflow_dispatch"}
    assert "gitleaks" in json.dumps(JOBS["repo"])
    image = resolve(JOBS["semgrep"]["container"]["image"], **run_context({}))
    assert re.fullmatch(r"semgrep/semgrep:\d+\.\d+\.\d+", image)


DEPLOY = load("deploy.yml")


def test_staging_deploys_follow_ci_and_nothing_else():
    trigger = DEPLOY["on"]["workflow_run"]

    assert trigger == {"workflows": ["CI"], "types": ["completed"], "branches": ["develop"]}
    assert "gate" not in DEPLOY["jobs"]


GREEN_PUSH = {
    "conclusion": "success",
    "event": "push",
    "head_repository": {"full_name": "acme/grid"},
    "head_branch": "develop",
}


@pytest.mark.parametrize(
    ("run", "deploys"),
    [
        (GREEN_PUSH, True),
        (GREEN_PUSH | {"conclusion": "cancelled"}, False),
        (GREEN_PUSH | {"conclusion": "failure"}, False),
        (GREEN_PUSH | {"event": "pull_request"}, False),
        (GREEN_PUSH | {"head_repository": {"full_name": "fork/grid"}}, False),
        (GREEN_PUSH | {"head_branch": "release/x"}, False),
    ],
)
def test_staging_deploys_only_a_green_push_run_of_this_repository(run, deploys):
    condition = DEPLOY["jobs"]["deploy"]["if"]
    github = {"event_name": "workflow_run", "repository": "acme/grid", "event": {"workflow_run": run}}

    assert bool(evaluate(condition, github=github, inputs={})) is deploys
    assert not evaluate(DEPLOY["jobs"]["deploy-prod"]["if"], github=github, inputs={})


@pytest.mark.parametrize("workflow", sorted(path.name for path in WORKFLOWS.glob("*.yml")))
def test_every_job_has_a_timeout(workflow):
    jobs = load(workflow)["jobs"]
    missing = [name for name, job in jobs.items() if "uses" not in job and "timeout-minutes" not in job]
    assert not missing, f"{workflow}: no timeout-minutes on {missing}"


def test_every_action_is_pinned_to_a_commit():
    github = WORKFLOWS.parent
    pattern = re.compile(r"^\s*-?\s*uses:\s*(?P<ref>\S+)(?P<rest>.*)$", re.M)
    unpinned = [
        f"{path.relative_to(github)}: {match['ref']}"
        for path in sorted(github.rglob("*.yml"))
        for match in pattern.finditer(path.read_text(encoding="utf-8"))
        if not match["ref"].startswith(("./", "docker://"))
        and not (re.fullmatch(r"[^@]+@[0-9a-f]{40}", match["ref"]) and re.match(r"\s+# v\d", match["rest"]))
    ]
    assert not unpinned, f"pin these to a commit SHA with a `# vX.Y.Z` comment: {unpinned}"


def _step_index(steps: list[dict], name: str) -> int:
    return next(i for i, step in enumerate(steps) if step.get("name") == name)


@pytest.mark.parametrize("job", ["deploy", "deploy-prod"])
def test_every_deploy_is_smoke_checked_from_outside_and_names_its_rollback(job):
    steps = DEPLOY["jobs"][job]["steps"]
    up = _step_index(steps, "Pulumi up")

    assert _step_index(steps, "Remember what is running") < up
    smoke = steps[_step_index(steps, "Smoke check")]
    assert _step_index(steps, "Smoke check") > up
    assert "continue-on-error" not in smoke
    assert '"$SMOKE_CHECK"' in smoke["run"]
    assert "for path in /api/healthz /api/health;" in DEPLOY["env"]["SMOKE_CHECK"]
    rollback = steps[_step_index(steps, "How to roll this back")]
    assert rollback["if"].startswith("${{ always()")
    assert "gh workflow run deploy.yml" in rollback["run"]


def test_production_always_deploys_the_prod_branchs_program():
    job = DEPLOY["jobs"]["deploy-prod"]
    checkout = next(step for step in job["steps"] if step.get("uses", "").startswith("actions/checkout"))

    ref = checkout["with"]["ref"]
    assert evaluate(ref, github={"event_name": "push", "sha": "abc"}) == "abc"
    assert evaluate(ref, github={"event_name": "workflow_dispatch", "sha": "abc"}) == "prod"
    assert "GITHUB_SHA" not in json.dumps(job["steps"])


def test_a_prod_rollback_is_a_dispatch_tag_checked_before_it_reaches_a_command_line():
    job = DEPLOY["jobs"]["deploy-prod"]
    steps = job["steps"]

    assert job["env"]["ROLLBACK_TAG"] == "${{ inputs.imageTag }}"
    assert job["environment"]["name"] == "production"
    verify = _step_index(steps, "Verify the pinned images exist")
    assert "^sha-[0-9a-f]{40}$" in steps[verify]["run"]
    validate = steps[_step_index(steps, "Validate plan (CRD schemas + policy pack)")]
    assert all(key in validate["run"] for key in ("backendImage", "frontendImage", "webImage"))
    plan = _step_index(steps, "Validate plan (CRD schemas + policy pack)")
    assert verify < plan < _step_index(steps, "Pulumi up")
    assert 'pulumi config set imageTag "$ROLLBACK_TAG"' in steps[plan]["run"]


@pytest.mark.parametrize(("on_prod", "passes"), [("ahead", True), ("diverged", False)])
def test_a_prod_rollback_takes_only_a_commit_of_develop_or_prod(tmp_path, on_prod, passes):
    steps = DEPLOY["jobs"]["deploy-prod"]["steps"]
    verify = _step_index(steps, "Verify the pinned images exist")
    sha, develop, prod = "a" * 40, "b" * 40, "c" * 40
    gh = f"""case "$2" in
  repos/acme/grid/git/ref/heads/develop) echo {develop} ;;
  repos/acme/grid/git/ref/heads/prod) echo {prod} ;;
  'repos/acme/grid/compare/{sha}...{develop}?per_page=1&page=2') echo diverged ;;
  'repos/acme/grid/compare/{sha}...{prod}?per_page=1&page=2') echo {on_prod} ;;
  *) exit 2 ;;
esac"""
    _stubs(tmp_path, {"bin/gh": gh, "scripts/verify-image-tag.sh": "exit 0"})
    (tmp_path / "Pulumi.prod.yaml").write_text(f"  grid-oib:imageTag: sha-{'d' * 40}\n", encoding="utf-8")
    env = os.environ | {"PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}", "GITHUB_REPOSITORY": "acme/grid"}
    env |= {"ROLLBACK_TAG": f"sha-{sha}", "GITHUB_ENV": str(tmp_path / "env"), "GITHUB_REPOSITORY_OWNER": "acme"}

    code = subprocess.run(["bash", "-e", "-c", steps[verify]["run"]], cwd=tmp_path, env=env, check=False).returncode

    assert (code == 0) is passes
    assert verify < _step_index(steps, "Install Pulumi")


def _prod_plan_step(tmp_path: Path, op: str, allow: str) -> int:
    steps = DEPLOY["jobs"]["deploy-prod"]["steps"]
    step = steps[_step_index(steps, "Validate plan (CRD schemas + policy pack)")]
    scripts = WORKFLOWS.parents[1] / "deploy/pulumi/scripts"
    (tmp_path / "scripts").mkdir()
    summarize = (scripts / "summarize-plan.mjs").read_text(encoding="utf-8")
    (tmp_path / "scripts/summarize-plan.mjs").write_text(summarize, encoding="utf-8")
    (tmp_path / "scripts/validate-crs.mjs").write_text("", encoding="utf-8")
    urn = "urn:pulumi:prod::grid-oib::kubernetes:core/v1:PersistentVolumeClaim::data"
    (tmp_path / "plan.json").write_text(json.dumps({"steps": [{"op": op, "urn": urn}]}), encoding="utf-8")
    pulumi = tmp_path / ".pulumi/bin/pulumi"
    pulumi.parent.mkdir(parents=True)
    pulumi.write_text('#!/bin/sh\n[ "$1" != preview ] || cat plan.json\n', encoding="utf-8")
    pulumi.chmod(0o755)
    env = os.environ | {"HOME": str(tmp_path), "ROLLBACK_TAG": "", "ALLOW_STATE_LOSS": allow}
    env |= {"GITHUB_STEP_SUMMARY": str(tmp_path / "summary.md")}
    return subprocess.run(["bash", "-e", "-c", step["run"]], cwd=tmp_path, env=env, check=False).returncode


@pytest.mark.parametrize(
    ("op", "allow", "refused"),
    [("delete", "", True), ("replace", "", True), ("update", "", False), ("delete", "1", False)],
)
def test_the_production_deploy_refuses_to_lose_data_before_it_applies(tmp_path, op, allow, refused):
    assert (_prod_plan_step(tmp_path, op, allow) != 0) is refused


@pytest.mark.parametrize(
    ("inputs", "allowed"),
    [
        ({"allowStateLoss": True, "target": "prod"}, "1"),
        ({"allowStateLoss": True, "target": "both"}, ""),
        ({"allowStateLoss": False, "target": "prod"}, ""),
        ({}, ""),
    ],
    ids=["a hand run for production", "a hand run for both stacks", "not asked", "a push to prod"],
)
def test_production_loses_data_only_when_a_person_names_production_and_says_so(inputs, allowed):
    steps = DEPLOY["jobs"]["deploy-prod"]["steps"]
    planned = steps[_step_index(steps, "Validate plan (CRD schemas + policy pack)")]

    assert evaluate(planned["env"]["ALLOW_STATE_LOSS"], inputs=inputs) == allowed
    assert DEPLOY["on"]["workflow_dispatch"]["inputs"]["allowStateLoss"]["default"] is False


def test_a_pull_request_must_not_take_away_what_a_rollback_reads():
    step = next(s for s in JOBS["release-notes"]["steps"] if "migration_contract.py" in s.get("run", ""))

    assert evaluate(step["if"], github={"event_name": "pull_request"})
    assert not evaluate(step["if"], github={"event_name": "push"})
    assert "migration:contract" in step["run"] and "labels" not in step["if"]
    labels = yaml.safe_load((WORKFLOWS.parent / "labels.yml").read_text(encoding="utf-8"))
    assert "migration:contract" in {label["name"] for label in labels}


def test_the_pr_workflow_starts_on_pull_request_with_no_third_party_action():
    workflow = load("pr.yml")
    assert set(workflow["on"]) == {"pull_request"}
    for job in workflow["jobs"].values():
        for step in job["steps"]:
            assert step.get("uses", "actions/").startswith("actions/"), step["uses"]


def pr_text_check(name: str) -> str:
    return next(step["run"] for step in load("pr.yml")["jobs"]["text"]["steps"] if step["name"] == name)


def test_one_failed_text_check_hides_no_other_and_labels_fail_nothing():
    first, *others = load("pr.yml")["jobs"]["text"]["steps"]
    assert "if" not in first
    assert {step["if"] for step in others} == {"${{ !cancelled() }}"}
    assert [step["name"] for step in others if step.get("continue-on-error")] == ["Labels by path"]


def test_the_pr_title_must_be_a_conventional_commit():
    code = pr_text_check("Title is a Conventional Commit")

    def verdict(title: str) -> bool:
        import os

        os.environ["TITLE"] = title
        try:
            exec(code, {})  # noqa: S102 - our own workflow's script
        except SystemExit:
            return False
        return True

    for good in ("feat: a thing", "fix(ui): a thing", "refactor(be)!: drop x", "ci: a [bracket] in it"):
        assert verdict(good), good
    for bad in ("Feat: a thing", "feature: x", "fix:x", "fix: ", "fix(): x", "fix(a b): x", "update stuff", ""):
        assert not verdict(bad), bad


def test_no_pull_request_can_skip_ci_on_its_merge_commit():
    code = pr_text_check("Title and body carry no skip marker")

    def verdict(title: str, body: str) -> bool:
        import os

        os.environ["TITLE"], os.environ["BODY"] = title, body
        try:
            exec(code, {})  # noqa: S102 - our own workflow's script
        except SystemExit:
            return False
        return True

    assert verdict("feat: a thing", "we skip CI flakes by fixing them")
    for marker in ("[skip ci]", "[ci skip]", "[no ci]", "[skip actions]", "[actions skip]", "skip-checks: true"):
        assert not verdict("fix: x", f"text {marker.upper()}")


def test_a_ci_triggered_deploy_of_what_staging_runs_applies_nothing():
    steps = DEPLOY["jobs"]["deploy"]["steps"]
    skip = _step_index(steps, "Skip a commit staging already runs")

    assert steps[skip]["if"] == "${{ github.event_name == 'workflow_run' }}"
    assert skip > _step_index(steps, "Resolve per-service image refs")
    for name in ("Validate plan (CRD schemas + policy pack)", "Pulumi up"):
        assert "env.ALREADY_DEPLOYED != 'true'" in steps[_step_index(steps, name)]["if"]
    assert '"$program" = "$DEPLOY_SHA"' in steps[skip]["run"]
    assert 'pulumi stack tag set deployed-commit "$DEPLOY_SHA"' in steps[_step_index(steps, "Pulumi up")]["run"]
    assert "if" not in steps[_step_index(steps, "Smoke check")]


def test_source_maps_are_uploaded_after_ci_by_a_workflow_nothing_waits_on():
    workflow = load("sourcemaps.yml")
    job = workflow["jobs"]["upload"]

    assert workflow["on"]["workflow_run"]["workflows"] == ["CI"]
    green_push = {
        "event_name": "workflow_run",
        "repository": "acme/grid",
        "event": {
            "workflow_run": {"conclusion": "success", "event": "push", "head_repository": {"full_name": "acme/grid"}}
        },
    }
    assert evaluate(job["if"], github=green_push)
    for change in ({"event": "merge_group"}, {"conclusion": "failure"}):
        run = green_push["event"]["workflow_run"] | change
        assert evaluate(job["if"], github=green_push | {"event": {"workflow_run": run}})
    assert "gh-readonly-queue/**" in workflow["on"]["workflow_run"]["branches"]
    for change in (
        {"event": "pull_request"},
        {"conclusion": "cancelled"},
        {"head_repository": {"full_name": "fork/x"}},
    ):
        run = green_push["event"]["workflow_run"] | change
        assert not evaluate(job["if"], github=green_push | {"event": {"workflow_run": run}})
    assert "POSTHOG_CLI_API_KEY" not in json.dumps(JOBS)  # no job of CI holds the key any more


def test_the_upload_runs_the_cli_the_build_injected_with():
    steps = load("sourcemaps.yml")["jobs"]["upload"]["steps"]
    upload = next(s for s in steps if s.get("name") == "Upload to PostHog")
    fetch = next(s for s in steps if s.get("name") == "Fetch the run's source maps")
    assert "continue-on-error" not in fetch
    assert fetch["if"] == upload["if"] == "steps.maps.outputs.exported == 'true'"

    assert "POSTHOG_CLI_VERSION" not in upload["env"]
    assert "contents/apps/workspace/package.json?ref=$RELEASE_VERSION" in upload["run"]
    assert """.devDependencies["@posthog/cli"]""" in upload["run"]
    assert "--release-name workspace-ui" in upload["run"] and '--release-version "$RELEASE_VERSION"' in upload["run"]


def test_only_the_pushed_frontend_build_exports_its_source_maps():
    push = next(s for s in JOBS["image-push"]["steps"] if s.get("uses") == "./.github/actions/build-image")
    pull_request = next(s for s in JOBS["image"]["steps"] if s.get("uses") == "./.github/actions/build-image")

    assert push["with"]["export-sourcemaps"] == "${{ matrix.name == 'frontend' }}"
    assert "export-sourcemaps" not in pull_request["with"]


def test_both_frontend_builds_start_from_turbopack_cache_and_only_a_push_writes_it():
    for job in ("image", "image-push"):
        build = next(s for s in JOBS[job]["steps"] if s.get("uses") == "./.github/actions/build-image")
        assert build["with"]["next-cache"] == "${{ matrix.name == 'frontend' }}", job

    action = yaml.safe_load((WORKFLOWS.parent / "actions/build-image/action.yml").read_text())
    steps = action["runs"]["steps"]
    builds = [s for s in steps if "docker/build-push-action" in s.get("uses", "")]
    assert {s["with"].get("build-contexts") for s in builds} == {"${{ steps.seed.outputs.context }}"}
    seed = next(s for s in steps if s.get("id") == "seed")
    assert "@$digest" in seed["run"]
    keep = next(s for s in builds if s["with"].get("target") == "next-cache")
    assert keep["if"] == "inputs.next-cache == 'true' && inputs.push == 'true' && steps.seed.outputs.fresh != 'true'"


def test_the_local_stack_job_opens_the_pages_with_both_sets_of_flags_on_the_real_file_service():
    assert [half["flags"] for half in JOBS["chat-path"]["strategy"]["matrix"]["include"]] == ["usual", "all"]
    assert JOBS["chat-path"]["env"]["LOCAL_STACK_FILES"] == "real"
    assert "task local:check -- ${{ matrix.flags }}" in [step.get("run") for step in JOBS["chat-path"]["steps"]]


def test_a_cancelled_local_stack_job_does_not_wait_for_the_build_it_started():
    stop = next(step for step in JOBS["chat-path"]["steps"] if step.get("run") == "task local:down")
    assert stop["if"] == "${{ !cancelled() }}"


def test_the_local_stack_job_builds_with_the_settings_turbopack_cache_was_written_with():
    dockerfile = (WORKFLOWS.parents[1] / "apps/workspace/deploy/Dockerfile").read_text(encoding="utf-8")
    written_with = re.findall(r"^\s*&& (?:(\w+)=(\S+) )bun run build\b", dockerfile, flags=re.MULTILINE)

    assert written_with
    assert dict(written_with).items() <= JOBS["chat-path"]["env"].items()


@pytest.mark.parametrize("variables", [{}, {"CI_RUNNER": "dev-cluster"}], ids=["github", "cluster"])
def test_a_job_waits_for_everything_it_started_beside_its_steps(variables):
    for name, job in JOBS.items():
        runs = "\n".join(step.get("run", "") for step in job.get("steps", []) if _may_run(step, variables))
        started = re.findall(r"ci/beside\.sh start (\S+)", runs)
        assert sorted(started) == sorted(re.findall(r"ci/beside\.sh wait (\S+)", runs)), name


@pytest.mark.parametrize(
    ("command", "code"),
    [("echo fetched", 0), ("echo refused >&2; exit 7", 7), ("echo killed; kill -9 $PPID", 137)],
)
def test_what_ran_beside_the_steps_ends_the_waiting_step_as_it_ended_itself(tmp_path, command, code):
    def beside(*args: str) -> subprocess.CompletedProcess[str]:
        script = WORKFLOWS.parents[1] / "ci" / "beside.sh"
        env = {"PATH": os.environ["PATH"], "RUNNER_TEMP": str(tmp_path)}
        return subprocess.run(["bash", script, *args], env=env, capture_output=True, text=True, timeout=20, check=False)

    assert beside("start", "it", "bash", "-c", f"sleep 0.3; {command}").returncode == 0
    waited = beside("wait", "it")

    assert waited.returncode == code
    assert command.split()[1].rstrip(";") in waited.stdout
    assert beside("wait", "another").returncode == 2


def test_every_ci_job_runs_the_node_version_the_repository_pins():
    pinned = (WORKFLOWS.parents[1] / ".node-version").read_text(encoding="utf-8").strip()

    assert re.fullmatch(r"\d+\.\d+\.\d+", pinned)
    for name, job in JOBS.items():
        for step in job.get("steps", []):
            if "actions/setup-node" in step.get("uses", ""):
                assert step["with"] == {"node-version-file": ".node-version"}, name


def test_claude_runs_only_where_a_mention_can_start_it_and_one_ai_review_remains():
    workflows = WORKFLOWS
    claude = yaml.safe_load((workflows / "claude.yml").read_text())
    assert set(claude[True]) == {"issue_comment", "issues"}
    assert not (workflows / "claude-code-review.yml").exists()


def test_dependabot_auto_merge_waits_for_ci_ok_and_starts_the_push_run():
    workflow = yaml.safe_load((WORKFLOWS / "dependabot-auto-merge.yml").read_text())
    job = workflow["jobs"]["enable"]
    assert "dependabot[bot]" in job["if"]
    assert workflow["permissions"] == {}
    assert job["steps"][0]["with"]["ref"] == "${{ github.event.pull_request.base.sha }}"
    steps = {step.get("name"): step for step in job["steps"]}
    enable = steps["Turn on auto-merge"]
    lines = [line.strip() for line in enable["run"].splitlines()]
    merge = next(i for i, line in enumerate(lines) if "gh pr merge --auto --squash" in line)
    guard = lines.index('if [ "$ci_ok_required" != "true" ]; then')
    assert "python3 ci/dependabot_merge.py rules" in lines[guard - 2]
    assert lines[guard + 2] == "exit 0" and lines[guard + 3] == "fi"
    assert guard < merge
    assert enable["env"]["MERGE_TOKEN"] == "${{ secrets.DEPENDABOT_MERGE_TOKEN }}"
    assert lines[merge].startswith('GH_TOKEN="$MERGE_TOKEN" gh pr merge')
    approve = next(line for line in lines if "gh pr review --approve" in line)
    assert approve.startswith('GH_TOKEN="$MERGE_TOKEN" gh pr review')
    assert enable["if"] == "steps.decide.outputs.merge == 'true'"
    disable = steps["Turn off auto-merge on an update a person must read"]
    assert disable["if"] == "always() && steps.decide.outputs.merge != 'true'"
    assert "gh pr merge --disable-auto" in disable["run"]
    assert "ASK_THE_OWNER" not in disable["run"]
    ask = steps["Ask the owner about a security fix that does not merge itself"]
    assert ask["if"] == "steps.decide.outputs.ask == 'true'"


def test_a_failed_update_is_tried_again_before_it_asks_a_person():
    job = yaml.safe_load((WORKFLOWS / "dependabot-auto-merge.yml").read_text())["jobs"]["broken"]
    assert "workflow_run.run_attempt == 1" in job["if"]
    assert "workflow_run.actor.login == 'dependabot[bot]'" in job["if"]
    assert "workflow_run.head_repository.full_name == github.repository" in job["if"]
    checkout, again, ask = job["steps"]
    assert "ref" not in checkout["with"]
    assert "gh run rerun" in again["run"] and "--failed" in again["run"]
    assert '["success", "cancelled", "held"]' in ask["if"]
    assert again["run"].index("conclusion=held") < again["run"].index("gh run rerun")
    assert ask["run"] == 'bash -c "$ASK_THE_OWNER"'


def test_only_the_robot_asks_a_person_for_a_dependency_update():
    lines = (ROOT / ".github" / "CODEOWNERS").read_text(encoding="utf-8").splitlines()
    rules = [line.split() for line in lines if line and not line.startswith("#")]
    assert rules[0][0] == "*" and rules[0][1].startswith("@")
    unowned = {pattern for pattern, *owners in rules if not owners}
    manifests = {
        "bun": {"package.json", "bun.lock"},
        "uv": {"pyproject.toml", "uv.lock"},
        "cargo": {"Cargo.toml", "Cargo.lock"},
        "docker": {"Dockerfile"},
    }
    updates = yaml.safe_load((ROOT / ".github" / "dependabot.yml").read_text(encoding="utf-8"))["updates"]
    for ecosystem in {update["package-ecosystem"] for update in updates} - {"github-actions"}:
        assert manifests[ecosystem] <= unowned, ecosystem


def test_the_named_test_files_reach_every_path_their_suite_runs():
    paths = yaml.safe_load((WORKFLOWS.parents[1] / "taskfiles/backend.yml").read_text(encoding="utf-8"))
    step = next(s for s in JOBS["backend-affected"]["steps"] if s.get("id") == "affected")
    roots = dict(re.findall(r"(\w+)\) root='([^']+)'", step["run"]))
    for suite, value in paths["vars"]["TESTMON_PATHS"]["map"].items():
        for path in value.split():
            if (WORKFLOWS.parents[1] / path).is_dir():
                assert re.match(roots[suite], path.rstrip("/") + "/"), (suite, path)


def _previews(
    event: str = "pull_request",
    *,
    private: bool,
    labels: tuple = (),
    infra: str = "true",
    slow: tuple = ("infra-preview",),
    head: str = "acme/grid",
    actor: str = "someone",
) -> bool:
    pull_request = {"head": {"repo": {"full_name": head}}, "labels": [{"name": name} for name in labels]}
    payload = {"repository": {"private": private}, "pull_request": pull_request if event == "pull_request" else {}}
    github = {"event_name": event, "actor": actor, "repository": "acme/grid", "event": payload}
    needs = {"changes": {"outputs": {"infra": infra, "slow": json.dumps(slow if infra == "true" else [])}}}
    return bool(evaluate(CI["jobs"]["infra-preview"]["if"], github=github, needs=needs))


def test_a_public_repository_previews_the_infra_changes_of_its_own_branches_that_owe_a_preview():
    assert _previews(private=False)
    assert not _previews(private=False, slow=()), "a light run leaves the preview to the deploy's own plan"
    assert not _previews(private=False, infra="false", labels=("infra:preview",))
    assert not _previews("workflow_dispatch", private=False)
    assert not _previews("push", private=False)
    assert "infra-preview" in CI["jobs"]["ci-ok"]["needs"]


def test_a_private_repository_previews_only_when_asked():
    labels = yaml.safe_load((WORKFLOWS.parent / "labels.yml").read_text(encoding="utf-8"))

    assert "infra:preview" in {label["name"] for label in labels}
    assert not _previews(private=True)
    assert _previews(private=True, labels=("infra:preview",))
    assert _previews(private=True, labels=("infra:preview",), infra="false"), "a tier that passed before is no excuse"
    assert _previews("workflow_dispatch", private=True)
    assert not _previews("push", private=True)


@pytest.mark.parametrize("private", [True, False])
def test_no_preview_runs_a_forks_or_dependabots_program(private):
    asked = {"private": private, "labels": ("infra:preview",)}

    assert not _previews(head="fork/grid", **asked)
    assert not _previews(actor="dependabot[bot]", **asked)


def _builds(workflow: str, job: str, *, private: bool, labels: tuple = (), event: str = "pull_request") -> bool:
    payload = {"repository": {"private": private}, "pull_request": {"labels": [{"name": name} for name in labels]}}
    github = {"event_name": event, "ref": "refs/heads/develop", "event": payload}
    needs = {"changes": {"outputs": {"depth": "full", "build": BUILD}}}
    return bool(evaluate(load(workflow)["jobs"][job]["if"], github=github, needs=needs))


@pytest.mark.parametrize(
    ("workflow", "job"), [("ci.yml", "image"), ("ci-runner-image.yml", "build"), ("ci-buildkit-image.yml", "build")]
)
def test_a_private_repositorys_pull_request_builds_an_image_only_when_labelled(workflow, job):
    assert _builds(workflow, job, private=False)
    assert not _builds(workflow, job, private=True)
    assert not _builds(workflow, job, private=True, labels=("dependencies",))
    assert _builds(workflow, job, private=True, labels=("ci:full",))
    assert not _builds(workflow, job, private=True, labels=("ci:full",), event="push")


def _reports(results: dict, *, event: str = "push", ref: str = "refs/heads/develop") -> bool:
    job = JOBS["report-unpublished"]
    needs = {name: Ctx(result=results.get(name, "success"), outputs={}) for name in job["needs"]}
    return bool(evaluate(job["if"], github={"event_name": event, "ref": ref}, needs=needs))


@pytest.mark.parametrize("red", ["image-push", "publish", "release-notes-publish"])
@pytest.mark.parametrize("result", ["failure", "cancelled"])
def test_develop_left_without_images_is_reported(red, result):
    assert _reports({red: result, "publish": "skipped"} if red != "publish" else {red: result})


def test_nothing_else_is_reported_as_unpublished_images():
    assert not _reports({})
    assert not _reports({"publish": "skipped", "image-push": "skipped"})
    assert not _reports({"image-push": "failure"}, event="pull_request")
    assert not _reports({"image-push": "failure"}, ref="refs/heads/release/x")


@pytest.mark.parametrize(("open_issue", "command"), [("", "issue create"), ("7", "issue comment 7")])
def test_the_report_keeps_to_one_issue(tmp_path, open_issue, command):
    job = JOBS["report-unpublished"]
    gh = tmp_path / "gh"
    listed = json.dumps([{"number": int(open_issue), "title": job["env"]["TITLE"]}] if open_issue else [])
    gh.write_text(f'#!/bin/sh\n[ "$2" = list ] && {{ echo \'{listed}\'; exit; }}\necho "$*" >> calls\n', "utf-8")
    gh.chmod(0o755)
    env = os.environ | {"PATH": f"{tmp_path}:{os.environ['PATH']}", "TITLE": job["env"]["TITLE"]}
    env |= {"GITHUB_SHA": "a" * 40, "RUN": "https://example.test/run"}

    subprocess.run(["bash", "-c", job["steps"][0]["run"]], cwd=tmp_path, env=env, check=True)

    assert (tmp_path / "calls").read_text(encoding="utf-8").startswith(command)
    assert job["permissions"] == {"issues": "write"}


def _stubs(root: Path, stubs: dict[str, str]) -> None:
    for name, body in stubs.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
        path.chmod(0o755)


def _history(root: Path, *messages: str) -> list[str]:
    env = os.environ | dict.fromkeys(("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"), "t")
    env |= dict.fromkeys(("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"), "t@t")
    env |= {"GIT_CONFIG_GLOBAL": os.devnull}

    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=root, env=env, check=True, capture_output=True, text=True).stdout

    git("init", "-q", "-b", "develop")
    heads = []
    for message in messages:
        if message.startswith("merge:"):
            git("checkout", "-q", "-b", f"branch-{len(heads)}")
            git("commit", "-q", "--allow-empty", "-m", "on the branch")
            git("checkout", "-q", "develop")
            git("merge", "-q", "--no-ff", f"branch-{len(heads)}", "-m", message)
        else:
            git("commit", "-q", "--allow-empty", "-m", message)
        heads.append(git("rev-parse", "HEAD").strip())
    return heads


def _resolve_step(
    root: Path, *, head: str, published: list[str], run_id: str = "", tag: str = ""
) -> tuple[int, list[str], str]:
    steps = DEPLOY["jobs"]["deploy"]["steps"]
    step = next(s for s in steps if s.get("name") == "Resolve per-service image refs")
    (root / "published").write_text("".join(f"{image}\n" for image in published), encoding="utf-8")
    flags = "$CMS_ENABLED $CODE_RUNNER_ENABLED $BROWSER_RENDERER_ENABLED"
    _stubs(
        root,
        {
            "scripts/verify-image-tag.sh": f'echo "$2 {flags}" >> asked\ngrep -qx "$2" published',
            "scripts/resolve-image-refs.sh": 'echo "BACKEND_IMAGE_REF=$DEPLOY_SHA"',
            ".pulumi/bin/pulumi": "exit 0",
        },
    )
    env = os.environ | {"HOME": str(root), "RUN_ID": run_id, "EXPLICIT_TAG": tag, "DEPLOY_SHA": head}
    env |= {"IMAGE_TAG": tag or f"sha-{head}", "GITHUB_REPOSITORY_OWNER": "acme", "GITHUB_ENV": str(root / "env")}
    code = subprocess.run(["bash", "-e", "-c", step["run"]], cwd=root, env=env, check=False).returncode
    asked, handed = (root / "asked"), (root / "env")
    return (
        code,
        asked.read_text(encoding="utf-8").splitlines() if asked.exists() else [],
        handed.read_text(encoding="utf-8") if handed.exists() else "",
    )


SKIPPED = ["[skip ci]", "[ci skip]", "[no ci]", "[skip actions]", "[actions skip]"]


@pytest.mark.parametrize("marker", SKIPPED)
def test_a_hand_deploy_steps_over_a_commit_ci_never_ran_on(tmp_path, marker):
    built, skipped = _history(tmp_path, "feat: a change", f"docs: keep the German {marker}")

    code, asked, handed = _resolve_step(tmp_path, head=skipped, published=[f"sha-{built}"])

    assert code == 0 and asked == [f"sha-{built} true true true"]
    assert handed == f"IMAGE_TAG=sha-{built}\nBACKEND_IMAGE_REF={built}\n"


def test_a_hand_deploy_finds_the_merge_commit_and_not_the_branch_it_brought_in(tmp_path):
    *_, merged, skipped = _history(tmp_path, "feat: a change", "merge: a branch", "docs: German [skip ci]")

    code, asked, _ = _resolve_step(tmp_path, head=skipped, published=[f"sha-{merged}"])

    assert code == 0 and asked == [f"sha-{merged} true true true"]


@pytest.mark.parametrize(
    "messages",
    [["feat: built", "feat: its build failed"], ["feat: built", "feat: its build failed", "docs: x [skip ci]"]],
    ids=["the head", "under a skipped commit"],
)
def test_a_failed_build_is_not_stepped_over(tmp_path, messages):
    commits = _history(tmp_path, *messages)

    code, asked, handed = _resolve_step(tmp_path, head=commits[-1], published=[f"sha-{commits[0]}"])

    assert code != 0 and handed == ""
    assert asked == [f"sha-{commits[1]} true true true"]


@pytest.mark.parametrize(("run_id", "tag"), [("", "sha-old"), ("5", "")], ids=["an explicit tag", "after CI"])
def test_a_deploy_of_a_named_image_keeps_the_commit_and_the_tag_it_was_given(tmp_path, run_id, tag):
    built, head = _history(tmp_path, "feat: a change", "docs: x [skip ci]")

    code, _, handed = _resolve_step(tmp_path, head=head, published=[tag or f"sha-{head}"], run_id=run_id, tag=tag)

    assert code == 0 and handed == f"BACKEND_IMAGE_REF={head}\n"


FOLLOWERS = {
    ("deploy.yml", "deploy"),
    ("release-note-translations.yml", "keep"),
    ("sourcemaps.yml", "upload"),
}


def _guard_step(workflow: str, job: str) -> tuple[int, dict]:
    steps = load(workflow)["jobs"][job]["steps"]
    index = _step_index(steps, "Require the run's commit to be on develop")
    return index, steps[index]


def test_every_follower_of_ci_checks_the_runs_commit_first():
    run = {"head_branch": "develop", "conclusion": "success", "event": "push", "head_repository": {"full_name": "a/b"}}
    claiming = {"event_name": "workflow_run", "repository": "a/b", "event": {"workflow_run": run}}
    following = {
        (path.name, name)
        for path in WORKFLOWS.glob("*.yml")
        if "develop" in (load(path.name)["on"].get("workflow_run") or {}).get("branches", [])
        for name, job in load(path.name)["jobs"].items()
        if evaluate(job.get("if", "true"), github=claiming)
    }
    assert following == FOLLOWERS
    for workflow, job in FOLLOWERS:
        index, step = _guard_step(workflow, job)
        steps = load(workflow)["jobs"][job]["steps"]
        fetching = [i for i, s in enumerate(steps) if "uses" in s]
        assert index < min(fetching), f"{workflow}: nothing is fetched before the check"
        assert "continue-on-error" not in step
        assert evaluate(step["if"], github=claiming), workflow
        assert step["run"] == _guard_step("deploy.yml", "deploy")[1]["run"], f"{workflow} checks something else"


@pytest.mark.parametrize(
    ("status", "api", "passes"),
    [
        ("ahead", 0, True),
        ("identical", 0, True),
        ("behind", 0, False),
        ("diverged", 0, False),
        ("", 0, False),
        ("ahead", 1, False),
    ],
)
def test_only_a_commit_of_the_develop_branch_passes(tmp_path, status, api, passes):
    step = _guard_step("deploy.yml", "deploy")[1]
    head, tip = "a" * 40, "b" * 40
    gh = f"""case "$2" in
  repos/acme/grid/git/ref/heads/develop) echo {tip} ;;
  repos/acme/grid/compare/{head}...{tip}) printf '%s' '{status}'; exit {api} ;;
  *) exit 2 ;;
esac"""
    _stubs(tmp_path, {"bin/gh": gh})
    env = os.environ | {"PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}", "GITHUB_REPOSITORY": "acme/grid"}

    code = subprocess.run(["bash", "-e", "-c", step["run"]], env=env | {"HEAD_SHA": head}, check=False).returncode

    assert (code == 0) is passes


def _preview_token(*, private: bool, preview: str, deploy: str = "deploy-token") -> str:
    step = JOBS["infra-preview"]["steps"][-1]
    secrets = {"PULUMI_PREVIEW_TOKEN": preview, "PULUMI_ACCESS_TOKEN": deploy}
    github = {"event": {"repository": {"private": private}}}
    return evaluate(step["env"]["PULUMI_ACCESS_TOKEN"], secrets=secrets, github=github)


def test_a_private_repositorys_preview_never_gets_the_deploy_token():
    assert _preview_token(private=True, preview="") == ""
    assert _preview_token(private=True, preview="preview-token") == "preview-token"
    assert _preview_token(private=False, preview="preview-token") == "preview-token"
    assert _preview_token(private=False, preview="") == "deploy-token"


@pytest.mark.parametrize(
    ("private", "token", "previews"), [("true", "", False), ("true", "t", True), ("false", "", True)]
)
def test_a_private_repositorys_preview_refuses_without_its_own_token(tmp_path, private, token, previews):
    step = JOBS["infra-preview"]["steps"][-1]
    _stubs(tmp_path, {"scripts/preview-pull-request.sh": "touch previewed"})
    env = os.environ | {"HOME": str(tmp_path), "PRIVATE": private, "PULUMI_ACCESS_TOKEN": token}

    code = subprocess.run(["bash", "-e", "-c", step["run"]], cwd=tmp_path, env=env, check=False).returncode

    assert (code == 0) is previews and (tmp_path / "previewed").exists() is previews


def test_the_runbook_moves_every_secret_into_its_environment_and_limits_each_one():
    runbook = (ROOT / "docs" / "deployment" / "ci-environments.md").read_text(encoding="utf-8")
    moved = set(re.findall(r"\b([a-z-]+):([A-Z][A-Z0-9_]{3,})", runbook))
    moved |= {("image-release", name) for name in re.findall(r"\.(?:crt|key):(IMAGE_BUILDER_\w+)", runbook)}
    read = {
        (environment, secret)
        for (workflow, job), environment in ENVIRONMENTS.items()
        for secret in re.findall(r"secrets\.(\w+)", json.dumps(load(workflow)["jobs"][job]))
        if secret != "GITHUB_TOKEN"
    }
    assert read <= moved, f"no step moves {sorted(read - moved)}"
    limited = re.search(r"for env in ([a-z\- ]+); do\n\s+gh api -X PUT", runbook)[1].split()
    assert {environment for environment, _ in read} <= set(limited)
    assert 'deployment-branch-policies" -f name=develop' in runbook
    deleted = re.search(r"for name in ([A-Z_ ]+); do\n\s+gh secret delete", runbook)[1].split()
    assert set(deleted) <= {secret for _, secret in moved}


@pytest.mark.parametrize("result", ["failure", "cancelled"])
def test_a_commit_whose_image_build_fails_is_never_tagged_or_deployed_by_itself(result):
    publish = JOBS["publish"]
    needs = {name: Ctx(result="success") for name in publish["needs"]}
    push = {"event_name": "push"}

    assert evaluate(publish["if"], github=push, needs=needs)
    assert not evaluate(publish["if"], github=push, needs=needs | {"image-push": Ctx(result=result)})
    assert "image-push" in JOBS["ci-ok"]["needs"]
    gate = JOBS["ci-ok"]["steps"][0]["run"]
    failed = os.environ | {"NEEDS": json.dumps({"image-push": {"result": result}})}
    red = subprocess.run(["bash", "-c", gate], env=failed, check=False)
    assert red.returncode != 0
    run = GREEN_PUSH | {"conclusion": "failure"}
    assert not evaluate(DEPLOY["jobs"]["deploy"]["if"], github=_event("workflow_run", workflow_run=run))


def test_only_the_job_that_waits_for_every_build_writes_a_commits_tag():
    action = (ROOT / ".github/actions/build-image/action.yml").read_text(encoding="utf-8")
    writes = [name for name, job in JOBS.items() if any("imagetools" in step.get("run", "") for step in job["steps"])]

    assert writes == ["publish"]
    assert "type=raw,value=sha-" not in action and ":sha-$" not in action


def _plan_step(tmp_path: Path, plan_json: dict, allow: str) -> int:
    step = next(s for s in DEPLOY["jobs"]["deploy"]["steps"] if s.get("name", "").startswith("Validate plan"))
    (tmp_path / "scripts").mkdir()
    real = ROOT / "deploy/pulumi/scripts/summarize-plan.mjs"
    (tmp_path / "scripts/summarize-plan.mjs").write_text(real.read_text(encoding="utf-8"), encoding="utf-8")
    (tmp_path / "scripts/validate-crs.mjs").write_text("", encoding="utf-8")
    (tmp_path / "plan.json").write_text(json.dumps(plan_json), encoding="utf-8")
    pulumi = tmp_path / ".pulumi/bin/pulumi"
    pulumi.parent.mkdir(parents=True)
    pulumi.write_text('#!/bin/sh\n[ "$1" != preview ] || cat plan.json\n', encoding="utf-8")
    pulumi.chmod(0o755)
    images = ("BACKEND", "FRONTEND", "WEB", "CMS", "CODE_RUNNER", "BROWSER_RENDERER", "FILES", "GOTENBERG")
    env = os.environ | {f"{name}_IMAGE_REF": "x" for name in images}
    env |= {"HOME": str(tmp_path), "IMAGE_TAG": "x", "IMAGE_COMMITS": "{}", "POSTHOG_RELEASE_ID": ""}
    env |= {"ALLOW_STATE_LOSS": allow, "GITHUB_STEP_SUMMARY": str(tmp_path / "summary.md")}
    return subprocess.run(["bash", "-e", "-c", step["run"]], cwd=tmp_path, env=env, check=False).returncode


@pytest.mark.parametrize(
    ("op", "allow", "refused"),
    [("delete", "", True), ("replace", "", True), ("update", "", False), ("delete", "1", False)],
)
def test_the_staging_deploy_refuses_to_lose_data_before_it_applies(tmp_path, op, allow, refused):
    urn = "urn:pulumi:dev::grid-oib::kubernetes:core/v1:PersistentVolumeClaim::data"

    assert (_plan_step(tmp_path, {"steps": [{"op": op, "urn": urn}]}, allow) != 0) is refused


def test_the_staging_deploy_plans_under_the_same_policy_pack_before_it_applies():
    steps = DEPLOY["jobs"]["deploy"]["steps"]
    names = [step.get("name", "") for step in steps]
    planned = next(s for s in steps if s.get("name", "").startswith("Validate plan"))
    applied = steps[names.index("Pulumi up")]
    preview = (ROOT / "deploy/pulumi/scripts/preview-pull-request.sh").read_text(encoding="utf-8")

    for command in ("pulumi preview --policy-pack ./policy", "scripts/validate-crs.mjs", "scripts/summarize-plan.mjs"):
        assert command in planned["run"] and command in preview, command
    assert names.index(planned["name"]) < names.index("Pulumi up")
    assert applied["if"] == planned["if"]
    assert evaluate(planned["env"]["ALLOW_STATE_LOSS"], inputs={"allowStateLoss": True}) == "1"
    assert evaluate(planned["env"]["ALLOW_STATE_LOSS"]) == ""


# --- Where a job runs: GitHub's runners, or the dev cluster's (ADR-0184) ---

CLUSTER = {"CI_RUNNER": "dev-cluster"}
# deploy.yml has a switch of its own (DEPLOY_RUNNER); the other two build for Windows and macOS.
OUTSIDE_THE_RULE = {"deploy.yml", "archicad-addon.yml", "file-server.yml"}
CLUSTER_WORKFLOWS = sorted(path.name for path in WORKFLOWS.glob("*.yml") if path.name not in OUTSIDE_THE_RULE)
# A job holding one of these may move: the worst it can do is post on a pull request or an issue.
POSTING = {"pull-requests", "issues"}
DOCKER_ACTIONS = ("docker/",)
CONTAINER_ACTIONS = ("docker://", "google/osv-scanner-action/")
ON_GITHUB_BY_CHOICE = {
    ("files-proof.yml", "report"): "the alarm for a failing proof must not wait for our cluster",
    ("ci.yml", "browser-renderer"): "the container's own hardening, on the cluster path alone",
    ("ci.yml", "report-unpublished"): "the alarm for missing images must not wait for our cluster",
    ("ci.yml", "report-nightly"): "the alarm for a red night must not wait for our cluster",
    ("full-run-on-label.yml", "start"): "a person waits for it, and it needs only the GitHub CLI",
}
ROOT = WORKFLOWS.parents[1]
SCRIPT = re.compile(r"\b((?:ci|scripts|apps/files)/[\w./-]+\.sh)\b")
TASK = re.compile(r"\btask ([\w:-]+)")
DOCKER_OR_ROOT = re.compile(r"^(?!\s*#).*\b(docker|sudo)\b", re.M)
RUNNER_IMAGE_HAS_RUST = "rustup" in (ROOT / "deploy" / "ci-runner" / "Dockerfile").read_text(encoding="utf-8")
DOCKER_FREE_CALLS = ("ci/hatchet_engine.sh require-ran",)
CLUSTER_ONLY_STEPS = {
    "Start Qdrant from its binary",
    "Secret scan (gitleaks, the runner image's binary)",
    "Start the test stores from their binaries beside the next step",
    "The day Turbopack's cache is kept under",
    "Restore what Turbopack compiled on our runners",
    "The renderer's Chrome, out of its image, for a runner with no container runtime",
    "browser-renderer (allowlist; the container suites have a job of their own)",
}


def resolve(value: object, **context) -> object:
    text = str(value)
    return evaluate(text, **context) if text.startswith("${{") else text


def _tasks() -> dict[str, list]:
    tasks: dict[str, list] = {}
    for path in [ROOT / "Taskfile.yml", *sorted((ROOT / "taskfiles").glob("*.yml"))]:
        for name, task in (yaml.safe_load(path.read_text(encoding="utf-8")).get("tasks") or {}).items():
            tasks[name] = [*task.get("deps", []), *task.get("cmds", [])] if isinstance(task, dict) else []
    return tasks


TASKS = _tasks()


def _needs_docker(text: str, seen: frozenset = frozenset()) -> bool:
    text = text.replace("{{.FILE_SERVICE}}", "apps/files")
    text = re.sub(r"\\`[^`]*\\`", "", text)  # a command a message names, which no shell runs
    for call in DOCKER_FREE_CALLS:
        text = text.replace(call, "")
    if DOCKER_OR_ROOT.search(text):
        return True
    scripts = [ROOT / name for name in SCRIPT.findall(text) if (ROOT / name).is_file()]
    if any(DOCKER_OR_ROOT.search(path.read_text(encoding="utf-8")) for path in scripts):
        return True
    for name in set(TASK.findall(text)) - seen:
        calls = [cmd["task"] if isinstance(cmd, dict) and "task" in cmd else str(cmd) for cmd in TASKS.get(name, [])]
        if any(_needs_docker(f"task {call}" if call in TASKS else call, seen | {name}) for call in calls):
            return True
    return False


def chosen_runner(variables: dict, inputs: dict | None = None) -> str:
    return evaluate(PLAN["outputs"]["runner"], vars=variables, inputs=inputs or {})


def run_context(variables: dict, inputs: dict | None = None) -> dict:
    chosen = chosen_runner(variables, inputs)
    return {
        "vars": variables,
        "inputs": inputs or {},
        "needs": {"changes": {"outputs": {"runner": chosen}}},
        "runner": {"environment": "github-hosted" if chosen == "ubuntu-latest" else "self-hosted"},
    }


def lands_on(job: dict, variables: dict, inputs: dict | None = None, github: dict | None = None) -> str:
    return resolve(job["runs-on"], **run_context(variables, inputs), github=github or {})


def _may_run(step: dict, variables: dict, inputs: dict | None = None) -> bool:
    condition = str(step.get("if", "")).strip().removeprefix("${{").removesuffix("}}")
    if "||" in condition:
        return True
    of_the_runner = [
        part
        for part in condition.split("&&")
        if "runner.environment" in part and not re.search(r"\b(github|needs|matrix|steps|env)\.", part)
    ]
    return all(evaluate(part, **run_context(variables, inputs)) for part in of_the_runner)


def _runs_pull_request_code(job: dict) -> bool:
    steps = job.get("steps", [])
    checked_out = any(step.get("uses", "").startswith("actions/checkout@") for step in steps)
    return checked_out and any("run" in step or step.get("uses", "").startswith("./") for step in steps)


def github_only(workflow: dict, job: dict, variables: dict = CLUSTER) -> list[str]:
    reasons = []
    permissions = job.get("permissions", workflow.get("permissions")) or {}
    writes = {scope for scope, level in permissions.items() if level == "write"}
    if writes - POSTING:
        reasons.append(f"can write {sorted(writes - POSTING)}")
    elif writes and "pull_request" in workflow["on"] and _runs_pull_request_code(job):
        reasons.append("can write, beside the pull request's code")
    if "secrets." in json.dumps(job):
        reasons.append("reads a secret")
    if job.get("environment"):
        reasons.append("may read an environment's secrets")
    context = run_context(variables)
    if any(resolve(service.get("image", ""), **context) for service in (job.get("services") or {}).values()):
        reasons.append("a service container")
    if job.get("container") and resolve(job["container"].get("image", ""), **context):
        reasons.append("a job container")
    for step in job.get("steps", []):
        if step.get("uses", "").startswith(CONTAINER_ACTIONS):
            reasons.append(f"job setup pulls its image whatever the step's `if` says ({step['uses']})")
    return reasons + [reason for step in job.get("steps", []) for reason in _step_reasons(step, variables)]


def _step_reasons(step: dict, variables: dict) -> list[str]:
    if not _may_run(step, variables):
        return []
    uses = step.get("uses", "")
    if uses.startswith("./.github/actions/"):
        action = yaml.safe_load((ROOT / uses / "action.yml").read_text(encoding="utf-8"))
        return [reason for inner in action["runs"].get("steps", []) for reason in _step_reasons(inner, variables)]
    if uses.startswith(DOCKER_ACTIONS):
        return [f"builds images ({uses})"]
    no_docker = resolve(step.get("env", {}).get("NO_DOCKER", "false"), **run_context(variables)) in (True, "true")
    if not no_docker and _needs_docker(step.get("run", "")):
        return [f"Docker or root in {step.get('name') or step['run'].splitlines()[0]!r}"]
    if not RUNNER_IMAGE_HAS_RUST and "task files:install" in step.get("run", ""):
        return ["a Rust toolchain, which the runner image does not carry"]
    return []


@pytest.mark.parametrize("workflow", CLUSTER_WORKFLOWS)
def test_a_job_runs_on_github_exactly_when_it_needs_what_the_cluster_lacks(workflow):
    loaded = load(workflow)
    for name, job in loaded["jobs"].items():
        chosen = ON_GITHUB_BY_CHOICE.get((workflow, name))
        reasons = github_only(loaded, job) or ([chosen] if chosen else [])
        if reasons:
            for event, github in EVENTS.items():
                landed = lands_on(job, CLUSTER, github=github)
                assert landed == "ubuntu-latest", f"{workflow} {name} on {event} could land on {landed}: {reasons}"
        else:
            assert lands_on(job, CLUSTER) == "dev-cluster", f"{workflow} {name} needs nothing the cluster lacks"
        assert lands_on(job, {}) == "ubuntu-latest", name


@pytest.mark.parametrize("workflow", CLUSTER_WORKFLOWS)
@pytest.mark.parametrize("inputs", [{}, {"runner": "as-configured"}], ids=["an event", "a hand run as configured"])
def test_with_ci_runner_unset_every_job_runs_on_github_as_before(workflow, inputs):
    for name, job in load(workflow)["jobs"].items():
        assert lands_on(job, {}, inputs) == "ubuntu-latest", name
        for service in (job.get("services") or {}).values():
            assert resolve(service["image"], **run_context({}, inputs)) == "qdrant/qdrant:v1.19.2", name
        cluster_only = {step["name"] for step in job["steps"] if not _may_run(step, {}, inputs)}
        assert cluster_only <= CLUSTER_ONLY_STEPS
    assert "pull_request_target" not in load(workflow)["on"]


@pytest.mark.parametrize("workflow", ["ci.yml", "testmon.yml", "files-proof.yml", "hatchet-engine.yml", "security.yml"])
def test_a_hand_run_takes_one_of_two_runners_and_may_overrule_the_variable(workflow):
    chosen = load(workflow)["on"]["workflow_dispatch"]["inputs"]["runner"]
    assert chosen["type"] == "choice"
    assert chosen["options"] == ["as-configured", "ubuntu-latest", "dev-cluster"]
    assert chosen["default"] == "as-configured"

    loaded = load(workflow)
    for name, job in loaded["jobs"].items():
        if not github_only(loaded, job) and (workflow, name) not in ON_GITHUB_BY_CHOICE:
            assert lands_on(job, {}, {"runner": "dev-cluster"}) == "dev-cluster", name
        assert lands_on(job, CLUSTER, {"runner": "ubuntu-latest"}) == "ubuntu-latest", name
        for service in (job.get("services") or {}).values():
            assert resolve(service["image"], **run_context({}, {"runner": "dev-cluster"})) == "", name
            assert resolve(service["image"], **run_context(CLUSTER, {"runner": "ubuntu-latest"})), name
        if job.get("container"):
            assert resolve(job["container"]["image"], **run_context({}, {"runner": "dev-cluster"})) == "", name
            assert resolve(job["container"]["image"], **run_context(CLUSTER, {"runner": "ubuntu-latest"})), name


def test_no_job_asks_the_variable_where_it_runs_once_the_plan_has_decided():
    for name, job in JOBS.items():
        if name != "changes":
            asked = "vars.CI_RUNNER" in json.dumps(job)
            assert not asked, f"{name}: read needs.changes.outputs.runner or runner.environment"


def test_a_hand_run_publishes_and_deploys_nothing():
    every_image = json.dumps([{"name": name} for name in ("backend", "frontend", "web")])
    pushed = plan(event="push", depth="full", build=every_image)
    by_hand = plan(event="workflow_dispatch", depth="full", build=every_image)

    assert runs("release-notes-publish", event="push", outputs=pushed)
    assert [job for job in PUBLISHING if runs(job, event="workflow_dispatch", outputs=by_hand)] == []
    followers = [
        (path.name, name, job)
        for path in WORKFLOWS.glob("*.yml")
        if "CI" in (load(path.name)["on"].get("workflow_run") or {}).get("workflows", [])
        for name, job in load(path.name)["jobs"].items()
    ]
    assert {"deploy.yml", "sourcemaps.yml"} <= {path for path, _, _ in followers}
    for conclusion in ("success", "failure"):
        run = {"event": "workflow_dispatch", "conclusion": conclusion, "head_repository": {"full_name": "acme/grid"}}
        github = {"event_name": "workflow_run", "repository": "acme/grid", "event": {"workflow_run": run}}
        for path, name, job in followers:
            assert not evaluate(job["if"], github=github), f"{path} {name} follows a hand run of CI"


def test_only_a_run_on_a_change_reports_the_required_check():
    name = JOBS["ci-ok"]["name"]

    for event in ("pull_request", "push", "merge_group", "schedule"):
        assert evaluate(name, github={"event_name": event}) == "CI OK"
    assert evaluate(name, github={"event_name": "workflow_dispatch"}) != "CI OK"
    assert [job.get("name") for job in JOBS.values()].count("CI OK") == 0


def test_the_cluster_path_swaps_each_container_for_the_runner_images_binary():
    for name, job in [*JOBS.items(), *load("testmon.yml")["jobs"].items()]:
        if not job.get("services"):
            continue
        start = [step for step in job["steps"] if step.get("name") == "Start Qdrant from its binary"]
        assert len(start) == 1 and evaluate(start[0]["if"], **run_context(CLUSTER)), name
        assert "QDRANT_HTTP_PORT=6333 bash scripts/qdrant-test-server.sh --start" in start[0]["run"]
        assert job["env"]["QDRANT_TEST_URL"].endswith(":6333"), name
        first_test = next(i for i, step in enumerate(job["steps"]) if "task " in step.get("run", ""))
        assert job["steps"].index(start[0]) < first_test, name
    assert resolve(JOBS["semgrep"]["container"]["image"], **run_context(CLUSTER)) == ""
    trivy = next(step for step in JOBS["trivy"]["steps"] if "trivy_scan.sh" in step.get("run", ""))
    assert resolve(trivy["env"]["NO_DOCKER"], **run_context(CLUSTER)) is True
    assert resolve(trivy["env"]["NO_DOCKER"], **run_context({})) is False


@pytest.mark.parametrize("workflow", CLUSTER_WORKFLOWS)
def test_no_step_that_may_run_on_the_cluster_names_a_command_only_github_has(workflow):
    loaded = load(workflow)
    for name, job in loaded["jobs"].items():
        if github_only(loaded, job):
            continue
        for step in job.get("steps", []):
            assert step.get("shell") != "python", f"{workflow} {name}: the runner image has python3 and no python"


def test_the_jobs_of_ci_that_stay_on_github_are_the_ones_that_must():
    hosted = {name for name, job in JOBS.items() if job["runs-on"] == "ubuntu-latest"}

    assert hosted == {"browser-renderer", "image", "infra-preview", "report-unpublished", "report-nightly"}


def test_the_plan_and_the_gate_go_where_the_run_goes_and_a_lost_plan_still_turns_the_gate_red():
    gate = JOBS["ci-ok"]

    assert PLAN["runs-on"] == PLAN["outputs"]["runner"]
    assert lands_on(gate, CLUSTER) == "dev-cluster"
    assert resolve(gate["runs-on"], needs={"changes": {"outputs": {}}}) == "ubuntu-latest"
    assert gate["if"] == "always()"


def test_what_repairs_the_cluster_never_runs_on_it():
    for workflow in ("deploy.yml", "ci-runner-image.yml", "ci-buildkit-image.yml"):
        for name, job in load(workflow)["jobs"].items():
            assert "CI_RUNNER" not in json.dumps(job), (
                f"{workflow} {name}: unset CI_RUNNER must not be needed to repair"
            )


def test_on_the_cluster_the_file_tests_need_no_daemon():
    files = JOBS["files"]

    assert resolve(files["env"]["FILES_TEST_STORES"], **run_context(CLUSTER)) == "binaries"
    assert resolve(files["env"]["FILES_TEST_STORES"], **run_context({})) == ""


def _ran(job: dict, variables: dict, shard: str) -> list[str]:
    matrix = {"matrix": {"shard": shard}}
    return [
        step["run"]
        for step in job["steps"]
        if "run" in step and ("if" not in step or evaluate(step["if"], **run_context(variables) | matrix))
    ]


@pytest.mark.parametrize("shard", ["skills", "looks", "rest"])
def test_the_runner_packages_run_the_same_suites_on_either_runner(shard):
    on_github, on_cluster = _ran(JOBS["runners"], {}, shard), _ran(JOBS["runners"], CLUSTER, shard)
    suites = ["task runner:test SHARD=${{ matrix.shard }}"]
    rest = ["task pkg:test:document-design"] if shard == "rest" else []

    assert [run for run in on_github if "test" in run] == (["task browser:test"] if rest else []) + suites + rest
    assert [run for run in on_cluster if "test" in run] == (["task browser:test:guard"] if rest else []) + suites + rest
    assert "bash ci/browser_renderer_chrome.sh" in on_cluster


def test_every_browser_renderer_suite_but_the_hardened_containers_runs_without_one():
    tasks = yaml.safe_load((ROOT / "taskfiles" / "code-runner.yml").read_text(encoding="utf-8"))["tasks"]
    suites = {path.name for path in (ROOT / "apps" / "browser-renderer" / "test").glob("*.test.mjs")}
    alone = {name for name in suites if f"test/{name}" in " ".join(tasks["browser:test:guard"]["cmds"])}

    assert "'test/*.test.mjs'" in " ".join(str(cmd) for cmd in tasks["browser:test"]["cmds"])
    assert suites - alone == {"renderer.test.mjs"}
    assert all("container.mjs" not in (ROOT / "apps/browser-renderer/test" / name).read_text() for name in alone)


def test_the_hardened_container_suites_leave_github_only_where_ci_runs_there_anyway():
    job = JOBS["browser-renderer"]

    def runs_them(*, variables: dict, event: str = "pull_request", changed: str = "true") -> bool:
        slow = ["browser-renderer"] if changed == "true" else []
        outputs = {"slow": json.dumps(slow), "runner": chosen_runner(variables)}
        return bool(evaluate(job["if"], github={"event_name": event}, needs={"changes": {"outputs": outputs}}))

    assert "task browser:test" in [step.get("run") for step in job["steps"]]
    assert runs_them(variables=CLUSTER)
    assert not runs_them(variables=CLUSTER, changed="false")
    assert not runs_them(variables=CLUSTER, event="schedule")
    assert not runs_them(variables={}), "the runners job runs them then"


def test_no_container_is_built_for_a_renderer_that_runs_as_a_process():
    tasks = yaml.safe_load((ROOT / "taskfiles" / "code-runner.yml").read_text(encoding="utf-8"))["tasks"]
    built = tasks["browser:image"]["cmds"]
    step = next(s for s in JOBS["runners"]["steps"] if "runner:test" in s.get("run", ""))

    assert built == [cmd for cmd in built if cmd.startswith('[ "${NO_DOCKER:-}" = true ] ||')]
    assert resolve(step["env"]["NO_DOCKER"], **run_context(CLUSTER)) is True
    assert resolve(step["env"]["NO_DOCKER"], **run_context({})) is False


def test_the_failure_proof_takes_its_stores_from_binaries_on_the_cluster():
    step = next(s for s in load("files-proof.yml")["jobs"]["proof"]["steps"] if "proof" in s.get("run", ""))

    assert resolve(step["env"]["NO_DOCKER"], **run_context(CLUSTER)) is True
    assert resolve(step["env"]["NO_DOCKER"], **run_context({})) is False


@pytest.mark.parametrize(
    ("variables", "inputs", "scan"),
    [({}, {}, "osv"), (CLUSTER, {}, "osv-binary"), (CLUSTER, {"runner": "ubuntu-latest"}, "osv")],
)
def test_the_dependency_scan_runs_once_on_either_runner(variables, inputs, scan):
    jobs = load("security.yml")["jobs"]
    inputs = {"runner": "as-configured"} | inputs

    assert [name for name in ("osv", "osv-binary") if evaluate(jobs[name]["if"], vars=variables, inputs=inputs)] == [
        scan
    ]


def test_on_the_cluster_the_local_stack_builds_from_what_it_compiled_itself():
    steps = JOBS["chat-path"]["steps"]
    fetch = next(step for step in steps if "pull_turbopack_cache.sh" in step.get("run", ""))
    restore = next(step for step in steps if step.get("id") == "turbopack")
    save = next(step for step in steps if step.get("name") == "Keep what Turbopack compiled")

    assert not _may_run(fetch, CLUSTER) and _may_run(fetch, {})
    assert _may_run(restore, CLUSTER) and not _may_run(restore, {})
    assert save["with"]["path"] == restore["with"]["path"] == "apps/workspace/.next/cache"

    def saves(event: str, matched: str, variables: dict = CLUSTER) -> object:
        restored = {"turbopack": {"outputs": {"cache-hit": "false", "cache-matched-key": matched}}}
        context = run_context(variables) | {
            "matrix": {"flags": "usual"},
            "github": {"event_name": event},
            "steps": restored,
        }
        return bool(evaluate(save["if"], **context))

    assert saves("push", "an-older-day") and saves("pull_request", "")
    assert not saves("pull_request", "an-older-day")
    assert not saves("push", "", variables={})


def test_the_file_service_binary_is_kept_apart_per_runner_image_and_by_what_it_is_built_from():
    steps = JOBS["chat-path"]["steps"]
    restore = next(step for step in steps if step.get("id") == "file-service")
    save = next(step for step in steps if step.get("name") == "Keep the file service for the next run")
    built = next(step for step in steps if step.get("uses") == "./.github/actions/setup-rust")

    assert "runner.environment == 'self-hosted' && 'cluster-'" in restore["with"]["key"]
    assert "'!apps/files/**/tests/**'" in restore["with"]["key"]
    assert built["if"] == "steps.file-service.outputs.cache-hit != 'true'"

    def saves(event: str, variables: dict) -> object:
        missed = {"file-service": {"outputs": {"cache-hit": "false"}}}
        context = run_context(variables) | {"matrix": {"flags": "usual"}, "github": {"event_name": event}}
        return evaluate(save["if"], steps=missed, **context)

    assert saves("push", {}) and not saves("pull_request", {})
    assert saves("push", CLUSTER) and saves("pull_request", CLUSTER)


def test_the_detector_sees_docker_inside_a_local_action():
    assert _step_reasons({"uses": "./.github/actions/build-image"}, CLUSTER)
    assert not _step_reasons({"uses": "./.github/actions/setup-python-env"}, CLUSTER)


def test_the_detector_sees_docker_behind_a_task_and_a_script():
    assert _needs_docker("task browser:test")
    assert _needs_docker("task runner:test")
    assert _needs_docker("task files:test:proof")
    assert _needs_docker("bash ci/hatchet_engine.sh start")
    assert not _needs_docker("task db:test:rls")
    assert not _needs_docker("bash scripts/qdrant-test-server.sh --start")
    assert not _needs_docker("bash ci/hatchet_engine.sh require-ran report.xml")


def test_the_engine_report_check_runs_without_docker(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "docker").write_text('#!/bin/sh\necho called >> "$CALLS"\nexit 99\n', encoding="utf-8")
    (bin_dir / "docker").chmod(0o755)
    report = tmp_path / "report.xml"
    report.write_text('<testsuite tests="1" skipped="0"><testcase name="t"/></testsuite>', encoding="utf-8")
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "CALLS": str(tmp_path / "calls.log")}

    subprocess.run(["bash", str(ROOT / "ci" / "hatchet_engine.sh"), "require-ran", str(report)], env=env, check=True)

    assert not (tmp_path / "calls.log").exists()


def test_the_trivy_scan_runs_the_binary_on_a_runner_without_docker(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for tool in ("trivy", "docker"):
        (bin_dir / tool).write_text(f'#!/bin/sh\necho "{tool} $*" >> "$CALLS"\n', encoding="utf-8")
        (bin_dir / tool).chmod(0o755)
    (tmp_path / "pins.txt").write_text("x@sha256:" + "0" * 64 + "\n", encoding="utf-8")
    calls = tmp_path / "calls.log"
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "TRIVY_VERSION": "0.0.0", "NO_DOCKER": "true", "CALLS": str(calls)}

    subprocess.run(["bash", str(ROOT / "ci" / "trivy_scan.sh"), "pins.txt"], cwd=tmp_path, env=env, check=True)

    log = calls.read_text(encoding="utf-8").splitlines()
    assert log and all(line.startswith("trivy ") for line in log)
    assert f"--ignorefile {tmp_path}/.trivyignore.yaml" in log[-1]


def test_the_trivy_scan_reads_a_built_image_from_its_archive(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for tool in ("trivy", "docker"):
        (bin_dir / tool).write_text(f'#!/bin/sh\necho "{tool} $*" >> "$CALLS"\n', encoding="utf-8")
        (bin_dir / tool).chmod(0o755)
    (tmp_path / "files-image.tar").write_bytes(b"layers")
    calls = tmp_path / "calls.log"
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "TRIVY_VERSION": "0.0.0", "CALLS": str(calls)}

    subprocess.run(
        ["bash", str(ROOT / "ci" / "trivy_scan.sh"), "--archive", "files-image.tar"], cwd=tmp_path, env=env, check=True
    )

    scan = calls.read_text(encoding="utf-8").splitlines()[-1]
    assert scan.startswith("docker run ") and f"-v {tmp_path}:/work:ro" in scan
    assert scan.endswith("--exit-code 1 --input /work/files-image.tar")


def test_the_file_service_image_is_scanned_before_any_job_can_push_it():
    for job in ("image", "image-push"):
        build = next(s for s in JOBS[job]["steps"] if s.get("uses") == "./.github/actions/build-image")
        assert build["with"]["scan"] == "${{ matrix.name == 'files' }}", job
    steps = yaml.safe_load((WORKFLOWS.parent / "actions/build-image/action.yml").read_text())["runs"]["steps"]
    scan = next(i for i, s in enumerate(steps) if "trivy_scan.sh --archive" in s.get("run", ""))
    assert steps[scan]["if"] == steps[scan - 1]["if"] == "inputs.scan == 'true'"
    assert "push" not in steps[scan - 1]["with"]
    assert [i for i, s in enumerate(steps) if s.get("with", {}).get("push")] == [scan + 1]


def test_the_file_service_crates_are_checked_before_they_are_linted():
    files = [s.get("run", "") for s in JOBS["files-lint"]["steps"]]
    assert files.index("task files:deny") < files.index("task files:lint")


def test_one_commit_publishes_its_sha_tag_once_across_branches():
    group = JOBS["publish"]["concurrency"]
    assert group == {"group": "publish-${{ github.sha }}", "cancel-in-progress": False}
    step = next(s for s in JOBS["publish"]["steps"] if s.get("name", "").startswith("Tag sha-"))
    assert "tags = [] if tagged else" in step["run"]  # an existing sha- tag is never rewritten
    assert 'f"{repo}@{source}"' in step["run"]  # tagged from the digest, not the movable inputs- name


GITHUB_LABEL_LIMITS = {"name": 50, "description": 100}


@pytest.mark.parametrize(
    "label",
    yaml.safe_load((WORKFLOWS.parent / "labels.yml").read_text(encoding="utf-8")),
    ids=lambda label: label["name"],
)
def test_every_label_fits_what_github_accepts(label):
    for field, limit in GITHUB_LABEL_LIMITS.items():
        assert len(label[field]) <= limit, f"{field} is {len(label[field])} characters, GitHub takes {limit}"
    assert re.fullmatch(r"[0-9a-fA-F]{6}", label["color"]), label["color"]


def test_the_label_sync_uses_the_labeler_v7_inputs_and_only_dry_runs_a_pull_request():
    workflow = load("labels.yml")
    step = next(s for s in workflow["jobs"]["sync"]["steps"] if "ghaction-github-labeler" in s.get("uses", ""))

    assert step["with"] == {
        "files": ".github/labels.yml",
        "skip-delete": True,
        "dry-run": "${{ github.event_name == 'pull_request' }}",
    }
    watched = [".github/labels.yml", ".github/workflows/labels.yml"]
    assert workflow["on"]["push"]["paths"] == watched
    assert workflow["on"]["pull_request"]["paths"] == watched
    assert evaluate(step["with"]["dry-run"], github={"event_name": "pull_request"})
    assert not evaluate(step["with"]["dry-run"], github={"event_name": "push"})
    assert not evaluate(step["with"]["dry-run"], github={"event_name": "workflow_dispatch"})


def test_no_cache_key_searches_the_whole_checkout():
    files = [*WORKFLOWS.glob("*.yml"), *WORKFLOWS.parent.glob("actions/*/action.yml")]
    keys = [(path.name, key) for path in files for key in re.findall(r"hashFiles\(([^)]*)\)", path.read_text())]

    assert keys
    assert [found for found in keys if re.search(r"'\*\*", found[1])] == []


def test_only_the_shard_with_the_tests_that_run_the_workspace_installs_its_packages():
    jobs = yaml.safe_load((WORKFLOWS / "ci.yml").read_text(encoding="utf-8"))["jobs"]
    for job in ("backend", "backend-affected"):
        installs = [step for step in jobs[job]["steps"] if "setup-workspace" in step.get("uses", "")]
        assert len(installs) == 1
        assert "matrix.shard" in installs[0]["if"], job


def test_only_the_setup_rust_action_keys_the_file_services_crates():
    own = [
        f"{path.name}: {step.get('name')}"
        for path in sorted(WORKFLOWS.glob("*.yml"))
        for job in load(path.name)["jobs"].values()
        for step in job.get("steps", [])
        if "files-crates-" in json.dumps(step.get("with", {}))
    ]
    assert not own, f"restore the crates with ./.github/actions/setup-rust, whose key the saving jobs use: {own}"


@pytest.mark.parametrize("workflow", ["archicad-addon.yml", "file-server.yml"])
def test_no_job_of_a_release_restores_a_cache_before_it_uploads_its_build(workflow):
    jobs = load(workflow)["jobs"].values()
    uses = [[step.get("uses", "") for step in job["steps"]] for job in jobs]
    uploading = [steps for steps in uses if any(one.startswith("actions/upload-artifact") for one in steps)]
    assert uploading, "a cache restored beside a build could change it before it is signed"
    assert [steps for steps in uploading if any(one.startswith("actions/cache") for one in steps)] == []


RELEASE = CLUSTER | {"RELEASE_RUNNER": "dev-release", "IMAGE_BUILDER": "tcp://builder:1234"}
THIS_REPOSITORY = {"full_name": "acme/grid"}


def _event(name: str, ref: str = "refs/heads/develop", **event) -> dict:
    return {"event_name": name, "ref": ref, "repository": "acme/grid", "event": event}


def _followed(event: str, head: str = "acme/grid", branch: str = "develop") -> dict:
    run = {"event": event, "conclusion": "success", "head_repository": {"full_name": head}, "head_branch": branch}
    return _event("workflow_run", workflow_run=run)


TRUSTED_EVENTS = {
    "a push to develop": _event("push"),
    "a push to prod": _event("push", "refs/heads/prod"),
    "the schedule": _event("schedule"),
    "the run after a push": _followed("push"),
    "a hand run of develop": _event("workflow_dispatch"),
}
UNTRUSTED_EVENTS = {
    "a push to a release branch": _event("push", "refs/heads/release/x"),
    "a hand run of a release branch": _event("workflow_dispatch", "refs/heads/release/x"),
    "the run after a release branch's push": _followed("push", branch="release/x"),
    "the run after a fork's push of its develop": _followed("push", "fork/grid"),
    "a pull request": _event("pull_request", "refs/pull/1/merge", pull_request={"head": {"repo": THIS_REPOSITORY}}),
    "a fork's pull request": _event(
        "pull_request", "refs/pull/1/merge", pull_request={"head": {"repo": {"full_name": "fork/grid"}}}
    ),
    "the merge queue": _event("merge_group", "refs/heads/gh-readonly-queue/develop/pr-1"),
    "a hand run of a branch": _event("workflow_dispatch", "refs/heads/feat/x"),
    "the run after a pull request's run": _followed("pull_request"),
    "the run after a fork's run": _followed("pull_request", "fork/grid"),
    "the run after a merge queue's run": _followed("merge_group"),
    "a comment": _event("issue_comment"),
    "an issue": _event("issues"),
}
EVENTS = TRUSTED_EVENTS | UNTRUSTED_EVENTS

RELEASE_JOBS = {
    ("ci.yml", "release-notes-publish"): "a push to develop",
    ("ci.yml", "image-push"): "a push to develop",
    ("ci.yml", "publish"): "a push to develop",
    ("sourcemaps.yml", "upload"): "the run after a push",
    ("release-note-translations.yml", "keep"): "the run after a push",
    ("promote.yml", "promote"): "a hand run of develop",
    ("workos-drift.yml", "drift"): "the schedule",
    ("ci-runner-image.yml", "push"): "a push to develop",
    ("deploy.yml", "deploy"): "the run after a push",
    ("deploy.yml", "deploy-prod"): "a push to prod",
}
PRIVILEGED_ON_GITHUB = {
    ("ci-buildkit-image.yml", "push"): "builds the image builder itself, which a pool without Docker cannot",
    ("ci.yml", "infra-preview"): "runs the pull request's code with a Pulumi token",
    ("claude.yml", "claude"): "works in the branch of the pull request it is asked on",
    ("dependabot-auto-merge.yml", "enable"): "the update brings the workflow file, and the merge token must not "
    "reach a machine that runs a pull request's code",
    ("dependabot-auto-merge.yml", "broken"): "waits up to 90 minutes, which would hold one of three release runners",
    ("files-proof.yml", "report"): "the alarm must not wait for our cluster",
    ("full-run-on-label.yml", "start"): "acts on a pull request's run, and the release runners take only trusted ones",
    ("security.yml", "osv"): "a Docker action",
}
OTHER_PLATFORMS = {"archicad-addon.yml", "file-server.yml"}
ALL_WORKFLOWS = sorted(path.name for path in WORKFLOWS.glob("*.yml"))
EVERY_JOB = [(name, job) for name in ALL_WORKFLOWS for job in load(name)["jobs"]]


def _runs_on_release(
    workflow: str, job: str, event: str, variables: dict = RELEASE, inputs: dict | None = None
) -> bool:
    loaded = load(workflow)["jobs"][job]
    github = EVENTS[event]
    if "RELEASE_RUNNER" not in str(loaded["runs-on"]) and "dev-release" not in json.dumps(loaded):
        return False
    if lands_on(loaded, variables, inputs, github=github) != "dev-release":
        return False
    trigger = github["event_name"]
    if trigger not in load(workflow)["on"]:
        return False
    condition = str(loaded.get("if", ""))
    if not condition or "needs." in condition:
        return True
    return bool(evaluate(condition, github=github, inputs=inputs or {}))


BOTH_STACKS = {"target": "both"}


@pytest.mark.parametrize(("workflow", "job"), EVERY_JOB)
def test_no_unmerged_code_reaches_the_release_runners(workflow, job):
    reached = [event for event in UNTRUSTED_EVENTS if _runs_on_release(workflow, job, event, inputs=BOTH_STACKS)]

    assert not reached, f"{workflow} {job} would run on the release runners for {reached}"


@pytest.mark.parametrize(("workflow", "job"), sorted(RELEASE_JOBS))
def test_a_release_job_moves_to_the_release_runners_and_back_with_the_variable(workflow, job):
    event = RELEASE_JOBS[workflow, job]
    loaded = load(workflow)["jobs"][job]

    assert _runs_on_release(workflow, job, event)
    for name, github in EVENTS.items():
        assert lands_on(loaded, {}, github=github) == "ubuntu-latest", name
        assert lands_on(loaded, CLUSTER, github=github) == "ubuntu-latest", name


@pytest.mark.parametrize(("workflow", "job"), EVERY_JOB)
def test_a_privileged_job_runs_on_the_release_runners_or_says_why_not(workflow, job):
    if workflow in OTHER_PLATFORMS:
        return
    loaded = load(workflow)
    permissions = loaded["jobs"][job].get("permissions", loaded.get("permissions")) or {}
    writes = {scope for scope, level in permissions.items() if level == "write"}
    privileged = "secrets." in json.dumps(loaded["jobs"][job]) or writes - POSTING

    if privileged and (workflow, job) not in PRIVILEGED_ON_GITHUB:
        assert (workflow, job) in RELEASE_JOBS, f"{workflow} {job}: give it a runner in RELEASE_JOBS or a reason"


ENVIRONMENTS = {
    ("ci.yml", "release-notes-publish"): "release-translate",
    ("ci.yml", "image-push"): "image-release",
    ("ci-runner-image.yml", "push"): "image-release",
    ("sourcemaps.yml", "upload"): "posthog-upload",
    ("release-note-translations.yml", "keep"): "release-bot",
    ("promote.yml", "promote"): "release-bot",
    ("workos-drift.yml", "drift"): "staging",
    ("claude.yml", "claude"): "claude",
    ("deploy.yml", "deploy"): "staging",
    ("deploy.yml", "deploy-prod"): "production",
}


@pytest.mark.parametrize(("workflow", "job"), EVERY_JOB)
def test_a_job_with_secrets_reads_them_from_an_environment(workflow, job):
    loaded = load(workflow)["jobs"][job]
    if workflow in OTHER_PLATFORMS or "secrets." not in json.dumps(loaded):
        return
    if (workflow, job) in {("ci.yml", "infra-preview"), ("dependabot-auto-merge.yml", "enable")} or workflow in {
        "files-proof.yml",
        "security.yml",
    }:
        return
    environment = loaded["environment"]
    name = resolve(environment["name"], github=EVENTS["a push to develop"])

    assert name == ENVIRONMENTS[workflow, job]
    if not job.startswith("deploy"):
        assert environment["deployment"] is False, "an environment for its secrets records no deployment"
    if "merge_group" in load(workflow)["on"]:
        for event in ("the merge queue", "a push to a release branch"):
            assert resolve(environment["name"], github=EVENTS[event]) == "no-secrets", event


def _upload_source_maps(tmp_path: Path, version: str) -> tuple[int, str]:
    steps = load("sourcemaps.yml")["jobs"]["upload"]["steps"]
    upload = next(step for step in steps if step.get("name") == "Upload to PostHog")
    calls = tmp_path / "npm.log"
    stubs = {
        "gh": 'printf "%s" "$PACKAGE_JSON"',
        "npm": f'echo "$*" >> "{calls}"; mkdir -p "$3/node_modules/.bin"; '
        'printf "#!/bin/sh\\n" > "$3/node_modules/.bin/posthog-cli"; chmod +x "$3/node_modules/.bin/posthog-cli"',
    }
    for name, body in stubs.items():
        (tmp_path / name).write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
        (tmp_path / name).chmod(0o755)
    env = os.environ | {"PATH": f"{tmp_path}:{os.environ['PATH']}", "RUNNER_TEMP": str(tmp_path)}
    env |= {"POSTHOG_CLI_API_KEY": "k", "POSTHOG_CLI_PROJECT_ID": "1", "RELEASE_VERSION": "f" * 40}
    env |= {"PACKAGE_JSON": json.dumps({"devDependencies": {"@posthog/cli": version}}), "GITHUB_REPOSITORY": "a/b"}
    done = subprocess.run(["bash", "-eo", "pipefail", "-c", upload["run"]], cwd=tmp_path, env=env, check=False)
    return done.returncode, calls.read_text(encoding="utf-8") if calls.exists() else ""


@pytest.mark.parametrize("version", ["0.20.3", "1.0.0-rc.1"])
def test_source_maps_upload_with_the_exact_cli_version_the_commit_pins(tmp_path, version):
    status, installed = _upload_source_maps(tmp_path, version)

    assert status == 0 and f"@posthog/cli@{version}" in installed


@pytest.mark.parametrize(
    "version",
    [
        "^0.20.3",
        "latest",
        "1.0",
        "file:../cli",
        "npm:other@1.0.0",
        "https://x.example/c.tgz",
        "1.0.0 --foreground-scripts",
    ],
)
def test_nothing_is_installed_for_a_version_that_is_not_exact(tmp_path, version):
    status, installed = _upload_source_maps(tmp_path, version)

    assert status != 0 and installed == ""


def test_the_workspace_pins_an_exact_posthog_cli():
    package = json.loads((ROOT / "apps/workspace/package.json").read_text(encoding="utf-8"))

    assert re.fullmatch(r"\d+\.\d+\.\d+", package["devDependencies"]["@posthog/cli"])


@pytest.mark.parametrize(("workflow", "job"), sorted(RELEASE_JOBS))
def test_a_release_job_restores_no_cache_a_pull_requests_pool_can_write(workflow, job):
    for step in load(workflow)["jobs"][job]["steps"]:
        assert not step.get("uses", "").startswith("actions/cache"), step
        if "setup-uv@" in step.get("uses", ""):
            assert step["with"]["enable-cache"] is False


DAEMON = re.compile(r"^(?!\s*#).*(\bsudo\b|\bdocker (run|build|save|load|compose|exec|pull|push)\b)", re.M)
BUILD_IMAGE = yaml.safe_load((ROOT / ".github/actions/build-image/action.yml").read_text(encoding="utf-8"))


@pytest.mark.parametrize(("workflow", "job"), sorted(RELEASE_JOBS))
def test_a_release_job_needs_no_docker_daemon_and_no_root(workflow, job):
    loaded = load(workflow)["jobs"][job]
    assert "services" not in loaded and "container" not in loaded
    for step in loaded["steps"]:
        scripts = [
            ROOT / step.get("working-directory", ".") / name
            for name in re.findall(r"[\w./-]+\.sh\b", step.get("run", ""))
        ]
        for text in [step.get("run", ""), *(path.read_text(encoding="utf-8") for path in scripts if path.is_file())]:
            assert not DAEMON.search(text), f"{step.get('name')}: {DAEMON.search(text)[0].strip()}"


def _builds_with(builder: str) -> dict[str, dict]:
    context = {"inputs": {"builder": builder}}
    steps = {step["name"]: step for step in BUILD_IMAGE["runs"]["steps"]}
    asked = {"Set up Docker Buildx": ("driver", "cache-binary"), "Build for the scan": ("load", "outputs")}
    return {name: {key: resolve(steps[name]["with"][key], **context) for key in keys} for name, keys in asked.items()}


def test_with_a_builder_the_build_needs_no_daemon_and_without_one_it_is_as_before():
    remote, local = _builds_with("tcp://builder:1234"), _builds_with("")

    assert remote["Set up Docker Buildx"]["driver"] == "remote"
    assert remote["Set up Docker Buildx"]["cache-binary"] is False
    assert remote["Build for the scan"]["load"] is False
    assert remote["Build for the scan"]["outputs"] == "type=docker,dest=scanned-image.tar"
    assert local["Set up Docker Buildx"]["driver"] == "docker-container"
    assert local["Build for the scan"]["load"] is True and local["Build for the scan"]["outputs"] == ""


def test_the_scan_of_a_built_image_reads_the_builders_archive_without_a_daemon(tmp_path):
    scan = next(s for s in BUILD_IMAGE["runs"]["steps"] if s.get("name", "").startswith("Vulnerabilities"))
    assert resolve(scan["env"]["NO_DOCKER"], inputs={"builder": "tcp://builder:1234"}) is True
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for tool in ("trivy", "docker"):
        (bin_dir / tool).write_text(f'#!/bin/sh\necho "{tool} $*" >> "$CALLS"\n', encoding="utf-8")
        (bin_dir / tool).chmod(0o755)
    (tmp_path / "ci").mkdir()
    (tmp_path / "ci" / "trivy_scan.sh").write_text((ROOT / "ci" / "trivy_scan.sh").read_text(), encoding="utf-8")
    (tmp_path / "scanned-image.tar").write_bytes(b"layers")
    calls = tmp_path / "calls.log"
    env = {"PATH": f"{bin_dir}:/usr/bin:/bin", "TRIVY_VERSION": "0.0.0", "NO_DOCKER": "true", "CALLS": str(calls)}

    subprocess.run(["bash", "-e", "-c", scan["run"]], cwd=tmp_path, env=env | {"IMAGE": "x"}, check=True)

    log = calls.read_text(encoding="utf-8").splitlines()
    assert log and all(line.startswith("trivy ") for line in log)
    assert log[-1].endswith(f"--input {tmp_path}/scanned-image.tar")


def test_only_a_push_on_a_self_hosted_runner_gets_the_builder_and_its_key():
    push = next(s for s in JOBS["image-push"]["steps"] if s.get("uses") == "./.github/actions/build-image")
    pull_request = next(s for s in JOBS["image"]["steps"] if s.get("uses") == "./.github/actions/build-image")

    assert not [key for key in pull_request["with"] if key.startswith("builder")]
    for environment, sent in (("self-hosted", "set"), ("github-hosted", "")):
        context = {"runner": {"environment": environment}, "vars": {"IMAGE_BUILDER": "set"}}
        secrets = {f"IMAGE_BUILDER_{part}": "set" for part in ("CA", "CERT", "KEY")}
        for key in ("builder", "builder-ca", "builder-cert", "builder-key"):
            assert resolve(push["with"][key], secrets=secrets, **context) == sent, key


def test_the_images_stay_on_github_until_there_is_a_builder():
    without = {key: value for key, value in RELEASE.items() if key != "IMAGE_BUILDER"}
    for workflow, job in (("ci.yml", "image-push"), ("ci-runner-image.yml", "push")):
        loaded = load(workflow)["jobs"][job]
        assert lands_on(loaded, without, github=EVENTS["a push to develop"]) == "ubuntu-latest", job


@pytest.mark.parametrize("job", ["deploy", "deploy-prod"])
def test_a_deploy_can_be_sent_to_github_while_the_cluster_is_down(job):
    loaded = DEPLOY["jobs"][job]
    github = EVENTS["a hand run of develop"]
    chosen = DEPLOY["on"]["workflow_dispatch"]["inputs"]["runner"]

    assert chosen["options"] == ["as-configured", "ubuntu-latest"] and chosen["default"] == "as-configured"
    assert lands_on(loaded, RELEASE, {"runner": "ubuntu-latest"}, github=github) == "ubuntu-latest"
    assert lands_on(loaded, RELEASE, {"runner": "as-configured"}, github=github) == "dev-release"
    overruled = RELEASE | {"DEPLOY_RUNNER": "ubuntu-latest"}
    assert lands_on(loaded, overruled, {"runner": "as-configured"}, github=github) == "ubuntu-latest"
    for elsewhere in ("dev-release", "dev-cluster"):
        named = RELEASE | {"DEPLOY_RUNNER": elsewhere}
        assert lands_on(loaded, named, github=github) == "dev-release"
        assert lands_on(loaded, CLUSTER | {"DEPLOY_RUNNER": elsewhere}, github=github) == "ubuntu-latest"


def _the_runners_own_guard_admits(github: dict) -> bool:
    trusted = github["ref"] in ("refs/heads/develop", "refs/heads/prod")
    return trusted and github["event_name"] in ("push", "schedule", "workflow_run", "workflow_dispatch")


@pytest.mark.parametrize(("workflow", "job"), EVERY_JOB)
def test_the_release_runners_would_refuse_no_job_sent_to_them(workflow, job):
    for variables in (RELEASE, RELEASE | {"DEPLOY_RUNNER": "dev-release"}):
        refused = [
            name
            for name, github in EVENTS.items()
            if _runs_on_release(workflow, job, name, variables, BOTH_STACKS)
            and not _the_runners_own_guard_admits(github)
        ]
        assert not refused, f"{workflow} {job}: {refused}"


def test_the_runner_image_can_be_built_on_github_while_the_cluster_is_down():
    job = load("ci-runner-image.yml")["jobs"]["push"]
    github = EVENTS["a hand run of develop"]

    assert lands_on(job, RELEASE, {"runner": "as-configured"}, github=github) == "dev-release"
    assert lands_on(job, RELEASE, {"runner": "ubuntu-latest"}, github=github) == "ubuntu-latest"
