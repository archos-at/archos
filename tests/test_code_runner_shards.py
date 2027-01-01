"""ci/code_runner_shard.sh: CI's three shards run every test of the code runner exactly once."""

import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).parents[1]
SCRIPT = ROOT / "ci" / "code_runner_shard.sh"
JOB = yaml.safe_load((ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8"))["jobs"]["runners"]
SHARDS = [entry["shard"] for entry in JOB["strategy"]["matrix"]["include"] if "shard" in entry]
FILES = sorted(f"test/{path.name}" for path in (ROOT / "apps" / "code-runner" / "test").glob("*.test.mjs"))
SPLIT = "test/skill-scripts.test.mjs"


def node_arguments(tmp_path: Path, shard: str) -> list[str]:
    fake = tmp_path / "node"
    fake.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n', encoding="utf-8")
    fake.chmod(0o755)
    result = subprocess.run(
        ["bash", SCRIPT, shard],
        cwd=ROOT / "apps" / "code-runner",
        env={"PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}"},
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.splitlines()


def test_the_three_shards_together_run_every_test_file_once(tmp_path):
    assert SHARDS == ["skills", "looks", "rest"]
    ran = {shard: node_arguments(tmp_path, shard) for shard in SHARDS}

    assert all(arguments[:2] == ["--test", "--test-concurrency=1"] for arguments in ran.values())
    files = {shard: [argument for argument in arguments if argument in FILES] for shard, arguments in ran.items()}
    assert files["skills"] == files["looks"] == [SPLIT]
    assert sorted(files["rest"]) == [name for name in FILES if name != SPLIT]
    assert sorted(node_arguments(tmp_path, "all")[2:]) == FILES


def test_the_split_file_is_divided_by_one_pattern_and_its_complement(tmp_path):
    skills = node_arguments(tmp_path, "skills")[2]
    looks = node_arguments(tmp_path, "looks")[2]

    assert skills.startswith("--test-name-pattern=") and looks.startswith("--test-skip-pattern=")
    assert skills.partition("=")[2] == looks.partition("=")[2]


def test_the_workflow_runs_the_task_once_per_shard():
    [run] = [step for step in JOB["steps"] if step.get("run", "").startswith("task runner:test")]
    [design] = [step for step in JOB["steps"] if step.get("run") == "task pkg:test:document-design"]
    [renderer] = [step for step in JOB["steps"] if step.get("run") == "task browser:test"]

    assert len(SHARDS) == len(JOB["strategy"]["matrix"]["include"])
    assert (run.get("if"), run["run"]) == (None, "task runner:test SHARD=${{ matrix.shard }}")
    assert design["if"] == "matrix.shard == 'rest'"
    assert renderer["if"] == "runner.environment == 'github-hosted' && matrix.shard == 'rest'"
