from pathlib import Path

import pytest
import yaml

from agent.common.tool_declaration import chat_tool_refs
from agent.common.tool_declaration import declared_tools
from agent.project_context import ORGANIZATION_ID_HEADER
from agent.project_context import PROJECT_ID_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
from agent.project_context import tool_context_requirements
from agent_host.jobs.run_envelope import envelope_headers_for_run
from agent_host.jobs.runner import WORKER_ENVELOPE_HEADERS
from agent_host.jobs.runner import WORKER_IDENTITY_HEADERS

ENVELOPE = (REQUEST_CONTEXT_ENVELOPE_HEADER, REQUEST_CONTEXT_ENVELOPE_SIG_HEADER)

WORKER_SUPPLIED_HEADERS = WORKER_IDENTITY_HEADERS + WORKER_ENVELOPE_HEADERS

CONFIG = Path(__file__).resolve().parents[3] / "configs" / "config_oib_openrouter.yml"


@pytest.fixture(scope="module")
def config() -> dict:
    return yaml.safe_load(CONFIG.read_text(encoding="utf-8"))


def _bound_tool_types(config: dict, agent: str) -> dict[str, str]:
    declared = {**config["functions"], **(config.get("function_groups") or {})}
    bound = config["functions"][agent].get("tools") or chat_tool_refs()
    return {name: declared[name]["_type"] for name in bound if name in declared}


def test_every_declared_chat_tool_is_configured_under_its_name_and_type(config: dict):
    configured = {**config["functions"], **(config.get("function_groups") or {})}
    wrong = {
        declaration.name: (configured.get(declaration.name) or {}).get("_type")
        for declaration in declared_tools()
        if declaration.built_by_nat and (configured.get(declaration.name) or {}).get("_type") != declaration.nat_type
    }
    assert wrong == {}, f"each NAT-built declaration needs `<name>: {{_type: <nat_type>}}` in the config: {wrong}"


@pytest.mark.parametrize("agent", ["shallow_research_agent"])
def test_the_worker_supplies_what_every_bound_tool_needs(config: dict, agent: str):
    missing = {
        name: [header for header in tool_context_requirements().get(kind, ()) if header not in WORKER_SUPPLIED_HEADERS]
        for name, kind in _bound_tool_types(config, agent).items()
    }
    missing = {name: headers for name, headers in missing.items() if headers}
    assert missing == {}, f"{agent} binds tools the job worker cannot serve: {missing}"


def test_the_delegation_tool_declares_its_project_scope_and_its_person():
    assert set(tool_context_requirements()["create_task"]) == {PROJECT_ID_HEADER, *ENVELOPE}


@pytest.mark.parametrize(
    "kind", ["propose_file_change", "file_draft", "create_task", "project_lookup", "document_canvas"]
)
def test_every_tool_that_acts_as_a_person_declares_the_envelope(kind: str):
    assert set(ENVELOPE) <= set(tool_context_requirements()[kind])


def test_the_worker_envelope_headers_are_the_ones_the_context_reads():
    assert set(WORKER_ENVELOPE_HEADERS) == set(ENVELOPE)


async def test_the_worker_supplies_the_envelope_only_from_one_the_run_carries():
    identity = {"organization_id": "org-1", "user_id": "user-1", "project_id": "proj-1"}
    assert await envelope_headers_for_run(None, run_id="run-1", job_id="job-1", identity=identity) == {}


def test_the_memory_tool_declares_its_project_scope():
    assert set(tool_context_requirements()["project_memory_remember"]) == {PROJECT_ID_HEADER, ORGANIZATION_ID_HEADER}


def test_every_declared_requirement_names_a_function_type_the_config_binds(config: dict):
    declared = [*config["functions"].values(), *(config.get("function_groups") or {}).values()]
    bound_types = {entry.get("_type") for entry in declared if isinstance(entry, dict)}
    unknown = [kind for kind in tool_context_requirements() if kind not in bound_types]
    assert unknown == [], unknown
