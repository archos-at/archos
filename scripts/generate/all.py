#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from collections.abc import Callable
from collections.abc import Iterable
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "ci"), str(ROOT / "ci" / "checks")]
import generate_selection  # noqa: E402
import verify_plan  # noqa: E402
from repo_files import repo_files  # noqa: E402

WORKSPACE = ROOT / "apps" / "workspace"
PYTHON = os.environ.get("GENERATE_PYTHON", str(ROOT / ".venv" / "bin" / "python"))

SCRIPT_GENERATORS = ("scripts/generate/*.py",)
NODE_GENERATORS = ("apps/workspace/scripts/generate-*.mjs", "apps/workspace/scripts/sync-*.mjs", "packages/*/sync.mjs")
UPDATE = {"UPDATE_FIXTURES": "1", "TZ": "UTC"}
SPEC_HELPER = "@/test-utils/generated-file"
TEST_HELPER = r"^ *(from|import) agent_testing\.generated"
ROUNDS = 3
LOCKFILE = "apm.lock.yaml"
RUN_EVERYTHING = "task generate -- --all"
MOST_AT_ONCE = min(4, os.cpu_count() or 1)

RECORDER = ROOT / "ci" / "file_recorder"
LOADED_AGENT = ROOT / "ci" / "loaded_agent.py"
IMPORTS_THE_AGENT = re.compile(r"^ *(?:from|import) agent(?:_host)?\b", re.MULTILINE)
SCRIPT = {"PYTHONPATH": str(ROOT / "packages" / "agent" / "src")}
COMPILED = re.compile(r"__pycache__/([^./]+)\.[^/]+$")

Written = dict[str, set[str]]
LeftToRead = Callable[[list[str], Written], set[str]]


@dataclass
class Step:
    label: str
    programs: list[str]
    argv: list[str]
    cwd: Path = ROOT
    env: dict[str, str] = field(default_factory=dict)
    imports_the_agent: bool = False


def _tracked(*patterns: str) -> list[str]:
    skipped = (".spec.mjs", ".test.mjs", "scripts/generate/all.py")
    return sorted(path for path in repo_files(ROOT, *patterns) if not path.endswith(skipped))


def _users(helper: str, *patterns: str) -> list[str]:
    out = subprocess.run(
        ["git", "grep", "--untracked", "-l", "-E", helper, "--", *patterns],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    return sorted(out.stdout.splitlines())


def stages() -> list[list[str]]:
    specs = _users(SPEC_HELPER, "apps/workspace/**/*.spec.ts", "apps/workspace/**/*.spec.tsx")
    return [_tracked(*SCRIPT_GENERATORS), _tracked(*NODE_GENERATORS), [*specs, *_users(TEST_HELPER, "**/test_*.py")]]


def _spec_run(specs: list[str]) -> Step:
    named = [f"./{Path(spec).relative_to('apps/workspace')}" for spec in specs]
    argv = ["bun", "run", "test:specs", *named]
    return Step(f"{len(specs)} UI specs", specs, argv, cwd=WORKSPACE, env=UPDATE)


def _run_of(program: str) -> Step:
    if program.endswith(".mjs"):
        return Step(program, [program], ["node", program])
    if Path(program).name.startswith("test_"):
        return Step(program, [program], [PYTHON, "-m", "pytest", "-q", "-p", "no:cacheprovider", program], env=UPDATE)
    source = (ROOT / program).read_text(encoding="utf-8")
    shares = IMPORTS_THE_AGENT.search(source) is not None
    return Step(program, [program], [PYTHON, program], env=SCRIPT, imports_the_agent=shares)


def steps(programs: Iterable[str]) -> list[Step]:
    named = list(programs)
    specs = [program for program in named if program.endswith((".ts", ".tsx"))]
    return ([_spec_run(specs)] if specs else []) + [_run_of(program) for program in named if program not in specs]


def lock_steps() -> list[Step]:
    version = os.environ.get("APM_VERSION")
    if not version:
        return []
    return [Step(LOCKFILE, [LOCKFILE], ["uvx", "--from", f"apm-cli=={version}", "apm", "install", "--frozen"])]


@dataclass(frozen=True)
class Ran:
    step: Step
    passed: bool
    read: frozenset[str] = frozenset()
    written: frozenset[str] = frozenset()


def run_together(together: list[Step]) -> list[Ran]:
    importing = [step for step in together if step.imports_the_agent]
    sharing = importing if len(importing) > 1 and sys.platform == "linux" else []
    with ThreadPoolExecutor(max_workers=MOST_AT_ONCE) as pool:
        shared = pool.submit(run_on_one_agent, sharing) if sharing else None
        alone = pool.map(run, (step for step in together if step not in sharing))
        return [*alone, *(shared.result() if shared else [])]


def recorded(log: str) -> tuple[frozenset[str], frozenset[str]]:
    touched = [line.partition(f" {ROOT}/") for line in log.splitlines()]
    read = {COMPILED.sub(r"\1.py", path) for how, _, path in touched if how == "read"}
    return frozenset(read), frozenset(path for how, _, path in touched if how == "written")


def _recording(env: dict[str, str], log: str) -> dict[str, str]:
    path = os.pathsep.join(filter(None, [str(RECORDER), env.get("PYTHONPATH")]))
    return {**env, "PYTHONPATH": path, "RECORD_FILES": log, "OPENBLAS_NUM_THREADS": "1"}


def _ran(step: Step, code: int, said: str, log: str) -> Ran:
    if code != 0:
        print(said[-3000:], file=sys.stderr)
        print(f"✗ {step.label} failed (exit {code})", file=sys.stderr)
    return Ran(step, code == 0, *recorded(log))


def run(step: Step) -> Ran:
    print(f"→ {step.label}", flush=True)
    with tempfile.NamedTemporaryFile("r", encoding="utf-8", prefix="generate-", suffix=".files") as log:
        env = {**os.environ, **step.env}
        if step.argv[0] == PYTHON:
            env = _recording(env, log.name)
        done = subprocess.run(step.argv, cwd=step.cwd, env=env, capture_output=True, text=True, check=False)
        return _ran(step, done.returncode, done.stdout + done.stderr, log.read())


def run_on_one_agent(sharing: list[Step]) -> list[Ran]:
    with tempfile.TemporaryDirectory(prefix="generate-") as folder:
        logs = Path(folder)
        done = subprocess.run(
            [PYTHON, str(LOADED_AGENT), folder, *(program for step in sharing for program in step.programs)],
            cwd=ROOT,
            env=_recording({**os.environ, **SCRIPT}, f"{folder}/loading.files"),
            capture_output=True,
            text=True,
            check=False,
        )
        if done.returncode != 0:
            error = done.stderr.strip().splitlines()[-1:]
            print(f"The agent does not load, so each step that imports it runs alone: {''.join(error)}")
            return [run(step) for step in sharing]
        print("\n".join(f"→ {step.label}" for step in sharing), flush=True)
        loading = (logs / "loading.files").read_text(encoding="utf-8")
        codes = json.loads(done.stdout.splitlines()[-1])
        return [
            _ran(step, code, (logs / f"{index}.said").read_text(), loading + (logs / f"{index}.files").read_text())
            for index, (step, code) in enumerate(zip(sharing, codes, strict=True))
        ]


def changed_files() -> dict[str, str]:
    listed = subprocess.run(
        ["git", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return {path: _digest(ROOT / path) for path in (entry[3:] for entry in listed.split("\0")) if path}


def rewritten_since(before: dict[str, str]) -> list[str]:
    now = changed_files()
    return sorted(path for path in before.keys() | now.keys() if before.get(path) != now.get(path))


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else "absent"


@dataclass
class Outcome:
    ran: set[str] = field(default_factory=set)
    failed: set[str] = field(default_factory=set)
    unsettled: set[str] = field(default_factory=set)
    unforeseen: set[str] = field(default_factory=set)


@dataclass(frozen=True)
class Plan:
    stages: list[list[str]]
    due: set[str]
    locks: list[Step]
    left_to_read: LeftToRead
    unforeseen: Callable[[Ran], set[str]]
    why: str

    def skipped(self, ran: set[str]) -> list[str]:
        programs = [program for stage in self.stages for program in stage]
        locks = [step.label for step in lock_steps() if step not in self.locks]
        return [program for program in programs if program not in ran] + locks


def generate(decided: Plan) -> Outcome:
    outcome = Outcome(unsettled=set(decided.due))
    for number in range(1, ROUNDS + 1):
        if number > 1 and outcome.unsettled:
            print(f"Round {number}: {len(outcome.unsettled)} steps can read what was just rewritten.", flush=True)
        for stage in decided.stages:
            now = {program for program in stage if program in outcome.unsettled}
            if not now:
                continue
            before = changed_files()
            finished = run_together(steps(program for program in stage if program in now))
            written = {program: set(ran.written) for ran in finished for program in ran.step.programs}
            failed = {program for ran in finished if not ran.passed for program in ran.step.programs}
            outcome.ran |= now
            outcome.failed = (outcome.failed - now) | failed
            outcome.unforeseen |= {line for ran in finished for line in decided.unforeseen(ran)}
            outcome.unsettled -= now
            outcome.unsettled |= decided.left_to_read(rewritten_since(before), written)
    return outcome


def readers_left(inputs: generate_selection.StepInputs) -> LeftToRead:
    def left(rewritten: list[str], written: Written) -> set[str]:
        return {
            program
            for path in rewritten
            for program in inputs.reached_by([path])
            if path not in written.get(program, ())
        }

    return left


def unforeseen_by(inputs: generate_selection.StepInputs) -> Callable[[Ran], set[str]]:
    in_the_repository = set(repo_files(ROOT))

    def unforeseen(ran: Ran) -> set[str]:
        return {
            f"{program} touched {path}"
            for path in (ran.read | ran.written) & in_the_repository
            for program in ran.step.programs
            if not inputs.reaches(path, program)
        }

    return unforeseen


def plan(base: str, everything: bool) -> Plan:
    ordered = stages()
    programs = {program for stage in ordered for program in stage}
    inputs = generate_selection.StepInputs([program for stage in ordered for program in stage])
    changed = None if everything else generate_selection.changed_paths(base)
    if everything:
        due, locks, why = programs, lock_steps(), "--all"
    elif changed is None:
        due, locks, why = programs, lock_steps(), f"no merge base with {base}: git fetch origin develop, or pass --base"
    else:
        due = inputs.reached_by(changed)
        locks = lock_steps() if generate_selection.agent_skills_reached(changed) else []
        why = f"{len(changed)} changed paths since the merge base with {base}"
    left = (lambda rewritten, _: programs if rewritten else set()) if everything else readers_left(inputs)
    return Plan(ordered, due, locks, left, unforeseen_by(inputs), why)


def report(rewritten: list[str], outcome: Outcome, skipped: list[str]) -> int:
    ran = f"Nothing the {len(outcome.ran)} steps that ran write was stale."
    print("\nRewritten:" if rewritten else f"\n{ran if skipped else 'Nothing generated was stale.'}")
    for path in rewritten:
        print(f"  {path}")
    if skipped:
        print(f"\nSkipped, as nothing they read changed ({len(skipped)}): {', '.join(skipped)}")
        print(f"Run every step: {RUN_EVERYTHING}")
    problems = {
        f"Still moving after {ROUNDS} rounds, so what these write may be stale": outcome.unsettled,
        "Failed": outcome.failed,
        "Read or written, but a change to it would not have run the step. Name the file in the program, or give it a "
        "hook in .pre-commit-config.yaml whose `files` names it (ci/generate_selection.py)": outcome.unforeseen,
    }
    for problem, named in problems.items():
        if named:
            print(f"\n{problem}: {', '.join(sorted(named))}", file=sys.stderr)
    return 1 if any(problems.values()) else 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Rewrite the files generated from code that a change since the merge base can reach: the generator "
        "scripts, the fixtures the specs and tests hold, and the agent-skill lockfile. A generator is found by its "
        "name or its helper, never listed, and one whose inputs cannot be told runs."
    )
    parser.add_argument("--all", action="store_true", help="run every step, whatever changed")
    parser.add_argument(
        "--base", default=verify_plan.DEFAULT_BASE, help="the ref whose merge base with HEAD to diff from"
    )
    parser.add_argument("--list", action="store_true", help="name what would run and what would not, and run nothing")
    args = parser.parse_args(argv)
    decided = plan(args.base, args.all)
    skipped = decided.skipped(decided.due)
    total = len(decided.due) + len(decided.locks)
    print(f"task generate: {total} of {total + len(skipped)} steps ({decided.why})", flush=True)
    if args.list:
        for step in [step for stage in decided.stages for step in steps(p for p in stage if p in decided.due)]:
            print(f"{step.label}: {' '.join(step.argv[:3])} … (in {step.cwd.relative_to(ROOT)})")
        for step in decided.locks:
            print(step.label)
        if skipped:
            print(f"Skipped ({len(skipped)}): {', '.join(skipped)}\nRun every step: {RUN_EVERYTHING}")
        return 0
    before = changed_files()
    outcome = generate(decided)
    outcome.failed |= {step.label for step in decided.locks if not run(step).passed}
    return report(rewritten_since(before), outcome, decided.skipped(outcome.ran))


if __name__ == "__main__":
    raise SystemExit(main())
