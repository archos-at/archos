import ast
from pathlib import Path

import pytest
import yaml

from agent.common.data_source_registry import get_all_sources
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.data_source_registry import with_declared_tools
from agent.common.data_sources import disabled_source_notice
from agent.common.data_sources import filter_tools_by_sources
from agent.common.data_sources import unavailable_source_ids

ROOT = Path(__file__).resolve().parents[4]
CONFIG = ROOT / "configs" / "config_oib_openrouter.yml"
PROJECT_KNOWLEDGE = "knowledge_layer"

COMPOSER_SELECTIONS = [
    None,
    [],
    ["web_search"],
    ["ris"],
    ["web_search", "ris"],
    ["web_search", "ris", PROJECT_KNOWLEDGE],
]

PROJECT_READS = [
    ("knowledge_search", {"query": "Brandabschnitt"}),
    ("read_passage", {"file_name": "B2320_2017_08_01_de.pdf"}),
    ("list_files", {}),
    ("read_file", {"file_path": "/project/Normen/B2320_2017_08_01_de.pdf"}),
    ("grep", {"pattern": "Fluchtweg", "path": "/project/"}),
]


@pytest.fixture(autouse=True)
def shipped_registry():
    reset_registry()
    sources = yaml.safe_load(CONFIG.read_text(encoding="utf-8"))["functions"]["data_sources"]["sources"]
    populate_from_config(with_declared_tools(sources))
    yield
    reset_registry()


class _Tool:
    def __init__(self, name: str) -> None:
        self.name = name


def test_the_shipped_config_keeps_project_knowledge_on_in_every_conversation():
    always_on = {source.id for source in get_all_sources() if source.always_on}
    assert PROJECT_KNOWLEDGE in always_on


@pytest.mark.parametrize("selection", COMPOSER_SELECTIONS, ids=repr)
@pytest.mark.parametrize(("tool", "args"), PROJECT_READS, ids=[tool for tool, _ in PROJECT_READS])
def test_a_project_chat_reads_its_documents_whatever_the_composer_selected(selection, tool, args):
    unavailable = unavailable_source_ids(selection, disabled_sources=set())

    assert PROJECT_KNOWLEDGE not in unavailable
    assert disabled_source_notice(tool, unavailable, args) is None


@pytest.mark.parametrize("selection", COMPOSER_SELECTIONS, ids=repr)
def test_a_run_binds_the_project_tools_whatever_its_selection(selection):
    tools = [_Tool("knowledge_search"), _Tool("read_passage"), _Tool("list_files")]

    assert filter_tools_by_sources(tools, selection, disabled_sources=set()) == tools


def test_a_selection_still_switches_an_optional_source_off():
    unavailable = unavailable_source_ids([PROJECT_KNOWLEDGE], disabled_sources=set())

    assert "web_search" in unavailable
    assert disabled_source_notice("advanced_web_search_tool", unavailable) is not None


def _calls_of(name: str, path: Path) -> bool:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    return any(
        isinstance(node, ast.Call)
        and (getattr(node.func, "id", None) == name or getattr(node.func, "attr", None) == name)
        for node in ast.walk(tree)
    )


READS_THE_SOURCE_LIST = {
    "packages/agent/src/agent/common/data_sources.py": "the one place that decides what a conversation has",
    "apps/agent-host/src/agent_host/routes/job_handlers.py": "lists the sources for GET /v1/data_sources",
    "apps/agent-host/src/agent_host/routes/jobs.py": "warns at boot when no source is registered",
    "apps/agent-host/src/agent_host/routes/job_data_sources.py": "validates the ids a run names",
    "apps/agent-host/src/agent_host/routes/skills.py": "validates the ids a skill run names",
    "apps/agent-host/src/agent_host/jobs/submit.py": "states every source before the organization's switch-offs",
}


def test_only_data_sources_decides_which_sources_a_conversation_has():
    readers = {
        str(path.relative_to(ROOT))
        for tree in (*ROOT.glob("packages/*/src"), ROOT / "apps" / "agent-host" / "src")
        for path in tree.rglob("*.py")
        if path.name != "data_source_registry.py" and _calls_of("get_all_sources", path)
    }

    assert readers == set(READS_THE_SOURCE_LIST), (
        "A new reader of the source registry: decide what a conversation has through "
        "agent.common.data_sources.unavailable_source_ids, never from the registry beside it"
    )
