from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]

CARDS = "scripts/generate/card_schema.py"
CARDS_IN_THE_UI = "apps/workspace/scripts/generate-card-schemas.mjs"
FEATURES = "apps/workspace/bff/features/posthog-views.spec.ts"
FILE_SERVICE = "scripts/generate/files_contract.py"
HOST = "scripts/generate/agent_host_contract.py"
MODEL_TEXT = "scripts/generate/model_facing_text.py"
READ_TOOLS = "scripts/generate/backend_tools_schema.py"
SUBPROCESSORS = "scripts/generate/subprocessor_pages.py"
TOOLS = "scripts/generate/tool_declarations.py"
VOCABULARIES = "scripts/generate/vocabularies.py"
WIRE = "scripts/generate/wire_schema.py"
COVERAGE = "scripts/generate/coverage_copy.py"
DOOR = "packages/agent/tests/tools/workspace/test_workspace_mcp_contract.py"
DOOR_IN_THE_UI = "apps/workspace/app/api/mcp/workspace-contract.spec.ts"
OPENAPI = "apps/workspace/bff/agent-api/openapi.spec.ts"
UNDECLARED = {"packages/brand/sync.mjs", "packages/mail/sync.mjs"}
AN_OPERATION = "apps/workspace/bff/agent-api/backend-operations.ts"


@pytest.fixture(scope="module")
def gen():
    spec = importlib.util.spec_from_file_location("generate_all", ROOT / "scripts" / "generate" / "all.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["generate_all"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def programs(gen) -> list[str]:
    return [program for stage in gen.stages() for program in stage]


@pytest.fixture
def inputs(gen, programs):
    found = gen.generate_selection.StepInputs(programs)
    found._spec_modules = {spec: {spec} for spec in programs if spec.endswith(".ts")} | {OPENAPI: {AN_OPERATION}}
    return found


def test_a_test_that_only_names_the_helper_is_no_step(programs) -> None:
    assert DOOR in programs
    assert "tests/test_generated_files.py" not in programs


@pytest.mark.parametrize(
    ("changed", "reached", "left_out"),
    [
        (
            "packages/agent/src/agent/common/source_kinds.py",
            {CARDS, READ_TOOLS, TOOLS, VOCABULARIES, MODEL_TEXT, DOOR},
            {FEATURES, FILE_SERVICE, OPENAPI},
        ),
        ("packages/agent/src/agent/common/a_module_of_tomorrow.py", {READ_TOOLS, MODEL_TEXT}, {FEATURES, OPENAPI}),
        ("packages/agent/src/agent/common/tool_declarations.json", {TOOLS, MODEL_TEXT}, {FEATURES, OPENAPI}),
        ("evals/oib-retrieval/src/oib_retrieval/register.py", {READ_TOOLS, TOOLS, MODEL_TEXT}, {FEATURES}),
        ("packages/agent/tests/conftest.py", {DOOR}, {CARDS, READ_TOOLS, MODEL_TEXT}),
        ("packages/agent/tests/testing/agent_testing/generated.py", {DOOR}, {CARDS, READ_TOOLS, MODEL_TEXT}),
        ("tests/test_never_is_none.py", set(), {CARDS, READ_TOOLS, TOOLS, MODEL_TEXT, DOOR}),
        ("scripts/checkout/venv_state.py", {TOOLS}, {CARDS, READ_TOOLS}),
        ("configs/config_oib_openrouter.yml", {READ_TOOLS, MODEL_TEXT}, {FEATURES, OPENAPI}),
        ("configs/knowledge-packs/at.json", {COVERAGE}, {FEATURES}),
        ("deploy/posthog/views/feature_catalog.sql", {FEATURES}, {FILE_SERVICE}),
        ("configs/subprocessors/attio.yaml", {SUBPROCESSORS}, {FEATURES}),
        ("apps/files/openapi.json", {FILE_SERVICE}, {READ_TOOLS, MODEL_TEXT}),
        ("contracts/cards/schemas.json", {CARDS, CARDS_IN_THE_UI}, {READ_TOOLS, MODEL_TEXT}),
        ("apps/workspace/tests/fixtures/workspace_mcp_responses.json", {DOOR, DOOR_IN_THE_UI}, {READ_TOOLS, OPENAPI}),
        ("apps/workspace/tests/fixtures/openapi.json", {OPENAPI}, {DOOR_IN_THE_UI, READ_TOOLS, MODEL_TEXT}),
        (AN_OPERATION, {OPENAPI}, {DOOR_IN_THE_UI, READ_TOOLS, MODEL_TEXT}),
    ],
)
def test_a_change_reaches_the_steps_that_read_it(inputs, changed, reached, left_out) -> None:
    found = inputs.reached_by([changed])
    assert reached <= found
    assert not left_out & found


def test_a_docs_change_reaches_only_the_steps_whose_inputs_nobody_declares(inputs) -> None:
    assert inputs.reached_by(["docs/decisions.md"]) == UNDECLARED
    assert inputs.reached_by([]) == set()


@pytest.mark.parametrize("changed", ["scripts/generate/all.py", "ci/generate_selection.py", "ci/pr_selection.py"])
def test_a_change_to_the_generator_reaches_every_step(inputs, programs, changed) -> None:
    assert inputs.reached_by([changed]) == set(programs)


def test_a_lockfile_reaches_every_step_it_installs_for(inputs, programs) -> None:
    python = {program for program in programs if program.endswith(".py")}
    assert python <= inputs.reached_by(["uv.lock"])
    assert set(programs) - python <= inputs.reached_by(["apps/workspace/bun.lock"])


def test_every_file_that_reaches_every_step_exists(gen) -> None:
    selection = gen.generate_selection
    named = [*selection.EVERY_STEP, *selection.EVERY_PYTHON_STEP, *selection.EVERY_NODE_STEP, selection.MODULES_OF]
    assert not [path for path in named if not any(ROOT.glob(path))]


def test_a_spec_whose_imports_or_disk_inputs_cannot_be_told_is_reached(inputs, programs) -> None:
    specs = {program for program in programs if program.endswith(".ts")}
    assert specs <= inputs.reached_by(["apps/workspace/bff/a-module-this-change-deleted.ts"])
    inputs._spec_disk_inputs = {**inputs._spec_disk_inputs, DOOR_IN_THE_UI: None}
    assert DOOR_IN_THE_UI in inputs.reached_by(["docs/decisions.md"])
    inputs._spec_modules = None
    assert specs <= inputs.reached_by([AN_OPERATION])


def test_a_spec_that_starts_a_process_or_reads_undeclared_files_has_no_known_disk_inputs(gen) -> None:
    disk_inputs = gen.generate_selection.disk_inputs
    assert disk_inputs("import { render } from './render'") == ()
    assert disk_inputs("import { readFileSync } from 'node:fs'") is None
    assert disk_inputs("import { spawnSync } from 'node:child_process'") is None
    assert disk_inputs("// @disk-inputs: a.json\nimport fs from 'node:fs'") == ("apps/workspace/a.json",)


def test_a_generator_that_starts_a_process_runs_unless_a_commit_hook_declares_what_it_reads(gen) -> None:
    program = "scripts/generate/of_tomorrow.py"
    for hooks, reached in ([], {program}), ([(f"python {program}", re.compile("^contracts/"))], set()):
        inputs = gen.generate_selection.StepInputs([program])
        inputs._sources = {program: "import subprocess\n"}
        inputs._hooks = hooks
        assert inputs.reached_by(["docs/decisions.md"]) == reached
        assert inputs.reached_by(["contracts/cards/schemas.json"]) == {program}


def test_every_plugin_the_generators_load_is_a_package_the_selection_knows(inputs) -> None:
    projects = subprocess.run(
        ["git", "ls-files", "*pyproject.toml"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.split()
    for project in projects:
        declared = tomllib.loads((ROOT / project).read_text(encoding="utf-8")).get("project", {})
        if "nat.plugins" in declared.get("entry-points", {}):
            assert inputs._in_a_package(f"{Path(project).parent}/src/register.py"), f"{project}: name src in pythonpath"


def test_without_a_merge_base_every_step_runs(gen, programs) -> None:
    decided = gen.plan("no-such-ref", everything=False)
    assert decided.due == set(programs)
    assert "no merge base with no-such-ref" in decided.why


def test_what_a_change_does_not_reach_is_named_with_the_way_to_run_it(gen, programs, monkeypatch, capsys) -> None:
    monkeypatch.setenv("APM_VERSION", "0")
    monkeypatch.setattr(gen.generate_selection, "changed_paths", lambda _: ["docs/decisions.md"])
    monkeypatch.setattr(gen.generate_selection.StepInputs, "_spec_modules", {spec: set() for spec in programs})
    assert gen.main(["--list"]) == 0
    said = capsys.readouterr().out
    assert f"task generate: {len(UNDECLARED)} of {len(programs) + 1} steps" in said
    skipped = said.split("Skipped ", 1)[1]
    assert all(program in skipped for program in {*programs, gen.LOCKFILE} - UNDECLARED)
    assert skipped.rstrip().endswith("Run every step: task generate -- --all")


class Tree:
    def __init__(
        self, gen, monkeypatch, writes: dict[str, dict[str, str]], failing: list[set[str]] | None = None
    ) -> None:
        self.files: dict[str, str] = {}
        self.runs: list[list[str]] = []
        self.failing = failing or []
        self.writes = writes
        self.gen = gen
        monkeypatch.setattr(gen, "changed_files", lambda: dict(self.files))
        monkeypatch.setattr(gen, "run_together", self.run)

    def run(self, steps: list) -> list:
        self.runs.append([step.label for step in steps])
        failing = self.failing.pop(0) if self.failing else set()
        for step in steps:
            self.files |= self.writes.get(step.label, {})
        return [
            self.gen.Ran(step, step.label not in failing, written=frozenset(self.writes.get(step.label, {})))
            for step in steps
        ]

    def generate(self, stages: list[list[str]], due: set[str], reads: dict[str, set[str]]):
        def left(rewritten, written):
            return self.gen.readers_left(self)(rewritten, written)

        self.reads = reads
        return self.gen.generate(self.gen.Plan(stages, due, [], left, lambda _: set(), ""))

    def reached_by(self, changed: list[str]) -> set[str]:
        return {program for program, read in self.reads.items() if read & set(changed)}


def test_a_later_round_runs_only_what_reads_a_rewritten_file(gen, monkeypatch) -> None:
    tree = Tree(gen, monkeypatch, {"fixture.mjs": {"routes.json": "new"}})
    outcome = tree.generate(
        [["agent.mjs", "bystander.mjs"], ["ui.mjs"], ["fixture.mjs"]],
        {"agent.mjs", "bystander.mjs", "fixture.mjs"},
        {"agent.mjs": {"routes.json"}, "fixture.mjs": {"routes.json"}},
    )
    assert tree.runs == [["agent.mjs", "bystander.mjs"], ["fixture.mjs"], ["agent.mjs"]]
    assert outcome == gen.Outcome(ran={"agent.mjs", "bystander.mjs", "fixture.mjs"})


def test_a_step_the_change_did_not_reach_runs_once_a_step_before_it_rewrites_its_input(gen, monkeypatch) -> None:
    tree = Tree(gen, monkeypatch, {"schema.mjs": {"schema.json": "new"}})
    outcome = tree.generate(
        [["schema.mjs"], ["types.mjs", "other.mjs"]], {"schema.mjs"}, {"types.mjs": {"schema.json"}}
    )
    assert tree.runs == [["schema.mjs"], ["types.mjs"]]
    assert outcome.ran == {"schema.mjs", "types.mjs"}


def test_a_failure_counts_until_the_step_passes(gen, monkeypatch) -> None:
    writes = {"writer.mjs": {"input.json": "new"}}
    reads = {"reader.mjs": {"input.json"}}
    healed = Tree(gen, monkeypatch, writes, [{"reader.mjs"}])
    assert healed.generate([["reader.mjs", "writer.mjs"]], {"reader.mjs", "writer.mjs"}, reads).failed == set()
    broken = Tree(gen, monkeypatch, writes, [{"writer.mjs"}, set()])
    assert broken.generate([["reader.mjs", "writer.mjs"]], {"reader.mjs", "writer.mjs"}, reads).failed == {"writer.mjs"}


def test_steps_that_never_settle_are_reported_as_maybe_stale(gen, monkeypatch, capsys) -> None:
    tree = Tree(gen, monkeypatch, {})
    monkeypatch.setattr(gen, "rewritten_since", lambda _: ["turn.json"])
    outcome = tree.generate([["ping.mjs", "pong.mjs"]], {"ping.mjs"}, {"ping.mjs": {"turn.json"}})
    assert len(tree.runs) == gen.ROUNDS
    assert gen.report([], outcome, []) == 1
    assert "may be stale: ping.mjs" in capsys.readouterr().err


def test_all_runs_every_step_and_again_what_ran_beside_a_rewrite(gen, programs, monkeypatch) -> None:
    tree = Tree(gen, monkeypatch, {CARDS: {"contracts/cards/schemas.json": "new"}})
    outcome = gen.generate(gen.plan("no-such-ref", everything=True))
    assert outcome == gen.Outcome(ran=set(programs))
    assert len(tree.runs) == len(gen.stages()) + 1
    assert tree.runs[0] == tree.runs[-1] == gen.stages()[0]


def test_a_step_that_reads_past_what_selects_it_fails_the_run(gen, tmp_path, monkeypatch, capsys) -> None:
    monkeypatch.setattr(gen, "ROOT", tmp_path)
    (tmp_path / "helper.py").write_text("VALUE = 1\n", encoding="utf-8")
    (tmp_path / "in.txt").write_text("in", encoding="utf-8")
    program = tmp_path / "generator.py"
    program.write_text("import helper\nopen('out.txt', 'w').write(open('in.txt').read())\n", encoding="utf-8")
    step = gen.Step("generator.py", ["generator.py"], [gen.PYTHON, str(program)], cwd=tmp_path)
    for ran in gen.run(step), gen.run(step):
        assert ran.passed
        assert {"helper.py", "in.txt"} <= ran.read
        assert "out.txt" in ran.written
        assert "helper.py" not in ran.written

    monkeypatch.setattr(gen, "repo_files", lambda _: ["generator.py", "helper.py", "in.txt", "out.txt"])
    known = type("Known", (), {"reaches": lambda _, path, program: path != "in.txt"})()
    unforeseen = gen.unforeseen_by(known)(ran)
    assert unforeseen == {"generator.py touched in.txt"}
    assert gen.report([], gen.Outcome(unforeseen=unforeseen), []) == 1
    assert "generator.py touched in.txt" in capsys.readouterr().err


def test_the_scripts_that_import_the_agent_share_one(gen, programs, monkeypatch) -> None:
    shared, alone = [], []
    monkeypatch.setattr(gen, "run_on_one_agent", lambda steps: shared.append({step.label for step in steps}) or [])
    monkeypatch.setattr(gen, "run", lambda step: alone.append(step.label))
    scripts = gen.steps(program for program in programs if program.startswith("scripts/"))

    gen.run_together(scripts)
    assert shared == [{CARDS, HOST, MODEL_TEXT, READ_TOOLS, TOOLS, VOCABULARIES, WIRE}]
    assert {FILE_SERVICE, SUBPROCESSORS} <= set(alone)
    assert not shared[0] & set(alone)

    alone.clear()
    gen.run_together([step for step in scripts if step.label in (CARDS, SUBPROCESSORS)])
    assert len(shared) == 1
    assert sorted(alone) == [CARDS, SUBPROCESSORS]


@pytest.fixture
def on_a_small_agent(gen, tmp_path, monkeypatch):
    files = {
        "agent_stub.py": "LOADED = open('loaded.txt').read()\n",
        "loaded.txt": "loaded",
        "writes.txt": "writes",
        "writes.py": "import agent_stub\nopen('out.txt', 'w').write(agent_stub.LOADED + open('writes.txt').read())\n",
        "breaks.py": "import agent_stub, sys\nagent_stub.LOADED = 'spoiled'\nsys.exit('it broke')\n",
    }
    for name, text in files.items():
        (tmp_path / name).write_text(text, encoding="utf-8")
    monkeypatch.setattr(gen, "ROOT", tmp_path)
    monkeypatch.setattr(gen, "LOADED_AGENT", tmp_path / "loaded_agent.py")
    steps = [gen.Step(name, [name], [gen.PYTHON, name], cwd=tmp_path) for name in ("breaks.py", "writes.py")]

    def run(load: str) -> list:
        (tmp_path / "loaded_agent.py").write_text(
            f"import sys\nsys.path[:0] = [{str(ROOT / 'ci')!r}, {str(tmp_path)!r}]\nimport loaded_agent\n"
            f"loaded_agent.load_every_plugin = lambda: {load}\nloaded_agent.main(sys.argv[1], sys.argv[2:])\n",
            encoding="utf-8",
        )
        return gen.run_on_one_agent(steps)

    return run


@pytest.mark.parametrize("load", ["__import__('agent_stub')", "sys.exit('no such plugin')"])
def test_steps_on_one_agent_keep_their_own_files_and_outcome(on_a_small_agent, tmp_path, capsys, load) -> None:
    breaks, writes = on_a_small_agent(load)
    assert (breaks.passed, writes.passed) == (False, True)
    said = capsys.readouterr()
    assert "it broke\n\n✗ breaks.py failed (exit 1)" in said.err
    assert ("runs alone: no such plugin" in said.out) == ("no such plugin" in load)
    assert (tmp_path / "out.txt").read_text(encoding="utf-8") == "loadedwrites"
    assert "out.txt" in writes.written
    assert not breaks.written & {"out.txt"}
    assert {"agent_stub.py", "loaded.txt", "writes.txt", "writes.py"} <= writes.read
    assert {"agent_stub.py", "loaded.txt", "breaks.py"} <= breaks.read
    assert "writes.txt" not in breaks.read


def test_the_module_graph_of_the_specs_names_repository_paths() -> None:
    if not (ROOT / "apps" / "workspace" / "node_modules" / "esbuild").exists():
        pytest.skip("the UI's packages are not installed")
    entry = "apps/workspace/bff/personal-shelf/collection.spec.ts"
    done = subprocess.run(
        ["node", "apps/workspace/scripts/modules-of.mjs", entry], cwd=ROOT, capture_output=True, text=True, check=True
    )
    assert {entry, "apps/workspace/tests/test-utils/generated-file.ts"} <= set(json.loads(done.stdout)[entry])
