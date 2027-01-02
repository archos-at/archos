"""What the Mac and Windows workflows run per event, and that only a full run from develop publishes."""

import json
import re
import sys
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parent
sys.path[:0] = [str(TESTS), str(TESTS.parent / "ci")]

import native_builds  # noqa: E402
from test_ci_workflows import evaluate  # noqa: E402
from test_ci_workflows import github_only  # noqa: E402
from test_ci_workflows import load  # noqa: E402

PUBLISHING = {"archicad-addon": "CAD_RELEASE_PUBLISH", "file-server": "FILE_SERVER_RELEASE_PUBLISH"}
UPDATER_LIKE = "apps/cad-connector/src/cad_connector/any_module.py"
BILLED = re.compile(r"macos|windows")
RUNNERS = {"CI_RUNNER": "ours", "RELEASE_RUNNER": "trusted"}
DEVELOP = "refs/heads/develop"


def _event(folder, **repository):
    path = folder / "event.json"
    path.write_text(json.dumps({"repository": repository}), encoding="utf-8")
    return path


def _jobs_that_run(monkeypatch, tmp_path, workflow, *, event, ref, private):
    """The jobs GitHub would start, from the plan the script writes and the conditions the workflow holds."""
    output = tmp_path / "output"
    output.unlink(missing_ok=True)
    monkeypatch.setenv("GITHUB_EVENT_NAME", event)
    monkeypatch.setenv("GITHUB_EVENT_PATH", str(_event(tmp_path, private=private)))
    monkeypatch.setenv("GITHUB_REF", ref)
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    monkeypatch.setattr(sys, "argv", ["native_builds.py", workflow])
    monkeypatch.setattr(native_builds, "_changed", lambda _: list(native_builds.RELEVANT[workflow][:1]))
    monkeypatch.setattr(native_builds, "last_success", lambda *_, **__: None)
    for name in ("GITHUB_REPOSITORY", "GITHUB_TOKEN", "GITHUB_REF_NAME"):
        monkeypatch.setenv(name, "acme/grid")
    monkeypatch.setenv("GITHUB_WORKFLOW_REF", f"acme/grid/.github/workflows/{workflow}.yml@{ref}")
    native_builds.main()
    planned = dict(line.split("=", 1) for line in output.read_text(encoding="utf-8").splitlines())

    jobs = load(f"{workflow}.yml")["jobs"]
    github = {"event_name": event, "ref": ref, "event": {"repository": {"private": private}}}
    ran: dict[str, bool] = {}

    def runs(name):
        if name not in ran:
            job = jobs[name]
            needs = job.get("needs", [])
            needs = [needs] if isinstance(needs, str) else needs
            publishing = dict.fromkeys(PUBLISHING.values(), "true")
            context = {"github": github, "needs": {"plan": {"outputs": planned}}, "vars": publishing}
            ran[name] = all(runs(one) for one in needs) and bool(evaluate(job.get("if", "always()"), **context))
        return ran[name]

    return {name for name in jobs if name != "report" and runs(name)}


def _billed(workflow):
    jobs = load(f"{workflow}.yml")["jobs"]
    return {name for name, job in jobs.items() if BILLED.search(json.dumps([job["runs-on"], job.get("strategy")]))}


def _only_on_githubs_linux(workflow):
    return {name for name, job in load(f"{workflow}.yml")["jobs"].items() if job["runs-on"] == "ubuntu-latest"}


@pytest.mark.parametrize("workflow", PUBLISHING)
@pytest.mark.parametrize(
    ("event", "ref"),
    [
        ("pull_request", "refs/pull/1/merge"),
        ("schedule", DEVELOP),
        ("workflow_dispatch", "refs/heads/ci/a-branch"),
    ],
)
def test_a_private_repository_pays_github_for_nothing_outside_a_release(monkeypatch, tmp_path, workflow, event, ref):
    ran = _jobs_that_run(monkeypatch, tmp_path, workflow, event=event, ref=ref, private=True)

    assert not ran & (_billed(workflow) | _only_on_githubs_linux(workflow))
    assert (ran == set()) is (event == "schedule")


@pytest.mark.parametrize("workflow", PUBLISHING)
@pytest.mark.parametrize("private", [True, False])
def test_a_release_started_by_hand_from_develop_builds_everything(monkeypatch, tmp_path, workflow, private):
    ran = _jobs_that_run(monkeypatch, tmp_path, workflow, event="workflow_dispatch", ref=DEVELOP, private=private)

    assert ran == set(load(f"{workflow}.yml")["jobs"]) - {"report"}


@pytest.mark.parametrize("workflow", PUBLISHING)
@pytest.mark.parametrize("event", ["pull_request", "schedule"])
def test_a_public_repository_still_proves_and_builds_by_itself(monkeypatch, tmp_path, workflow, event):
    ran = _jobs_that_run(monkeypatch, tmp_path, workflow, event=event, ref=DEVELOP, private=False)

    assert ran & _billed(workflow)
    assert ran >= _only_on_githubs_linux(workflow) - {"publish-release"}


@pytest.mark.parametrize(
    ("repository", "private"),
    [({"private": False}, False), ({"private": True}, True), ({"private": None}, True), ({}, True)],
)
def test_only_an_event_that_says_public_counts_as_public(tmp_path, repository, private):
    assert native_builds.is_private(str(_event(tmp_path, **repository))) is private
    assert native_builds.is_private(str(tmp_path / "missing")) is True


@pytest.mark.parametrize("workflow", PUBLISHING)
def test_each_linux_job_runs_where_what_it_holds_and_needs_allows(workflow):
    loaded = load(f"{workflow}.yml")
    billed = _billed(workflow)
    develop = {"event_name": "workflow_dispatch", "ref": DEVELOP}
    branches = [{"event_name": "pull_request", "ref": "refs/pull/1/merge"}, {"event_name": "push", "ref": "x"}]
    for name, job in loaded["jobs"].items():
        if name in billed:
            continue

        def lands(github, job=job):
            runs_on = str(job["runs-on"])
            return evaluate(runs_on, github=github, vars=RUNNERS) if runs_on.startswith("${{") else runs_on

        reasons = github_only(loaded, job, RUNNERS)
        if any(reason.startswith(("Docker or root", "builds images")) for reason in reasons):
            assert lands(develop) == "ubuntu-latest", f"{name} needs what our runners lack: {reasons}"
        elif reasons:
            assert lands(develop) == "trusted", f"{name} publishes or holds a secret: {reasons}"
            assert {lands(github) for github in branches} == {"ubuntu-latest"}, name
        else:
            assert lands(develop) == "ours", name


@pytest.mark.parametrize("workflow", PUBLISHING)
def test_a_private_repository_keeps_no_artifact_for_long(workflow):
    loaded = load(f"{workflow}.yml")
    for event, days in (("pull_request", 1), ("workflow_dispatch", 3)):
        github = {"event_name": event, "event": {"repository": {"private": True}}}
        assert evaluate(loaded["env"]["PRIVATE_KEEP_DAYS"], github=github) == days
    uploads = [
        step["with"]
        for job in loaded["jobs"].values()
        for step in job["steps"]
        if step.get("uses", "").startswith("actions/upload-artifact@")
    ]
    assert uploads
    for upload in uploads:
        kept = str(upload["retention-days"])
        assert kept == "1" or kept.startswith("${{ env.PRIVATE_KEEP_DAYS ||"), upload["name"]


def parts(workflow, *changed, source=""):
    return native_builds.pull_request_parts(workflow, changed, lambda path: source)


@pytest.mark.parametrize(
    ("changed", "source", "expected"),
    [
        ("apps/cad-connector/src/cad_connector/another_module.py", "", {"connector"}),
        (UPDATER_LIKE, 'if sys.platform == "darwin":', {"connector", "mac_connector"}),
        ("apps/cad-connector/uv.lock", "", {"connector", "mac_connector"}),
        ("apps/archicad-addon/palette/any.cpp", "", {"addon", "mac_addon"}),
        ("apps/archicad-addon/platform/windows/any.cpp", "", {"addon"}),
        ("apps/archicad-addon/installer/windows/Any.cs", "", {"windows_installer", "addon", "connector"}),
        ("apps/archicad-addon/installer/macos/any", "", set()),
        ("apps/archicad-addon/README.md", "", set()),
        (".github/workflows/archicad-addon.yml", "", set(native_builds.PARTS["archicad-addon"])),
    ],
)
def test_a_pull_request_pays_only_for_what_its_change_can_break(changed, source, expected):
    assert parts("archicad-addon", changed, source=source) == expected


def test_a_windows_only_file_server_change_needs_no_mac():
    assert parts("file-server", "apps/file-server/src/install/windows-any.ts") == {"windows"}
    assert parts("file-server", "apps/file-server/src/folders/any.ts") == {"windows", "mac"}


@pytest.mark.parametrize(
    ("since", "changed", "full"),
    [
        (None, [], True),
        ("a" * 40, ["apps/archicad-addon/core/any.cpp"], True),
        ("a" * 40, ["apps/workspace/package.json", "apps/archicad-addon/README.md"], False),
    ],
)
def test_a_night_runs_everything_or_nothing(monkeypatch, since, changed, full):
    for name in ("GITHUB_REPOSITORY", "GITHUB_TOKEN", "GITHUB_REF_NAME"):
        monkeypatch.setenv(name, "acme/grid")
    monkeypatch.setenv("GITHUB_WORKFLOW_REF", "acme/grid/.github/workflows/archicad-addon.yml@refs/heads/develop")
    monkeypatch.setattr(native_builds, "last_success", lambda *_, **__: since)
    monkeypatch.setattr(native_builds, "_changed", lambda _: changed)

    assert native_builds.plan("archicad-addon", "schedule", private=False)[0] is full


def test_a_night_that_cannot_decide_runs_everything(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("GITHUB_EVENT_NAME", "schedule")
    monkeypatch.setenv("GITHUB_EVENT_PATH", str(_event(tmp_path, private=False)))
    monkeypatch.delenv("GITHUB_REPOSITORY", raising=False)
    monkeypatch.delenv("GITHUB_OUTPUT", raising=False)
    monkeypatch.setattr(sys, "argv", ["native_builds.py", "file-server"])

    native_builds.main()

    assert "full=true" in capsys.readouterr().out.splitlines()


def test_only_a_run_of_everything_counts_as_the_last_success():
    runs = [{"event": "pull_request", "head_sha": "pr"}, {"event": "schedule", "head_sha": "night"}]

    found = native_builds.last_success(
        lambda _: {"workflow_runs": runs}, repo="acme/grid", path=".github/workflows/x.yml", branch="develop"
    )

    assert found == "night"


@pytest.mark.parametrize("workflow", PUBLISHING)
def test_the_paths_that_start_a_pull_request_run_are_the_ones_a_night_compares(workflow):
    assert load(f"{workflow}.yml")["on"]["pull_request"]["paths"] == list(native_builds.RELEVANT[workflow])


@pytest.mark.parametrize("workflow", PUBLISHING)
@pytest.mark.parametrize(
    ("event", "ref", "publishes"),
    [
        ("schedule", "refs/heads/develop", True),
        ("workflow_dispatch", "refs/heads/develop", True),
        ("workflow_dispatch", "refs/heads/ci/a-branch", False),
        ("pull_request", "refs/pull/1/merge", False),
    ],
)
def test_only_a_full_run_of_develop_publishes(workflow, event, ref, publishes):
    jobs = load(f"{workflow}.yml")["jobs"]
    context = {"github": {"event_name": event, "ref": ref}, "vars": {PUBLISHING[workflow]: "true"}}

    assert bool(evaluate(jobs["publish-release"]["if"], **context)) is publishes
    for job in jobs.values():
        if environment := job.get("environment"):
            assert bool(evaluate(environment, **context)) is publishes


@pytest.mark.parametrize("workflow", PUBLISHING)
def test_a_release_waits_for_every_check_and_a_failed_night_is_reported(workflow):
    jobs = load(f"{workflow}.yml")["jobs"]

    def upstream(name):
        needs = jobs[name].get("needs", [])
        direct = [needs] if isinstance(needs, str) else needs
        return set(direct).union(*(upstream(one) for one in direct))

    assert upstream("publish-release") == set(jobs) - {"publish-release", "report"}
    assert set(jobs["report"]["needs"]) == set(jobs) - {"report"}
