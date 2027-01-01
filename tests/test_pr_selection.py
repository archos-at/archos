from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
TESTS = {
    "packages/agent/tests/test_prompt.py": "PROMPT = 'core/prompts/chat_static.md'",
    "tests/test_grounding.py": "FIXTURE = ROOT / 'tests/fixtures/citation_pipeline/grounding_block.txt'",
    "tests/test_decisions_eval.py": "CASES = sorted((ROOT / 'tests' / 'fixtures' / 'decisions').rglob('*.json'))",
    "tests/test_visual_eval.py": "SHAPES = list((ROOT / 'tests' / 'fixtures' / 'visual').iterdir())",
    "tests/test_project_yaml.py": "load('project.yaml')",
    "packages/agent/tests/judge_stub.py": (
        '"""Imported by path, as ``packages/AGENTS.md`` asks."""\n'
        "STORED = ROOT / 'fixtures' / 'answers' / 'stored.json'"
    ),
    "tests/test_compose.py": "load('deploy/compose/docker-compose.yaml')",
    "packages/knowledge-layer/tests/test_schema.py": "read('schemas.json')",
    "tests/test_gate.py": "DISK_INPUTS = ('apps/workspace/bff/project-intake/**', 'packages/brand/identity.json')",
}
READERS = {"bff/authz/authz-coverage.spec.ts": None}
DECLARED = {
    "app/api/authz-coverage.spec.ts": ("apps/workspace/app/api/**",),
    "bff/skills/legacy-names.spec.ts": ("packages/agent/src/agent/skills/legacy_names.py",),
    "tests/english-names.spec.ts": None,
}


@pytest.fixture(scope="module")
def mod():
    sys.path.insert(0, str(ROOT / "ci"))
    spec = importlib.util.spec_from_file_location("pr_selection", ROOT / "ci" / "pr_selection.py")
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def real_tests(mod):
    return mod._python_test_files()


@pytest.fixture(scope="module")
def real_specs(mod):
    return mod._disk_readers()


@pytest.fixture(scope="module")
def real_runners(mod):
    return mod.script_reach.runners()


def test_a_change_to_tested_python_selects(mod):
    mode, extra, _ = mod.decide_python(
        ["packages/agent/src/agent/common/llm_factory.py", "tests/test_x.py"], TESTS, recorded=True
    )

    assert (mode, extra) == ("select", [])


def test_without_a_recorded_database_everything_runs(mod):
    assert mod.decide_python(["packages/agent/src/agent/a.py"], TESTS, recorded=False)[0] == "full"


@pytest.mark.parametrize(
    "path",
    [
        "conftest.py",
        "tests/conftest.py",
        "packages/knowledge-layer/tests/conftest.py",
        "tests/fixtures/drafting_turns.py",
        "uv.lock",
        "pyproject.toml",
        "apps/agent-host/pyproject.toml",
        "Taskfile.yml",
        "taskfiles/backend.yml",
        ".github/actions/setup-python-env/action.yml",
        ".github/actions/setup-workspace/action.yml",
        ".github/actions/setup-bun/action.yml",
        "ci/pr_selection.py",
        "scripts/rls-test-db.sh",
        "configs/sources/at/ris/source.yaml",
        "configs/config_oib_openrouter.yml",
        "contracts/wire/v2/turn-cancelled.jsonl",
    ],
)
def test_what_changes_how_every_python_test_runs_forces_the_full_suite(mod, path):
    assert mod.decide_python([path], TESTS, recorded=True)[0] == "full"


@pytest.mark.parametrize(
    "path",
    ["scripts/release_notes/cli.py", "packages/ifc-spatial-py/x.py", "deploy/posthog/weekly-report/compact.py"],
)
def test_python_outside_the_tested_packages_forces_the_full_suite(mod, path):
    assert mod.decide_python([path], TESTS, recorded=True)[0] == "full"


SCRIPT = "scripts/prices/convert.py"
UNREACHED = {
    "tests/test_converter.py": "from converter import run",
    "tests/test_convert_page.py": "page = _load('convert', 'scripts/pages')",
    "tests/test_deploys.py": "DEPLOYS = sorted((ROOT / 'deploy').rglob('*.py'))",
}


def _selected(mod, runners, tests, script=SCRIPT):
    runners = {script: "def run(): ...", **runners}
    return mod.decide_python([script], {**UNREACHED, **tests}, recorded=True, runners=runners)


@pytest.mark.parametrize(
    "text",
    [
        "import convert",
        "import json, prices.convert as convert",
        "from scripts.prices import convert",
        "from prices.convert import (\n    Price,  # noqa: F401\n    run,\n)",
        "def test_run():\n    from convert import run",
        "from convert import run\ntry:\n    run()\nexcept OSError, ValueError:\n    raise",
        "subprocess.run([sys.executable, '-c', 'import convert; convert.run()'])",
        "subprocess.run([sys.executable, '-m', 'scripts.prices.convert'])",
        "monkeypatch.setattr('prices.convert.run', fake)",
        "SCRIPT = ROOT / 'scripts' / 'prices' / 'convert.py'",
        "subprocess.run(['python', f'{ROOT}/scripts/prices/convert.py'])",
        "convert = _load('convert', 'scripts/prices')",
    ],
)
def test_a_script_selects_the_tests_that_import_or_name_it(mod, text):
    assert _selected(mod, {}, {"tests/test_prices.py": text})[:2] == ("select", ["tests/test_prices.py"])


@pytest.mark.parametrize(
    ("file", "text"),
    [
        ("scripts/prices/cli.py", "from convert import run"),
        ("scripts/prices/cli.py", "from convert import run\ntry:\n    run()\nexcept OSError, ValueError:\n    raise"),
        ("scripts/prices/cli.sh", 'python3 "$HERE/convert.py" "$@"'),
        ("apps/workspace/backfills/prices.json", '{"run": "scripts/prices/convert.py"}'),
        ("tests/helpers/cli.py", "from convert import run"),
    ],
)
def test_a_script_selects_the_tests_that_hold_what_runs_it(mod, file, text):
    runners = {file: text, "scripts/prices/nightly.sh": f"exec {file}"}
    tests = {"tests/test_cli.py": f"CLI = '{file}'", "tests/test_nightly.py": "NIGHTLY = 'scripts/prices/nightly.sh'"}

    assert _selected(mod, runners, tests)[:2] == ("select", ["tests/test_cli.py", "tests/test_nightly.py"])


def test_a_package_of_scripts_selects_the_tests_that_import_any_of_it(mod):
    tests = {"tests/test_prices.py": "from prices.convert import run"}

    assert _selected(mod, {}, tests, "scripts/prices/__init__.py")[:2] == ("select", ["tests/test_prices.py"])


RUN_BY_A_TASK = {"taskfiles/prices.yml": "cmds: [python scripts/prices/convert.py]"}


@pytest.mark.parametrize(
    "text",
    [
        "SCRIPTS = sorted((ROOT / 'scripts').rglob('*.py'))",
        "SCRIPTS = sorted((ROOT / 'scripts' / 'prices').iterdir())",
        "SCRIPTS = sorted(ROOT.glob('scripts/*/*.py'))",
        "SCRIPTS = sorted(ROOT.rglob('*.py'))",
    ],
)
def test_a_script_selects_the_tests_that_walk_over_it(mod, text):
    assert _selected(mod, RUN_BY_A_TASK, {"tests/test_scripts.py": text})[:2] == ("select", ["tests/test_scripts.py"])


def test_a_script_selects_the_tests_that_hold_a_check_of_the_whole_tree(mod):
    runners = {**RUN_BY_A_TASK, "ci/checks/check_links.py": "files = subprocess.run(['git', 'ls-files'])"}
    tests = {"tests/test_check_links.py": "check = ROOT / 'ci' / 'checks' / 'check_links.py'"}

    assert _selected(mod, runners, tests)[:2] == ("select", ["tests/test_check_links.py"])


def test_a_script_only_a_task_runs_selects_no_test_of_the_tasks(mod):
    tests = {"tests/test_tasks.py": "yaml.safe_load('taskfiles/prices.yml')"}

    assert _selected(mod, RUN_BY_A_TASK, tests)[:2] == ("select", [])


def test_a_script_is_told_apart_from_its_namesake_by_the_directory(mod):
    runners = {"scripts/pages/convert.py": "def run(): ..."}
    tests = {
        "tests/test_pages.py": "PAGES = ROOT / 'scripts/pages/convert.py'",
        "tests/test_prices.py": "PRICES = ROOT / 'scripts/prices/convert.py'",
        "tests/test_either.py": "SCRIPT = HERE / 'convert.py'",
    }

    assert _selected(mod, runners, tests)[:2] == ("select", ["tests/test_either.py", "tests/test_prices.py"])


@pytest.mark.parametrize(
    ("runners", "tests", "why"),
    [
        ({}, {}, "is named by no code"),
        ({}, {"tests/test_scripts.py": "SCRIPTS = (ROOT / 'scripts').rglob('*.py')"}, "is named by no code"),
        (
            {},
            {"tests/conftest.py": "from prices.convert import run"},
            "is loaded with a whole directory of tests by tests/conftest.py",
        ),
        (
            {"scripts/prices/cli.py": "import convert"},
            {"tests/fixtures/prices.py": "import cli"},
            "is loaded with a whole directory of tests by tests/fixtures/prices.py, through scripts/prices/cli.py",
        ),
        (
            {"packages/agent/src/agent/prices.py": "raise SystemExit('run scripts/prices/convert.py first')"},
            {},
            "is named in what the product runs, packages/agent/src/agent/prices.py",
        ),
        (
            {"ci/pr_selection.py": "from cli import run", "scripts/prices/cli.py": "import convert"},
            {},
            "decides which tests run, in ci/pr_selection.py, through scripts/prices/cli.py",
        ),
    ],
    ids=["named nowhere", "only walked over", "a conftest", "a fixture", "the product", "the selection"],
)
def test_a_script_nothing_connects_to_its_tests_forces_the_full_suite(mod, runners, tests, why):
    mode, extra, reason = _selected(mod, runners, tests)

    assert (mode, extra) == ("full", [])
    assert reason.startswith(f"{SCRIPT} {why}")


def test_one_script_nothing_connects_forces_the_full_suite_for_all(mod):
    unknown = "scripts/prices/forgotten.py"
    runners = {SCRIPT: "", unknown: ""}
    tests = {"tests/test_prices.py": "import convert"}

    assert mod.decide_python([SCRIPT, unknown], tests, recorded=True, runners=runners)[0] == "full"


def test_a_script_that_is_gone_forces_the_full_suite(mod):
    tests = {"tests/test_prices.py": "import convert"}

    mode, _, reason = mod.decide_python([SCRIPT], tests, recorded=True, runners={"scripts/other.py": ""})

    assert (mode, reason) == ("full", f"{SCRIPT} is gone, so what ran it is unknown")


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("scripts/local-stack/sample-office.py", {"tests/test_local_stack_scripts.py", "tests/test_door_benchmark.py"}),
        (
            "scripts/backfills/files_adopt_stored_objects.py",
            {
                "packages/knowledge-layer/tests/test_registered_backend_backfills.py",
                "tests/test_files_adopt_stored_objects.py",
            },
        ),
        ("scripts/release_notes/rules.py", {"tests/test_release_notes.py"}),
        ("ci/checks/check_data_flow_register.py", {"tests/test_data_flow_register.py", "tests/test_check_docs.py"}),
        ("ci/checks/repo_files.py", {"tests/test_check_comments.py", "tests/test_check_nesting.py"}),
        ("apps/agent-host/entrypoint.py", {"tests/test_entrypoint_roles.py", "tests/test_image_inputs.py"}),
    ],
)
def test_a_script_selects_its_tests_in_the_real_tree(mod, real_tests, real_runners, path, expected):
    mode, extra, reason = mod.decide_python([path], real_tests, recorded=True, runners=real_runners)

    assert mode == "select", reason
    assert expected <= set(extra)
    assert len(extra) < len(real_tests) / 10


@pytest.mark.parametrize(
    "path",
    [
        "ci/test_shard.py",
        "scripts/checkout/venv_state.py",
        "scripts/checkout/xdist_workers.py",
        "scripts/generate/wire_schema.py",
    ],
)
def test_a_script_every_test_loads_or_the_product_names_runs_every_suite_in_the_real_tree(
    mod, real_tests, real_runners, path
):
    assert mod.decide_python([path], real_tests, recorded=True, runners=real_runners)[0] == "full"


def _modules_the_selection_loads():
    seen, pending = set(), ["pr_selection"]
    while pending:
        name = pending.pop()
        if name in seen or not (ROOT / "ci" / f"{name}.py").exists():
            continue
        seen.add(name)
        pending += re.findall(r"^\s*(?:from|import) (\w+)", (ROOT / "ci" / f"{name}.py").read_text(), re.MULTILINE)
    return sorted(f"ci/{name}.py" for name in seen)


def test_a_change_to_any_module_the_selection_loads_runs_every_python_suite(mod, real_tests, real_runners):
    modules = _modules_the_selection_loads()

    assert {*mod.PY_SELECTION, "ci/passed_tiers.py", "ci/github_api.py"} <= set(modules)
    for path in modules:
        assert mod.decide_python([path], real_tests, recorded=True, runners=real_runners)[0] == "full", path


def test_a_change_inside_the_tested_packages_searches_for_no_runner(mod):
    assert mod.runners_of(["packages/agent/src/agent/turn.py", "scripts/rls-test-db.sh", "tests/test_x.py"]) == {}


PRICES = "configs/prices.yaml"
GENERATOR = "PRICES = ROOT / 'configs' / 'prices.yaml'"
GENERATED = {
    "tests/test_price_page.py": "page = _load('price_page', 'scripts/generate')",
    "tests/test_price_list.py": "script = ROOT / 'scripts' / 'generate' / 'price_page.py'",
    "tests/test_other.py": "assert 'prices'",
}


def test_an_input_only_a_generator_reads_selects_the_tests_that_hold_the_generator(mod):
    code = {"scripts/generate/price_page.py": GENERATOR, "tests/test_price_check.py": "'configs/prices.yaml'"}
    tests = {**GENERATED, "tests/test_price_check.py": "'configs/prices.yaml'"}

    assert mod.decide_python([PRICES], tests, recorded=True, code=code)[:2] == (
        "select",
        ["tests/test_price_check.py", "tests/test_price_list.py", "tests/test_price_page.py"],
    )
    assert mod.decide_rls([PRICES], READERS, code)[0] == "select"


def test_an_input_selects_the_tests_that_hold_a_check_of_the_whole_tree(mod):
    code = {
        "scripts/generate/price_page.py": GENERATOR,
        "ci/checks/check_links.py": "files = subprocess.run(['git', 'ls-files'])",
        "ci/checks/listing.py": "files = subprocess.run(['git', 'ls-files'])",
    }
    tests = {**GENERATED, "tests/test_check_links.py": "check = ROOT / 'ci' / 'checks' / 'check_links.py'"}

    mode, extra, _ = mod.decide_python([PRICES], tests, recorded=True, code=code)

    assert (mode, "tests/test_check_links.py" in extra) == ("select", True)


@pytest.mark.parametrize(
    "text",
    [
        "PRICES = 'configs/prices.yaml'",
        "PRICES = Path('configs') / 'prices.yaml'",
        "PRICES = os.path.join(root, 'configs', 'prices.yaml')",
        "const prices = join(root, 'configs', 'prices.yaml')",
        "def load(name): return read(f'{root}/configs/{name}.yaml')",
        "def load(name): return ROOT / 'configs' / name",
        "every = sorted((ROOT / 'configs').rglob('*.yaml'))",
        "every = [ROOT / name for name in ('configs', 'contracts')]",
        "every = glob('configs/*.yaml')",
        "ls $ROOT/configs | sort",
        "CONFIG_DIR = Path(os.environ['CONFIG_DIR'])\nPRICES = CONFIG_DIR / 'prices.yaml'",
    ],
)
@pytest.mark.parametrize(
    "file", ["packages/agent/src/agent/prices.py", "packages/agent/tests/testing/agent_testing/prices.py"]
)
def test_an_input_the_code_can_read_at_run_time_forces_the_full_suite(mod, file, text):
    code = {"scripts/generate/price_page.py": GENERATOR, file: text}

    mode, _, reason = mod.decide_python([PRICES], GENERATED, recorded=True, code=code)

    assert (mode, reason) == ("full", f"{PRICES} is read at run time by {file}")
    assert mod.decide_rls([PRICES], READERS, code)[0] == "full"


@pytest.mark.parametrize(
    "text",
    [
        "NORMS = 'configs/norms'",
        "NORMS = Path('configs') / 'norms' / name",
        "raise ValueError('nim configs no longer supported')",
        "from agent.contracts import Answer",
        "every = glob('configs/config_*.yml')",
    ],
)
def test_code_that_reads_another_input_leaves_this_one_selected(mod, text):
    code = {"scripts/generate/price_page.py": GENERATOR, "packages/agent/src/agent/norms.py": text}

    assert mod.decide_python([PRICES], GENERATED, recorded=True, code=code)[0] == "select"


def test_an_input_named_by_one_the_code_reads_at_run_time_forces_the_full_suite(mod):
    code = {
        "packages/agent/src/agent/turn.py": "CONFIG = 'configs/config_oib_openrouter.yml'",
        "configs/config_oib_openrouter.yml": "prices: configs/prices.yaml",
        "scripts/generate/price_page.py": GENERATOR,
    }

    assert mod.decide_python([PRICES], GENERATED, recorded=True, code=code)[0] == "full"
    assert mod.decide_rls([PRICES], READERS, code)[0] == "full"


@pytest.mark.parametrize(
    "code",
    [
        None,
        {},
        {"ci/checks/check_registers.py": "every = (ROOT / 'configs').rglob('*.yaml')"},
        {"scripts/generate/unheld.py": GENERATOR},
    ],
    ids=["not searched", "named nowhere", "only walked over", "read by a tool no test holds"],
)
def test_an_input_nothing_shows_the_readers_of_forces_the_full_suite(mod, code):
    assert mod.decide_python([PRICES], GENERATED, recorded=True, code=code)[0] == "full"


def test_an_isolation_suite_is_judged_by_what_the_workspace_reads(mod):
    contract = "contracts/inbound-address.json"
    tests = {"apps/agent-host/tests/test_mail.py": "json.loads(read('contracts/inbound-address.json'))"}

    in_the_workspace = {"apps/workspace/bff/inbound-mail/address.ts": f"readFileSync('../../{contract}')"}
    assert mod.decide_rls([contract], READERS, in_the_workspace)[0] == "full"
    assert mod.decide_python([contract], tests, recorded=True, code=in_the_workspace)[0] == "select"

    in_the_backend = {"apps/agent-host/src/agent_host/mail.py": f"read('{contract}')"}
    assert mod.decide_rls([contract], READERS, in_the_backend)[0] == "select"
    assert mod.decide_python([contract], tests, recorded=True, code=in_the_backend)[0] == "full"


@pytest.mark.parametrize(
    "path",
    [
        "configs/config_oib_openrouter.yml",
        "configs/knowledge-packs/at.json",
        "configs/knowledge-packs/ch-new.json",
        "configs/norms/at/registry.yml",
        "configs/residency/cells.yaml",
        "configs/sources/at/ris/source.yml",
        "configs/subprocessors/openrouter.yaml",
        "contracts/cards/schemas.json",
        "contracts/wire/v2.schema.json",
        "-".join(("configs/new", "register.yaml")),
    ],
)
def test_the_inputs_the_product_reads_at_run_time_run_every_suite_in_the_real_tree(mod, real_tests, real_specs, path):
    code = mod.run_time_inputs.code_naming([path])

    assert mod.decide_python([path], real_tests, recorded=True, code=code)[0] == "full"
    assert mod.decide_rls([path], real_specs, code)[0] == "full"


def test_a_view_the_feature_map_generates_selects_the_test_that_reads_every_query(mod, real_tests):
    changed = ["deploy/posthog/views/feature_events.sql"]
    code = mod.run_time_inputs.code_naming(changed)

    assert "tests/test_posthog_alert_sources.py" in mod.decide_python(changed, real_tests, recorded=True, code=code)[1]


def test_a_change_without_an_input_searches_no_code(mod):
    assert mod.run_time_inputs.code_naming(["packages/agent/src/agent/turn.py", "configs-of-mine/a.yml"]) == {}


@pytest.mark.parametrize("path", ["ci/pr_selection.py", "ci/run_time_inputs.py"])
def test_a_change_to_the_selection_is_not_judged_by_itself(mod, path):
    assert mod.decide_python([path], TESTS, recorded=True)[0] == "full"
    assert mod.decide_ui([path], READERS)[0] == "full"


def test_an_eval_harness_is_python_testmon_sees(mod):
    changed = ["evals/oib-retrieval/src/oib_retrieval/metrics.py", "evals/oib-retrieval/tests/test_x.py"]

    assert mod.decide_python(changed, TESTS, recorded=True)[0] == "select"


def test_a_non_python_input_adds_every_test_that_names_it(mod):
    mode, extra, _ = mod.decide_python(["deploy/compose/docker-compose.yaml"], TESTS, recorded=True)

    assert (mode, extra) == ("select", ["tests/test_compose.py"])


@pytest.mark.parametrize("path", ["apps/workspace/bff/project-intake/needs.ts", "packages/brand/identity.json"])
def test_a_non_python_input_a_test_declares_selects_that_test(mod, path):
    assert mod.decide_python([path], TESTS, recorded=True)[:2] == ("select", ["tests/test_gate.py"])


def test_a_file_named_only_by_its_basename_still_counts(mod):
    changed = ["packages/knowledge-layer/src/knowledge_layer/vector_store/schemas.json"]

    assert mod.decide_python(changed, TESTS, recorded=True)[1] == ["packages/knowledge-layer/tests/test_schema.py"]


def test_package_data_no_test_names_forces_the_full_suite(mod):
    assert mod.decide_python(["packages/agent/src/agent/core/prompts/unnamed.md"], TESTS, recorded=True)[0] == "full"


def test_a_fixture_selects_the_tests_that_read_it(mod):
    changed = ["tests/fixtures/citation_pipeline/grounding_block.txt"]

    assert mod.decide_python(changed, TESTS, recorded=True)[:2] == ("select", ["tests/test_grounding.py"])


def test_a_fixture_read_through_its_directory_selects_that_test(mod):
    changed = ["tests/fixtures/decisions/holdout/case_7.json"]

    assert mod.decide_python(changed, TESTS, recorded=True)[:2] == ("select", ["tests/test_decisions_eval.py"])


def test_a_fixture_selects_the_directory_reader_even_when_its_name_matches_another_test(mod):
    selected = mod.decide_python(["tests/fixtures/visual/project.yaml"], TESTS, recorded=True)[1]

    assert {"tests/test_visual_eval.py", "tests/test_project_yaml.py"} <= set(selected)


def test_a_file_only_a_helper_reads_forces_the_full_suite(mod):
    changed = ["tests/fixtures/answers/stored.json"]

    assert mod.decide_python(changed, TESTS, recorded=True)[0] == "full"


def test_a_file_a_support_package_reads_selects_the_tests_that_import_it(mod):
    tests = {
        "packages/agent/tests/testing/agent_testing/exposure.py": "EXPOSURE = ROOT / 'tests/fixtures/exposure.json'",
        "packages/agent/tests/tools/test_exposure_config.py": "from agent_testing.exposure import EXPOSURE",
        "packages/agent/tests/test_framing.py": "from agent_testing import exposure, langfuse",
        "packages/agent/tests/test_other.py": "from agent_testing.langfuse import trace",
    }

    mode, selected, _ = mod.decide_python(["tests/fixtures/exposure.json"], tests, recorded=True)

    assert (mode, selected) == (
        "select",
        ["packages/agent/tests/test_framing.py", "packages/agent/tests/tools/test_exposure_config.py"],
    )


def test_a_support_package_no_test_imports_still_forces_the_full_suite(mod):
    tests = {"packages/knowledge-layer/testing/knowledge_layer_testing/pdfs.py": "PDF = 'fixtures/scan.pdf'"}

    assert mod.decide_python(["tests/fixtures/scan.pdf"], tests, recorded=True)[0] == "full"


def test_python_in_a_support_package_is_python_testmon_sees(mod):
    changed = ["packages/knowledge-layer/testing/knowledge_layer_testing/vector_store.py"]

    assert mod.decide_python(changed, TESTS, recorded=True)[0] == "select"


SPAWNING = {
    "packages/agent/tests/testing/agent_testing/tool_payloads.py": "subprocess.run([sys.executable, '-c', BUILD])",
    "packages/agent/tests/core/test_static_prefix_size.py": "from agent_testing.tool_payloads import built_tools",
    "tests/test_import_weight.py": "subprocess.run([sys.executable, '-c', CODE])",
    "packages/agent/tests/test_other.py": "from agent_testing.langfuse import trace",
}


def test_package_python_adds_every_test_that_runs_it_in_a_subprocess(mod):
    changed = ["packages/knowledge-layer/src/knowledge_layer/browse/tool_text.py"]

    mode, extra, reason = mod.decide_python(changed, SPAWNING, recorded=True)

    assert (mode, extra) == (
        "select",
        ["packages/agent/tests/core/test_static_prefix_size.py", "tests/test_import_weight.py"],
    )
    assert "2 that run package code in a subprocess" in reason


def test_a_change_to_a_test_adds_no_subprocess_test(mod):
    assert mod.decide_python(["packages/agent/tests/test_other.py"], SPAWNING, recorded=True)[:2] == ("select", [])


MEASURED = "from agent_testing.measured_child import run_python"
MEASURING = {
    "packages/agent/tests/testing/agent_testing/measured_child.py": "subprocess.run([sys.executable, *args])",
    "packages/agent/tests/testing/agent_testing/tool_payloads.py": MEASURED,
    "packages/agent/tests/core/test_static_prefix_size.py": "from agent_testing.tool_payloads import built_tools",
    "packages/agent/tests/common/test_schema.py": MEASURED,
    "tests/test_import_weight.py": "subprocess.run([sys.executable, '-c', CODE])",
}


def test_a_python_change_leaves_a_measured_subprocess_to_testmon(mod):
    changed = ["packages/knowledge-layer/src/knowledge_layer/browse/tool_text.py"]

    assert mod.decide_python(changed, MEASURING, recorded=True)[1] == ["tests/test_import_weight.py"]


def test_package_data_runs_every_test_whose_measured_subprocess_may_read_it(mod):
    changed = ["packages/agent/src/agent/core/prompts/chat_static.md", "packages/agent/src/agent/core/turn.py"]

    mode, extra, reason = mod.decide_python(changed, {**MEASURING, "tests/test_x.py": "chat_static.md"}, recorded=True)

    assert (mode, extra) == (
        "select",
        [
            "packages/agent/tests/common/test_schema.py",
            "packages/agent/tests/core/test_static_prefix_size.py",
            "tests/test_import_weight.py",
            "tests/test_x.py",
        ],
    )
    assert "2 whose measured subprocess may read" in reason


def test_the_prompt_size_test_is_measured_in_the_real_tree(mod):
    _, measured, unconnected = mod._spawners(mod._python_test_files())

    assert unconnected is None
    assert "packages/agent/tests/core/test_static_prefix_size.py" in measured
    assert "packages/agent/tests/common/test_backend_tools_schema.py" in measured


def test_package_data_runs_the_prompt_size_test_too(mod):
    changed = ["packages/agent/src/agent/core/prompts/chat_static.md"]

    mode, extra, _ = mod.decide_python(changed, mod._python_test_files(), recorded=True)

    assert mode == "select"
    assert "packages/agent/tests/core/test_static_prefix_size.py" in extra


def test_a_spawning_helper_no_test_connects_to_forces_the_full_suite(mod):
    tests = {**SPAWNING, "tests/helpers/run.py": "subprocess.run([sys.executable, '-m', 'agent'])"}
    changed = ["packages/agent/src/agent/core/turn_tools.py"]

    mode, _, reason = mod.decide_python(changed, tests, recorded=True)

    assert mode == "full"
    assert "tests/helpers/run.py" in reason


def test_a_document_a_helper_only_cites_selects_nothing_extra(mod):
    assert mod.decide_python(["packages/AGENTS.md"], TESTS, recorded=True)[:2] == ("select", [])


def test_a_fixture_no_test_names_forces_the_full_suite(mod):
    assert mod.decide_python(["tests/fixtures/orphan/data.json"], TESTS, recorded=True)[0] == "full"


def test_an_eval_fixture_no_test_names_forces_the_full_suite(mod):
    changed = ["evals/oib-retrieval/fixtures/vector_channel_recorded.json"]

    assert mod.decide_python(changed, TESTS, recorded=True)[0] == "full"


def test_a_lookup_failure_answers_no_database(mod, monkeypatch):
    monkeypatch.delenv("CI_RUNNER", raising=False)

    def broken(_path):
        raise OSError("network")

    assert mod.recorded_database(broken) is False
    assert mod.recorded_database(lambda _path: {"actions_caches": []}) is False
    assert mod.recorded_database(lambda _path: {"actions_caches": [{"key": mod.CACHE_PREFIX + "x"}]}) is True


def test_on_our_runners_the_database_in_the_cluster_cache_counts_as_recorded(mod, monkeypatch):
    def unasked(_path):
        raise AssertionError("GitHub's API does not list the cluster's cache")

    monkeypatch.setenv("CI_RUNNER", "dev-cluster")
    assert mod.recorded_database(unasked) is True

    plan = yaml.safe_load((ROOT / mod.WORKFLOW).read_text(encoding="utf-8"))["jobs"]["changes"]
    [step] = [step for step in plan["steps"] if step.get("id") == "pysel"]
    assert step["env"]["CI_RUNNER"] == "${{ vars.CI_RUNNER }}"


def test_a_selection_without_a_restored_database_deselects_no_test():
    cmds = yaml.safe_load((ROOT / "taskfiles" / "backend.yml").read_text(encoding="utf-8"))["tasks"][
        "be:test:affected"
    ]["cmds"]

    assert "--testmon-forceselect --testmon-nocollect" in cmds[0]


def test_every_cached_test_database_is_keyed_by_how_it_was_recorded(mod):
    keys: list[str] = []
    for workflow in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
        for job in yaml.safe_load(workflow.read_text(encoding="utf-8"))["jobs"].values():
            for step in job.get("steps", []):
                given = step.get("with", {})
                if step.get("uses", "").startswith("actions/cache/") and ".testmondata" in given.get("path", ""):
                    keys += [given["key"], *filter(None, given.get("restore-keys", "").split("\n"))]
    assert keys
    assert [key for key in keys if not key.startswith(mod.CACHE_PREFIX)] == []


def test_a_ui_change_leaves_its_importers_to_bun_and_selects_every_disk_reader(mod):
    mode, files, _ = mod.decide_ui(["apps/workspace/ui/features/chat/x.tsx"], READERS)

    assert mode == "select"
    assert files == ["bff/authz/authz-coverage.spec.ts"]


def test_a_changed_disk_reader_is_left_to_bun_so_it_runs_once(mod):
    _, files, _ = mod.decide_ui(["apps/workspace/app/api/authz-coverage.spec.ts"], DECLARED)

    assert files == ["tests/english-names.spec.ts"]


def test_bun_diffs_from_the_base_itself_and_from_the_green_commit_it_chose(mod, monkeypatch):
    monkeypatch.setattr(mod, "_git", lambda *args: "b4se\n" if args == ("rev-parse", "origin/develop") else "")
    paths = ["apps/workspace/ui/x.tsx"]

    assert mod.changed_since("origin/develop", (paths, "the base m3rge", "base", "m3rge")) == "b4se"
    assert mod.changed_since("origin/develop", (paths, "gr33n, whose tests passed", "green", "gr33n")) == "gr33n"


@pytest.mark.parametrize(
    "path",
    [
        "apps/workspace/package.json",
        "apps/workspace/bun.lock",
        "apps/workspace/tsconfig.json",
        "apps/workspace/bunfig.toml",
        "apps/workspace/config/test-runner/setup.ts",
        "apps/workspace/tests/mocks/handlers.ts",
        "apps/workspace/ui/features/documents/types.ts",
        "taskfiles/workspace.yml",
        ".github/actions/setup-bun/action.yml",
        ".github/actions/setup-workspace/action.yml",
        "ci/pr_selection.py",
    ],
)
def test_what_every_spec_loads_forces_the_full_ui_suite(mod, path):
    assert mod.decide_ui([path], READERS)[0] == "full"


@pytest.mark.parametrize(
    "path",
    [
        "apps/workspace/migrations/0310_x.sql",
        "apps/workspace/bff/db/index.ts",
        "apps/workspace/tests/test-utils/spec-database.ts",
        "deploy/postgres/rename-legacy-names.sh",
        "scripts/rls-test-db/suites.txt",
        "configs/knowledge-packs/at.json",
        "apps/workspace/package.json",
        "packages/agent/src/agent/common/source_kinds.py",
    ],
)
def test_what_decides_who_reads_a_row_runs_every_isolation_suite(mod, path):
    assert mod.decide_rls([path], READERS)[0] == "full"


def test_another_workspace_change_selects_the_isolation_suites_it_reaches(mod):
    assert mod.decide_rls(["apps/workspace/bff/permits/repository.ts"], READERS)[0] == "select"


def test_a_config_the_bff_reads_still_runs_the_disk_readers(mod):
    mode, files, _ = mod.decide_ui(["configs/config_oib_openrouter.yml"], READERS)

    assert (mode, files) == ("select", list(READERS))


@pytest.mark.parametrize("path", ["tests/fixtures/skills_door/search_payload.json", "ci/browser_work_loops.json"])
def test_a_file_outside_the_ui_runs_the_specs_that_read_it(mod, path):
    assert mod.decide_ui([path], READERS)[:2] == ("select", list(READERS))


def test_every_spec_bun_runs_is_one_the_selection_sees(mod):
    tracked = mod._names("ls-files", "--", f"{mod.UI}*.spec.*", f"{mod.UI}*.test.*")
    specs = [path.removeprefix(mod.UI) for path in tracked if not path.startswith(f"{mod.UI}e2e/")]

    assert specs
    assert [path for path in specs if not mod._matches(path, mod.UI_SPECS)] == []


def test_the_disk_readers_are_found_by_what_they_do(mod):
    readers = mod._disk_readers()

    assert readers, "no UI spec reads from disk any more? then the rule is stale"
    assert all(not path.startswith("node_modules/") for path in readers)
    for path in readers:
        source = (ROOT / mod.UI / path).read_text(encoding="utf-8")
        assert mod.READS_DISK.search(source) or mod.DISK_INPUTS.search(source), path
    assert "tests/english-names.spec.ts" in readers


def test_a_spec_reads_disk_by_what_it_calls_or_by_what_it_declares_and_only_if_bun_runs_it(mod, tmp_path, monkeypatch):
    specs = {
        "bunfig.toml": '[test]\npathIgnorePatterns = ["e2e/**"]\n',
        "bff/reads.spec.ts": "import { readFileSync } from 'node:fs'\n",
        "bff/through-a-helper.spec.ts": "// @disk-inputs: shared/**\nimport { walk } from './walk'\n",
        "bff/pure.spec.ts": "import { walk } from './walk'\n",
        "e2e/browser.spec.ts": "import { readFileSync } from 'node:fs'\n",
        ".cache/left-by-a-run.spec.ts": "import { readFileSync } from 'node:fs'\n",
    }
    for path, text in specs.items():
        (tmp_path / mod.UI / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / mod.UI / path).write_text(text, encoding="utf-8")
    monkeypatch.setattr(mod, "ROOT", tmp_path)

    assert mod._disk_readers() == {
        "bff/reads.spec.ts": None,
        "bff/through-a-helper.spec.ts": ("apps/workspace/shared/**",),
    }


def test_a_declaring_reader_runs_only_when_its_inputs_change(mod):
    mode, files, _ = mod.decide_ui(["apps/workspace/ui/features/chat/x.tsx"], DECLARED)

    assert mode == "select"
    assert files == ["tests/english-names.spec.ts"]

    _, files, _ = mod.decide_ui(["apps/workspace/app/api/projects/route.ts"], DECLARED)
    assert "app/api/authz-coverage.spec.ts" in files


def test_a_declared_input_outside_the_ui_selects_its_reader(mod):
    mode, files, _ = mod.decide_ui(["packages/agent/src/agent/skills/legacy_names.py"], DECLARED)

    assert mode == "select"
    assert files == ["bff/skills/legacy-names.spec.ts", "tests/english-names.spec.ts"]


def test_the_declaration_is_read_relative_to_the_ui(mod):
    source = "// @disk-inputs: app/api/**, ../../contracts/wire/v2/**\nimport x from 'y'\n"

    assert mod.declared_inputs(source) == ("apps/workspace/app/api/**", "contracts/wire/v2/**")
    assert mod.declared_inputs("import x from 'y'\n") is None
    (route,) = mod.declared_inputs("// @disk-inputs: app/api/v1/[...path]/route.ts\n")
    assert mod._matches("apps/workspace/app/api/v1/[...path]/route.ts", [route])
    assert not mod._matches("apps/workspace/app/api/v1/p/route.ts", [route])
    spawning = "// @disk-inputs: app/**\nimport { execFileSync } from 'node:child_process'\n"
    assert mod.declared_inputs(spawning) is None


def test_the_reference_that_forces_fewer_full_suites_wins(mod):
    whole = (
        ["packages/agent/src/agent/a.py", "packages/agent/src/agent/b.py", "packages/agent/src/agent/c.py"],
        "the base",
        "base",
    )
    since_green = (
        ["packages/agent/src/agent/a.py", "pyproject.toml"],
        "the last green run",
        "green",
    )  # develop moved

    def full_suites(candidate):
        return mod.decide_python(candidate[0], TESTS, recorded=True)[0] == "full"

    assert mod.cheaper([whole, since_green], full_suites) == whole


def test_with_equal_cost_the_smaller_reference_wins(mod):
    whole = (["packages/agent/src/agent/a.py", "packages/agent/src/agent/b.py"], "the base", "base")
    since_green = (
        ["packages/agent/src/agent/b.py"],
        "the last green run",
        "green",
    )  # a push that answered a review

    assert mod.cheaper([whole, since_green], lambda _paths: 0) == since_green


TREE_READING = {
    **TESTS,
    "tests/test_generated_files.py": 'subprocess.run(["git", "grep", "-l", "-F", "SWITCH"])',
    "tests/test_repo_layout.py": "files = _run('git ls-files')",
}


def test_a_spec_change_runs_every_test_that_reads_the_whole_tree(mod):
    mode, extra, reason = mod.decide_python(
        ["apps/workspace/bff/conversation-context/wire.spec.ts"], TREE_READING, recorded=True
    )

    assert (mode, extra) == ("select", ["tests/test_generated_files.py", "tests/test_repo_layout.py"])
    assert "2 that read the whole tracked tree" in reason


def test_the_real_tree_readers_are_found(mod):
    extra = mod.decide_python(["apps/workspace/bff/x.spec.ts"], mod._python_test_files(), recorded=True)[1]

    assert "tests/test_generated_files.py" in extra


def test_without_python_the_suites_with_a_named_test_run_beside_the_agent_hosts(mod):
    assert mod.python_jobs(["apps/workspace/public/sw.js"], ["tests/test_names.py"]) == [
        {"suite": "core"},
        {"suite": "api"},
    ]
    assert mod.python_jobs(["docs/x.json"], ["packages/public-sources/tests/test_a.py"]) == [
        {"suite": "api"},
        {"suite": "sources"},
    ]
    assert mod.python_jobs(["apps/workspace/migrations/1.sql"], []) == [{"suite": "api"}]


@pytest.mark.parametrize("changed", ["uv.lock", "packages/agent/pyproject.toml"])
def test_a_changed_dependency_runs_every_suite_testmon_can_select_from(mod, changed):
    suites = [job["suite"] for job in mod.python_jobs([changed], [])]

    assert suites == ["core"] * 4 + ["api", "sources"]


def test_without_the_full_suite_the_changed_tests_the_namers_and_the_tree_readers_run(mod):
    test_files = {
        "tests/test_flows.py": "open('configs/flows.yaml')",
        "tests/test_other.py": "pass",
        "tests/test_mine.py": "pass",
        "tests/test_tree.py": "subprocess.run(['git', 'ls-files'])",
        "tests/testing/flow_testing.py": "'flows.yaml'",
    }

    named = mod.tests_to_run_by_name(["configs/flows.yaml", "tests/test_mine.py", "uv.lock"], test_files)

    assert named == ["tests/test_flows.py", "tests/test_mine.py", "tests/test_tree.py"]


def test_a_python_change_runs_every_affected_suite(mod):
    suites = [job["suite"] for job in mod.python_jobs(["packages/agent/src/agent/a.py"], [])]

    assert suites == ["core"] * 4 + ["api", "sources"]


def test_every_named_test_file_belongs_to_a_suite_that_runs_it(mod):
    roots = tuple(root for suite in mod.SUITE_ROOTS.values() for root in suite)
    named = [path for path in mod._python_test_files() if Path(path).name.startswith("test_")]

    assert [p for p in named if not p.startswith(roots) and not p.startswith("packages/ifc-spatial-py/")] == []


def test_only_a_change_to_the_job_that_runs_a_suite_runs_that_suite_in_full(mod):
    now = (ROOT / mod.WORKFLOW).read_text(encoding="utf-8")

    def before(job: str) -> str:
        return now.replace(f"\n  {job}:\n", f"\n  {job}:\n    # as it was\n")

    assert mod.rewired(now, now) == set()
    assert mod.rewired(before("workspace-e2e"), now) == set()
    assert mod.rewired(before("workspace-test"), now) == {"ui"}
    assert mod.rewired(before("workspace-rls"), now) == {"rls"}
    assert mod.rewired(before("backend-affected"), now) == {"py"}
    assert set(mod.jobs_of(now)).issuperset(job for jobs in mod.SUITE_JOBS.values() for job in jobs)


def test_a_push_is_compared_with_the_exact_files_the_last_green_run_tested(mod, monkeypatch):
    monkeypatch.setattr(mod, "_git", lambda *_args: "b" * 40)
    monkeypatch.setattr(mod, "_names", lambda *args: ["one"] if "t" * 40 in args else ["one", "two"])

    monkeypatch.setattr(mod, "available", lambda _commit: True)
    assert [(paths, kind) for paths, _, kind, _ in mod.changed_paths("base", "t" * 40)] == [
        (["one", "two"], "base"),
        (["one"], "green"),
    ]
    monkeypatch.setattr(mod, "available", lambda _commit: False)
    assert [kind for *_, kind, _ in mod.changed_paths("base", "t" * 40)] == ["base"]
    assert [kind for *_, kind, _ in mod.changed_paths("base", "")] == ["base"]
