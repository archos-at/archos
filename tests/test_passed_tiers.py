from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
import yaml
from repo_files import repo_files
from wcmatch import glob

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ci"))

import passed_tiers as tiers  # noqa: E402

FILTERS = (ROOT / tiers.FILTERS).read_text(encoding="utf-8")
WORKFLOW = (ROOT / tiers.WORKFLOW).read_text(encoding="utf-8")
KEYS = {"backend": "b1", "workspace": "w1", "files": "f1", "tree": "t1"}
EVERY_KEY = set(KEYS.values())
REPO = "acme/grid"
SELECTED = tiers.PARTLY_RUN_BY_A_PULL_REQUEST


def decide(event="push", touched=("backend", "workspace", "files"), passed=EVERY_KEY, proven=SELECTED, whole=False):
    return tiers.decide(
        event=event, whole=whole, touched=set(touched), keys=KEYS, passed=set(passed), proven=set(proven)
    )


def running(**given) -> set[str]:
    return {tier for tier, runs in decide(**given)[0].items() if runs}


def test_the_filters_read_as_yaml_reads_them():
    assert tiers.parse_filters(FILTERS) == yaml.safe_load(FILTERS)


def test_a_filter_line_it_cannot_read_stops_the_plan():
    with pytest.raises(ValueError, match="cannot read"):
        tiers.parse_filters("backend:\n  - unquoted/**\n")


def test_its_matcher_agrees_with_the_one_the_filter_tests_use():
    flags = glob.GLOBSTAR | glob.DOTGLOB
    paths = repo_files(ROOT)
    for tier, patterns in tiers.parse_filters(FILTERS).items():
        matches = tiers.matcher(patterns)
        assert [p for p in paths if matches(p)] == glob.globfilter(paths, patterns, flags=flags), tier


def test_every_job_of_the_workflow_is_read():
    assert set(tiers.jobs_of(WORKFLOW)) == set(yaml.safe_load(WORKFLOW)["jobs"])


def test_each_recorded_tier_waits_for_every_job_it_starts():
    jobs = tiers.tier_jobs(WORKFLOW, tiers.parse_filters(FILTERS))

    assert {"backend", "backend-suites", "backend-affected", "chat-path"} <= set(jobs["backend"])
    assert {"workspace", "workspace-rls", "workspace-test", "workspace-e2e", "chat-path"} <= set(jobs["workspace"])
    assert set(jobs["files"]) == {"files", "files-lint", "chat-path"}
    assert all(jobs.values())


def test_a_key_moves_with_a_file_of_the_tier_or_its_job_and_with_nothing_else():
    files = {"apps/files/a.rs": "1", "docs/x.md": "1"}

    def key(files=files, job="run: a"):
        return tiers.tier_key("files", files, ["apps/files/**"], {"files": job})

    assert key() == key(files | {"docs/x.md": "2"})
    assert len({key(), key(files | {"apps/files/a.rs": "2"}), key(files | {"apps/files/b.rs": "1"}), key(job="b")}) == 4


def test_what_passed_on_the_same_files_does_not_run_again():
    assert running() == set()
    assert running(event="pull_request") == {"tree"}
    assert running(event="pull_request", passed={"w1"}) == {"backend", "files", "tree"}


def test_an_untouched_tier_never_runs():
    assert running(touched=(), passed=(), proven=()) == {"tree"}


def test_on_a_push_a_selected_pass_counts_only_where_it_is_proven():
    assert running(proven=()) == {"backend", "workspace"}
    assert running(proven={"workspace"}) == {"backend"}


def merge(commit: str, backend: str, workspace: str, *passed: str) -> tiers.Merge:
    return commit, {"backend": backend, "workspace": workspace}, set(passed)


@pytest.mark.parametrize(
    ("merges", "proven", "reference"),
    [
        ([], {"backend", "workspace"}, "green"),
        ([merge("one", "b2", "w1", "b2"), merge("two", "b2", "w2", "w2")], {"backend", "workspace"}, "two"),
        ([merge("bot", "b1", "w1"), merge("two", "b2", "w1", "b2")], {"backend", "workspace"}, "two"),
        ([merge("one", "b2", "w1", "b2"), merge("two", "b3", "w1", "b-older-develop")], {"workspace"}, "one"),
        ([merge("one", "b2", "w1"), merge("two", "b3", "w1", "b3")], {"workspace"}, "green"),
        ([merge("one", "", "w1", "")], {"workspace"}, "green"),
    ],
)
def test_a_merge_is_proven_by_its_own_pull_request_on_what_was_proven_before(merges, proven, reference):
    keys = {"backend": "b1", "workspace": "w1"}

    assert tiers.proven_since("green", keys, merges) == (proven, reference)


def test_a_whole_run_repeats_everything():
    assert running(whole=True) == set(KEYS)


@pytest.mark.parametrize(
    ("event", "ref", "whole"),
    [
        ("pull_request", "refs/pull/1/merge", False),
        ("push", "refs/heads/develop", False),
        ("push", "refs/heads/release/promote-1", True),
        ("schedule", "refs/heads/develop", True),
        ("workflow_dispatch", "refs/heads/develop", True),
        ("merge_group", "refs/heads/gh-readonly-queue/develop/pr-1", True),
    ],
)
def test_the_night_and_a_promotion_run_everything(event, ref, whole):
    assert tiers.runs_whole(event, ref) is whole


def test_only_a_pull_request_records_and_only_what_it_touched():
    assert decide(event="pull_request", touched=("files",))[1] == {"files": "f1", "tree": "t1"}
    assert decide(event="push")[1] == {}


def test_a_merge_commit_behind_the_pushed_head_records_nothing():
    owed, record = tiers.decide(
        event="pull_request",
        whole=False,
        touched={"files"},
        keys=dict.fromkeys(KEYS, ""),
        passed=EVERY_KEY,
        proven=set(),
    )

    assert owed["files"] and record == {}


def api(runs: list[dict], artifacts: dict[int, list[dict]]):
    def get(path: str):
        if "/runs?" in path:
            assert "branch=topic" in path and "event=pull_request" in path
            return {"workflow_runs": runs}
        return {"artifacts": artifacts[int(path.split("/runs/")[1].split("/", maxsplit=1)[0])]}

    return get


def run(number: int, repo: str = REPO, **more) -> dict:
    return {"id": number, "status": "completed", "head_repository": {"full_name": repo}, **more}


def record(commit: str, *keys: str, expired: bool = False) -> dict:
    return {"name": f"ci-passed-{commit * 40}-{'-'.join(keys)}", "expired": expired}


def before(get, trusted=lambda _: True) -> tuple[set[str], str]:
    return tiers.passed_before(get, repo=REPO, branches=[("topic", "pull_request")], trusted=trusted)


def test_a_run_of_a_head_that_is_not_trusted_vouches_for_nothing():
    get = api(
        [run(2, conclusion="success", head_sha="clean"), run(1, conclusion="success", head_sha="forged")],
        {2: [record("b", "bb")], 1: [record("a", "aa")]},
    )

    assert before(get, trusted="clean".__eq__) == ({"bb"}, "b" * 40)


def test_a_failed_run_still_vouches_for_the_tiers_that_passed_but_is_no_reference():
    assert before(api([run(1, conclusion="failure")], {1: [record("a", "aa", "bb")]})) == ({"aa", "bb"}, "")


def test_the_reference_is_the_commit_the_newest_green_run_tested():
    get = api(
        [run(3, conclusion="failure"), run(2, conclusion="success"), run(1, conclusion="success")],
        {3: [record("c", "cc")], 2: [record("b", "bb")], 1: [record("a", "aa")]},
    )

    assert before(get) == ({"aa", "bb", "cc"}, "b" * 40)


@pytest.mark.parametrize(
    ("entry", "artifact"),
    [
        (run(1, repo="mallory/grid"), record("a", "aa")),
        (run(1, status="in_progress"), record("a", "aa")),
        (run(1), record("a", "aa", expired=True)),
        (run(1), {"name": "backend-coverage-1", "expired": False}),
        (run(1), {"name": "ci-passed-aa", "expired": False}),
    ],
)
def test_a_fork_an_unfinished_run_and_other_artifacts_vouch_for_nothing(entry, artifact):
    assert before(api([entry], {1: [artifact]})) == (set(), "")


def test_a_merge_looks_only_at_the_pull_request_it_merged():
    def pull(ref, sha, repo=REPO):
        return {"merge_commit_sha": sha, "head": {"ref": ref, "sha": f"{ref}-head", "repo": {"full_name": repo}}}

    pulls = [pull("topic", "abc"), pull("other", "def"), pull("fork", "abc", "mallory/grid")]

    assert tiers.merged_heads(lambda _: pulls, repo=REPO, sha="abc") == [("topic", "topic-head")]


class Repository:
    def __init__(self, root: Path):
        self.root = root
        self.git("init", "-q", "-b", "develop")
        self.commit(".github/workflows/ci.yml", "jobs: reviewed")
        self.commit("ci/check.py", "reviewed")

    def git(self, *args: str) -> str:
        env = os.environ | dict.fromkeys(("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"), "t")
        env |= dict.fromkeys(("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"), "t@t") | {"GIT_CONFIG_GLOBAL": os.devnull}
        done = subprocess.run(["git", *args], cwd=self.root, env=env, check=True, capture_output=True, text=True)
        return done.stdout.strip()

    def commit(self, path: str, content: str | None) -> str:
        (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        if content is None:
            (self.root / path).unlink()
        else:
            (self.root / path).write_text(content, encoding="utf-8")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", path)
        return self.git("rev-parse", "HEAD")

    def branch(self, name: str, *changes: tuple[str, str]) -> list[str]:
        self.git("checkout", "-q", "-b", name, "develop")
        commits = [self.commit(path, content) for path, content in changes]
        self.git("checkout", "-q", "develop")
        return commits

    def squash(self, branch: str) -> str:
        self.git("merge", "-q", "--squash", branch)
        self.git("commit", "-q", "--allow-empty", "-m", f"squash {branch}")
        return self.git("rev-parse", "HEAD")


@pytest.fixture
def repository(tmp_path, monkeypatch) -> Repository:
    monkeypatch.setattr(tiers, "ROOT", tmp_path)
    return Repository(tmp_path)


WORKFLOW_EDIT = (".github/workflows/ci.yml", "jobs: forged")
REVERT = (".github/workflows/ci.yml", "jobs: reviewed")
CHANGE = ("apps/a.ts", "new")


@pytest.mark.parametrize(
    ("edit", "undo"),
    [
        (WORKFLOW_EDIT, REVERT),
        (("ci/check.py", "forged"), ("ci/check.py", "reviewed")),
        ((".github/actions/x/action.yml", "forged"), (".github/actions/x/action.yml", None)),
    ],
)
def test_a_commit_with_other_workflows_or_ci_scripts_than_the_head_cannot_vouch(repository, edit, undo):
    forged, _, head = repository.branch("topic", edit, undo, CHANGE)

    assert not tiers.same_checks(forged, head)


def test_an_earlier_commit_with_the_same_checks_vouches_and_a_lost_one_does_not(repository):
    first, head = repository.branch("topic", CHANGE, ("apps/b.ts", "more"))

    assert tiers.same_checks(first, head)
    assert not tiers.same_checks("1" * 40, head)


@pytest.mark.parametrize(
    ("changes", "distrusted"),
    [
        ([CHANGE], False),
        ([WORKFLOW_EDIT], True),
        ([("ci/new.py", "x")], True),
        ([WORKFLOW_EDIT, REVERT, CHANGE], False),
    ],
)
def test_a_pull_request_that_changed_the_checks_vouches_for_nothing_on_develop(repository, changes, distrusted):
    head = repository.branch("topic", *changes)[-1]

    assert tiers.changes_checks(repository.squash("topic"), head) is distrusted


def test_the_checks_develop_changed_meanwhile_are_not_the_pull_requests(repository):
    head = repository.branch("topic", CHANGE)[-1]
    repository.commit("ci/check.py", "develop moved on")

    assert not tiers.changes_checks(repository.squash("topic"), head)
    assert tiers.changes_checks(repository.git("rev-parse", "HEAD"), "1" * 40)


@pytest.mark.parametrize(("edit", "keys"), [([], {"bb"}), ([WORKFLOW_EDIT], set())])
def test_develop_reads_only_the_run_of_the_merged_final_head(repository, edit, keys):
    forced_away, head = repository.branch("topic", *edit, CHANGE, ("apps/b.ts", "last"))[-2:]
    merge = repository.squash("topic")
    pull = {"merge_commit_sha": merge, "head": {"ref": "topic", "sha": head, "repo": {"full_name": REPO}}}
    runs = api([run(2, head_sha=head), run(1, head_sha=forced_away)], {2: [record("b", "bb")], 1: [record("a", "aa")]})

    def get(path: str):
        return [pull] if path.endswith("/pulls") else runs(path)

    assert tiers.passed_by_the_merged_head(get, repo=REPO, merge=merge) == keys


def test_a_run_that_left_the_full_suite_out_is_no_reference():
    get = api(
        [run(2, conclusion="success"), run(1, conclusion="success")],
        {2: [record("0", "bb")], 1: [record("a", "aa")]},
    )

    assert before(get) == ({"aa", "bb"}, "a" * 40)


def test_a_job_left_to_the_push_still_belongs_to_its_tiers():
    jobs = tiers.tier_jobs(WORKFLOW, tiers.parse_filters(FILTERS))

    for job, (starts_it, _) in tiers.ci_depth.AFTER_MERGE.items():
        assert all(job in jobs[tier] for tier in starts_it), job


def test_the_name_of_the_record_fits_an_artifact():
    recorded = [t for t in tiers.parse_filters(FILTERS) if t not in tiers.STEP_FLAGS_AND_DIFF_SCANS] + [tiers.TREE]

    name = f"ci-passed-{'a' * 40}" + f"-{'b' * tiers.KEY_LENGTH}" * len(recorded)
    assert tiers.RECORD.fullmatch(name)
    assert len(name) < 250
