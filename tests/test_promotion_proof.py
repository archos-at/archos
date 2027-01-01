from __future__ import annotations

import importlib
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ci"))

passed_tiers = importlib.import_module("passed_tiers")
proof = importlib.import_module("promotion_proof")

REPO = "o/r"
PIN = "1" * 40
OLDER = "2" * 40
NAMES = proof.job_names((ROOT / passed_tiers.WORKFLOW).read_text(encoding="utf-8"))


def green() -> list[dict]:
    return [
        {"name": name.replace("${{ matrix.", "").replace(" }}", "") + leg, "conclusion": "success"}
        for name in NAMES.values()
        for leg in (("", " b") if "${{" in name else ("",))
    ]


def api(jobs: list[dict] | None = None, runs: list[dict] | None = None):
    run = {"id": 7, "event": "push", "head_sha": "h" * 40, "head_repository": {"full_name": REPO}}

    def get(path: str) -> dict:
        if "/jobs?" in path:
            return {"jobs": green() if jobs is None else jobs}
        assert f"branch=release/promote-{PIN[:9]}&event=push" in path
        return {"workflow_runs": [run] if runs is None else runs}

    return get


def promotion(get, same_code=lambda first, second: True) -> list[str]:
    return proof.promotion_of(get, repo=REPO, pin=PIN, names=NAMES, same_code=same_code)


def test_a_green_promotion_is_proof():
    assert promotion(api()) == []


def test_every_job_production_needs_is_named_in_the_workflow():
    assert {"ci-ok", "chat-path", "backend", "workspace-e2e"} <= set(NAMES)
    assert NAMES["ci-ok"] == "CI OK"


@pytest.mark.parametrize("required", NAMES)
@pytest.mark.parametrize("conclusion", ["failure", "skipped", "cancelled", "timed_out", None])
def test_any_required_job_that_did_not_succeed_refuses(required, conclusion):
    stem = NAMES[required].partition("${{")[0]
    jobs = green()
    next(job for job in jobs if job["name"].startswith(stem))["conclusion"] = conclusion

    assert promotion(api(jobs))


@pytest.mark.parametrize("required", NAMES)
def test_any_required_job_that_is_missing_refuses(required):
    stem = NAMES[required].partition("${{")[0]

    assert promotion(api([job for job in green() if not job["name"].startswith(stem)]))


def test_a_matrix_skipped_before_it_expanded_refuses():
    jobs = [job for job in green() if not job["name"].startswith("Local stack")]
    jobs.append({"name": NAMES["chat-path"], "conclusion": "skipped"})

    assert any("Local stack" in problem for problem in promotion(api(jobs)))


def test_a_promotion_ci_never_ran_or_ran_by_a_fork_refuses():
    fork = {"id": 7, "event": "push", "head_sha": "h" * 40, "head_repository": {"full_name": "x/r"}}

    assert "never ran" in promotion(api(runs=[]))[0]
    assert "never ran" in promotion(api(runs=[fork]))[0]


def test_a_run_of_other_code_than_the_pinned_images_refuses():
    assert "other code" in promotion(api(), same_code=lambda first, second: False)[0]


def refusals(commits: list[tuple[str, str]], proven: set[str]) -> list[str]:
    """Each commit is (code, pinned image's code), newest first; `proven` holds the pins whose promotion passed."""
    history = dict(enumerate(commits))

    def code(ref: str) -> str:
        return history[int(ref[1:])][0] if ref.startswith("c") else ref

    return proof.refusals(
        commits=[f"c{index}" for index in history],
        pin_of=lambda commit: history[int(commit[1:])][1],
        proof=lambda pin: [] if pin in proven else [f"{pin} is not proven"],
        same_code=lambda first, second: code(first) == code(second),
    )


def test_a_promotion_passes_and_one_whose_jobs_did_not_is_refused():
    assert refusals([(PIN, PIN), (OLDER, OLDER)], {PIN, OLDER}) == []
    assert refusals([(PIN, PIN), (OLDER, OLDER)], {OLDER}) == [f"{PIN} is not proven"]


def test_a_change_of_the_stack_file_alone_passes_with_no_new_run():
    assert refusals([(PIN, PIN), (PIN, PIN)], {PIN}) == []


def test_pinning_the_images_a_rollback_left_running_passes():
    assert refusals([(PIN, OLDER), (PIN, PIN), (OLDER, OLDER)], {PIN, OLDER}) == []


def test_code_put_straight_onto_prod_is_refused():
    assert refusals([("hotfix", PIN), (PIN, PIN)], {PIN})


def test_pinning_images_no_promotion_passed_is_refused():
    assert refusals([(PIN, OLDER), (PIN, PIN)], {PIN})


def test_the_stack_file_is_not_code_and_names_the_pinned_images(tmp_path, monkeypatch):
    def git(*args: str) -> str:
        command = ["git", "-c", "user.name=t", "-c", "user.email=t@example.test", *args]
        return subprocess.run(command, cwd=tmp_path, check=True, capture_output=True, text=True).stdout.strip()

    def commit(path: str, text: str) -> str:
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(text, encoding="utf-8")
        git("add", "-A")
        git("commit", "-qm", path)
        return git("rev-parse", "HEAD")

    git("init", "-q")
    first = commit(proof.STACK, f"config:\n  grid-oib:imageTag: sha-{PIN}\n")
    config = commit(proof.STACK, f"config:\n  grid-oib:imageTag: sha-{OLDER}\n  grid-oib:x: y\n")
    code = commit("apps/a.py", "x = 1\n")
    monkeypatch.setattr(passed_tiers, "ROOT", tmp_path)

    assert proof._same_code(first, config) and not proof._same_code(config, code)
    assert (proof._pin_of(first), proof._pin_of(code)) == (PIN, OLDER)


def test_a_proof_that_cannot_be_read_is_no_proof(monkeypatch, capsys):
    for key in ("GITHUB_TOKEN", "GITHUB_REPOSITORY"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("LEVEL", "error")

    assert proof.main() == 1
    said = capsys.readouterr().out
    assert "::error title=Not proven for production::" in said and "-f target=prod" in said
