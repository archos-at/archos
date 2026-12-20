from __future__ import annotations

import importlib.metadata
from pathlib import Path

import pytest

from agent.common.tool_declaration import declared_tools
from nat.cli.type_registry import GlobalTypeRegistry

_ROOT = Path(__file__).resolve().parents[4]

UNDECLARED: dict[str, tuple[str, str]] = {
    "emit_card": ("no_collection_content", "pushes a card the model composed from what it already read"),
    "describe_card": ("no_collection_content", "returns a card type's schema"),
    "data_source_registry": ("no_collection_content", "configuration only"),
    "ris_search": ("external", "the Austrian legal information system"),
    "ris_catalog_lookup": ("external", "the RIS catalog"),
    "ris_fetch_document": ("external", "the Austrian legal information system"),
    "ris_lookup": ("external", "the Austrian legal information system"),
    "law_lookup": (
        "external",
        "a public law source, read through its source record; the chat reads it through law-lookup",
    ),
    "drawing_measure": (
        "reports",
        "packages/agent/tests/tools/drawings/test_drawing_measure.py::test_a_read_reports_its_collection_so_a_restricted_folder_is_admitted",
    ),
    "dxf_measure": (
        "reports",
        "packages/agent/tests/tools/drawings/test_dxf_measure.py::test_a_read_reports_its_collection_so_a_restricted_folder_is_admitted",
    ),
    "ifc_measure": (
        "no_collection_content",
        "same model data as bim_model_query; the chat measures through ifc-measure",
    ),
    "knowledge_retrieval": (
        "reports",
        "tests/knowledge_layer_tests/test_restricted_reads.py::test_exact_search_reports_every_collection_its_match_table_names",
    ),
    "look": (
        "reports",
        "packages/agent/tests/tools/look/test_register.py::test_a_look_reports_the_collection_it_read",
    ),
    "research_agent": ("agent", "the agent; admits every tool round in its tools node"),
    "chat_deepresearcher_agent": ("agent", "the chat workflow around the agent"),
    "project_intake_agent": (
        "agent",
        "packages/agent/tests/agents/intake/test_reading.py::test_a_restricted_folders_collection_is_never_read",
    ),
}

_KINDS = {"reports", "lists_nothing_restricted", "no_collection_content", "external", "agent"}


def _registered_tool_types() -> set[str]:
    for entry_point in importlib.metadata.entry_points(group="nat.plugins"):
        entry_point.load()
    registry = GlobalTypeRegistry.get()
    infos = [*registry.get_registered_functions(), *registry.get_registered_function_groups()]
    return {
        info.config_type.static_type()
        for info in infos
        if not info.config_type.static_type().startswith("test_fixture_")
    }


def _declared() -> dict[str, tuple[str, str]]:
    return {
        declaration.nat_type or declaration.name: (str(declaration.restricted.kind), declaration.restricted.proof)
        for declaration in declared_tools()
    }


def _classified() -> dict[str, tuple[str, str]]:
    return {**UNDECLARED, **_declared()}


def test_every_registered_tool_is_classified():
    registered = _registered_tool_types()
    declared_types = {declaration.nat_type for declaration in declared_tools() if declaration.nat_type}

    unclassified = sorted(registered - _classified().keys())
    assert not unclassified, (
        f"{unclassified}: say how each keeps a restricted folder's content from the model unadmitted "
        "(see this module's docstring), and name the test that pins it: `restricted=` on its ToolDeclaration"
    )
    assert not sorted(UNDECLARED.keys() - registered), "a classified tool is no longer registered: drop its row"
    assert not sorted(UNDECLARED.keys() & declared_types), "a declared tool says this on its declaration: drop its row"


@pytest.mark.parametrize("tool", sorted(_classified()))
def test_every_classification_names_a_kind_and_its_proof(tool):
    kind, proof = _classified()[tool]
    assert kind in _KINDS
    if kind not in ("reports", "lists_nothing_restricted") or "::" not in proof:
        assert proof.strip(), "say why nothing needs to be pinned"
        return
    path, test_name = proof.split("::")
    source = (_ROOT / path).read_text(encoding="utf-8")
    assert f"def {test_name}(" in source, f"{proof} does not exist"


def test_a_tool_that_reports_is_pinned_by_a_test_not_by_a_sentence():
    for tool, (kind, proof) in _classified().items():
        if kind == "reports":
            assert "::" in proof, f"{tool} reports what it read: name the test that proves it"
