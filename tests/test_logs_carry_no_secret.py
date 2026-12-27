"""The two Semgrep registry rules CI leaves out judge words and shapes; these judge what the house's own code does."""

from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [*ROOT.glob("packages/*/src"), *ROOT.glob("apps/*/src")]
LEVELS = {"debug", "info", "warning", "error", "exception", "critical", "log"}
SECRET_WORD = re.compile(r"(token|secret|password|passwd|api_?key|credentials?|authorization)", re.IGNORECASE)
SECRET = re.compile(rf"(^|_){SECRET_WORD.pattern}$", re.IGNORECASE)
# Each looks its argument up in a table written in the code.
DYNAMIC_IMPORTS = {"packages/agent/src/agent/lazy_exports.py", "packages/agent/src/agent/legacy_paths.py"}


def _files():
    for root in SOURCES:
        yield from root.rglob("*.py")


def _logged(call: ast.Call) -> list[ast.expr]:
    receiver = getattr(call.func, "value", None)
    name = getattr(receiver, "id", getattr(receiver, "attr", ""))
    if getattr(call.func, "attr", "") not in LEVELS or "log" not in name.lower():
        return []
    values = [*call.args, *(keyword.value for keyword in call.keywords if keyword.arg != "exc_info")]
    return [
        *values,
        *(part.value for value in values for part in ast.walk(value) if isinstance(part, ast.FormattedValue)),
    ]


def logged_secrets(source: str) -> list[int]:
    if not SECRET_WORD.search(source):
        return []
    return [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Call)
        for value in _logged(node)
        if (name := getattr(value, "attr", getattr(value, "id", ""))) != name.upper() and SECRET.search(name)
    ]


def dynamic_imports(source: str) -> list[int]:
    if "import_module" not in source:
        return []
    return [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Call)
        and getattr(node.func, "attr", getattr(node.func, "id", "")) == "import_module"
        and not (node.args and isinstance(node.args[0], ast.Constant))
    ]


def test_no_log_call_is_handed_a_secret():
    found = [
        f"{path.relative_to(ROOT)}:{line}" for path in _files() for line in logged_secrets(path.read_text("utf-8"))
    ]
    assert found == [], "log the secret's name or its presence, never the value"


def test_a_module_is_imported_by_a_computed_name_only_from_a_table_in_the_code():
    found = {
        path.relative_to(ROOT).as_posix(): lines
        for path in _files()
        if (lines := dynamic_imports(path.read_text("utf-8")))
    }
    assert set(found) <= DYNAMIC_IMPORTS, "look the name up in a table written in the code (agent.lazy_exports)"


def test_both_semgrep_runs_leave_out_the_same_rules():
    def excluded(workflow: str) -> set[str]:
        jobs = yaml.safe_load((ROOT / ".github/workflows" / workflow).read_text("utf-8"))["jobs"]
        return set(
            re.findall(r"--exclude-rule (\S+)", " ".join(step.get("run", "") for step in jobs["semgrep"]["steps"]))
        )

    assert excluded("ci.yml") == excluded("security.yml") != set()


@pytest.mark.parametrize(
    "call",
    [
        'logger.info("sent %s", api_key)',
        'logger.warning("x", settings.password)',
        'log.error(f"bad {access_token}")',
    ],
)
def test_a_logged_secret_is_found(call):
    assert logged_secrets(call) == [1]


@pytest.mark.parametrize(
    "call",
    ['logger.warning("over its %d-token budget", limit)', 'logger.info("no API key (%s)", _KEY_ENV)', "parse(api_key)"],
)
def test_a_line_that_only_names_one_is_not(call):
    assert logged_secrets(call) == []


def test_a_computed_import_is_found():
    assert dynamic_imports("importlib.import_module(name)\nimportlib.import_module('ddtrace')") == [1]
