from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

from scripts.generate import tool_declarations

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ci" / "checks"))
_spec = importlib.util.spec_from_file_location("declaration_inputs", ROOT / "ci" / "checks" / "declaration_inputs.py")
assert _spec and _spec.loader
inputs = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(inputs)

SOURCE = "packages/agent/src/agent"
PLUGIN = f"{SOURCE}/register.py"
TOOL = f"{SOURCE}/tools/draft.py"
TREE = {
    "pyproject.toml": '[tool.pytest.ini_options]\npythonpath = [".", "packages/agent/src"]\n',
    "packages/agent/pyproject.toml": '[project.entry-points."nat.plugins"]\ntools = "agent.register"\n',
    f"{SOURCE}/__init__.py": "",
    f"{SOURCE}/common/__init__.py": "from agent.common.names import DRAFT_TOOL\n",
    f"{SOURCE}/common/tool_declaration.py": "def declare(declaration): ...\nclass ToolDeclaration: ...\n",
    f"{SOURCE}/common/door_operations.py": (
        "from agent.common.keys import KEYS\nDOOR_OPERATIONS = {'look': _member(KEYS['look'])}\nOTHER = 1\n"
    ),
    f"{SOURCE}/common/keys.py": "from agent.common.late import LOOK\nKEYS = {}\nKEYS['look'] = LOOK\n",
    f"{SOURCE}/common/late.py": "LOOK = 'look'\n",
    f"{SOURCE}/common/names.py": "from agent.common.prefix import PREFIX\nDRAFT_TOOL = f'{PREFIX}_draft'\n",
    f"{SOURCE}/common/prefix.py": "PREFIX = 'show'\n",
    f"{SOURCE}/common/steps.py": "STEPS = ('draft', 'view')\n",
    f"{SOURCE}/common/unrelated.py": "TIMEOUT = 3\n",
    PLUGIN: "from agent import loader\nfrom agent.common.unrelated import TIMEOUT\n",
    f"{SOURCE}/loader.py": "from agent.tools import draft\n",
    f"{SOURCE}/tools/__init__.py": "",
    TOOL: (
        "from agent.common import DRAFT_TOOL\nfrom agent.common import steps\n"
        "from agent.common.tool_declaration import ToolDeclaration, declare\n"
        "from agent.common.unrelated import TIMEOUT\n"
        "for _step in steps.STEPS:\n    declare(ToolDeclaration(name=DRAFT_TOOL, step=_step))\n"
        "def show():\n    return TIMEOUT\n"
    ),
    f"{SOURCE}/tools/search.py": (
        "def _declare_for_the_agent():\n"
        "    from agent.common.tool_declaration import ToolDeclaration, declare\n"
        "    from agent.common.corpora import WEB\n"
        "    declare(ToolDeclaration(corpus=WEB))\n"
        "_declare_for_the_agent()\n"
    ),
    f"{SOURCE}/common/corpora.py": "WEB = 'web'\n",
}


def _git(repo: Path, *args: str) -> None:
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=repo, check=True)


@pytest.fixture
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.delenv("GIT_INDEX_FILE", raising=False)
    for path, text in TREE.items():
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(text)
    _git(tmp_path, "init", "-q")
    _git(tmp_path, "add", "-A")
    _git(tmp_path, "commit", "-q", "-m", "x")
    return tmp_path


@pytest.mark.parametrize(
    "path",
    [
        TOOL,
        f"{SOURCE}/tools/search.py",
        f"{SOURCE}/common/__init__.py",
        f"{SOURCE}/common/names.py",
        f"{SOURCE}/common/prefix.py",
        f"{SOURCE}/common/steps.py",
        f"{SOURCE}/common/corpora.py",
        f"{SOURCE}/common/door_operations.py",
        f"{SOURCE}/common/keys.py",
        f"{SOURCE}/common/late.py",
        "packages/agent/pyproject.toml",
    ],
)
def test_a_file_that_declares_a_tool_or_that_a_declaration_is_built_from_feeds_the_index(repo: Path, path: str):
    assert inputs.feeding(repo, [f"{SOURCE}/common/unrelated.py", path]) == [path]


@pytest.mark.parametrize("path", [f"{SOURCE}/common/unrelated.py", PLUGIN, f"{SOURCE}/loader.py", "README.md"])
def test_a_file_no_declaration_is_built_from_feeds_nothing(repo: Path, path: str):
    (repo / path).write_text((repo / path).read_text() + "ADDED = 1\n" if (repo / path).exists() else "x")

    assert inputs.feeding(repo, [path]) == []


@pytest.mark.parametrize(
    ("now", "feeds"),
    [
        ("from agent.common.unrelated import TIMEOUT\n", True),
        (TREE[PLUGIN] + "from agent.tools import search\n", True),
        (TREE[PLUGIN] + "from agent.common.late import LOOK\n", False),
    ],
    ids=["stops loading one", "loads another", "loads an unrelated module"],
)
def test_a_file_that_stops_or_starts_loading_a_declaring_module_feeds_the_index(repo: Path, now: str, feeds: bool):
    (repo / PLUGIN).write_text(now)

    assert inputs.feeding(repo, [PLUGIN]) == ([PLUGIN] if feeds else [])


def test_a_file_that_stops_declaring_feeds_the_index(repo: Path):
    (repo / TOOL).write_text("def show(): ...\n")

    assert inputs.feeding(repo, [TOOL]) == [TOOL]


@pytest.mark.parametrize("deleted", [TOOL, f"{SOURCE}/loader.py"])
def test_a_deleted_module_that_declared_or_loaded_a_declaration_feeds_the_index(repo: Path, deleted: str):
    (repo / deleted).unlink()
    (repo / PLUGIN).write_text("from agent.common.unrelated import TIMEOUT\n")

    assert deleted in inputs.feeding(repo, [PLUGIN])


@pytest.mark.parametrize("shared", [None, *inputs.SHARED])
def test_the_generator_its_output_or_no_name_at_all_writes_the_index_whatever_else_is_named(
    repo: Path, shared: str | None
):
    assert inputs.feeding(repo, [f"{SOURCE}/common/unrelated.py", shared] if shared else []) is None


def test_the_generator_loads_the_plugins_only_when_a_named_file_feeds_the_index(monkeypatch: pytest.MonkeyPatch):
    written = []
    monkeypatch.setattr(tool_declarations, "write", lambda: written.append(True))

    tool_declarations.main([f"{SOURCE}/knowledge/inventory_notes.py"])
    assert written == []

    tool_declarations.main([f"{SOURCE}/core/ask_user.py"])
    tool_declarations.main([])
    assert written == [True, True]


def test_every_tool_the_index_names_is_spelled_in_a_file_its_declaration_is_built_from():
    index = json.loads((ROOT / SOURCE / "common" / "tool_declarations.json").read_text(encoding="utf-8"))
    built_from = inputs.files_built_from(ROOT, inputs.declaring_files(ROOT))
    text = "".join((ROOT / path).read_text(encoding="utf-8") for path in built_from)

    assert [tool["name"] for tool in index if f'"{tool["name"]}"' not in text] == []
