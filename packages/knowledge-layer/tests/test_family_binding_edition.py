from __future__ import annotations

import pytest
from knowledge_layer.read_passage.family import FamilyMember
from knowledge_layer.read_passage.family import FamilyOverview
from knowledge_layer.read_passage.family import binding_first
from knowledge_layer.search import BINDING_MARK
from knowledge_layer.search import binds_here
from knowledge_layer.search.binding_edition import marked

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context

NEW = "oib-rl-2-2023.pdf"
OLD = "oib-rl-2-2019.pdf"


@pytest.fixture(autouse=True)
def _no_turn():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def _site(binding_file: str, gate: str = "core") -> None:
    use = EditionUse(
        work_id="work:oib-2",
        edition_id="edition:oib-rl-2-x",
        role="binding",
        via="territory",
        corpus_files=(binding_file,),
    )
    set_turn_knowledge_context(KnowledgeContext(gate=gate, uses=(use,)))


def _member(number: str, file_name: str, title: str) -> FamilyMember:
    return FamilyMember(
        number=number,
        title=title,
        chunks=(),
        entries=(),
        binding=binds_here(None, file_name),
    )


def _members() -> tuple[FamilyMember, ...]:
    return (
        _member("2", NEW, "OIB 2 2023"),
        _member("2", OLD, "OIB 2 2019"),
        _member("2.1", "oib-rl-2-1-2023.pdf", "OIB 2.1 2023"),
        _member("2.1", "oib-rl-2-1-2019.pdf", "OIB 2.1 2019"),
    )


def test_without_a_project_the_newest_edition_stays_first():
    ordered = binding_first(_members())

    assert [m.title for m in ordered] == ["OIB 2 2023", "OIB 2 2019", "OIB 2.1 2023", "OIB 2.1 2019"]
    assert "gilt für dieses Projekt" not in FamilyOverview("OIB-Richtlinie 2", ordered, (), "").preamble


def test_the_edition_binding_at_the_site_comes_first_in_its_part():
    _site(OLD)
    members = (
        _member("2", NEW, "OIB 2 2023"),
        _member("2", OLD, "OIB 2 2019"),
        _member("2.1", "oib-rl-2-1-2023.pdf", "OIB 2.1 2023"),
    )

    ordered = binding_first(members)

    assert [m.title for m in ordered] == ["OIB 2 2019", "OIB 2 2023", "OIB 2.1 2023"]
    preamble = FamilyOverview("OIB-Richtlinie 2", ordered, (), "").preamble
    assert f'marked "{BINDING_MARK}": OIB 2 2019.' in preamble


def test_a_hit_of_the_binding_edition_is_marked_and_another_is_not():
    _site(NEW)

    assert marked("Ausgabe Mai 2023", None, NEW) == f"{BINDING_MARK}; Ausgabe Mai 2023"
    assert marked(None, None, NEW) == BINDING_MARK
    assert marked("Ausgabe April 2019", None, OLD) == "Ausgabe April 2019"


def test_a_gate_that_may_not_bind_marks_nothing():
    _site(NEW, gate="site_unknown")

    assert marked("note", None, NEW) == "note"
