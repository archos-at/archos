"""What the Mac and Windows workflows run per event, and that only a full run from develop publishes."""

import sys
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parent
sys.path[:0] = [str(TESTS), str(TESTS.parent / "ci")]

import native_builds  # noqa: E402
from test_ci_workflows import evaluate  # noqa: E402
from test_ci_workflows import load  # noqa: E402

PUBLISHING = {"archicad-addon": "CAD_RELEASE_PUBLISH", "file-server": "FILE_SERVER_RELEASE_PUBLISH"}
UPDATER_LIKE = "apps/cad-connector/src/cad_connector/any_module.py"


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

    assert native_builds.plan("archicad-addon", "schedule")[0] is full


def test_a_night_that_cannot_decide_runs_everything(monkeypatch, capsys):
    monkeypatch.setenv("GITHUB_EVENT_NAME", "schedule")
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
