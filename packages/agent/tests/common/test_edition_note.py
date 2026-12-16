from __future__ import annotations

import pytest

from agent.common.knowledge_context import NOT_NAMED_AT_SITE
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import UseRoute
from agent.common.knowledge_context import edition_note
from agent.common.knowledge_context import set_turn_knowledge_context

OLD, NEW = "edition:code-4-2019", "edition:code-4-2023"


@pytest.fixture(autouse=True)
def _unbound():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def _site(*uses: EditionUse, gate: str = "core") -> None:
    set_turn_knowledge_context(KnowledgeContext(gate=gate, retrieval_countries=frozenset({"XA"}), uses=uses))


def _binding(**overrides) -> EditionUse:
    fields = {
        "work_id": "work:code-4",
        "edition_id": NEW,
        "role": "binding",
        "via": "relation",
        "edition_label": "Edition May 2023",
        "corpus_files": ("code-4-2023.pdf",),
        "route": UseRoute(work_id="work:technical-ordinance", designation="TO"),
        "role_since": "2024-01-01",
    }
    return EditionUse(**{**fields, **overrides})


def test_the_binding_edition_says_so_and_through_which_act():
    _site(_binding())

    assert edition_note(NEW, "code-4-2023.pdf", base=True) == (
        "Edition May 2023: binding at this project's site through TO since 2024-01-01"
    )


def test_another_edition_of_the_same_guideline_is_flagged():
    _site(_binding())

    assert edition_note(OLD, "code-4-2019.pdf", base=True) == NOT_NAMED_AT_SITE


def test_a_base_file_without_an_edition_id_is_matched_by_its_corpus_file():
    _site(_binding())

    assert edition_note(None, "code-4-2023.pdf", base=True).startswith("Edition May 2023: binding")
    assert edition_note(None, "code-4-2023.pdf", base=False) is None


def test_no_site_law_means_no_statement():
    assert edition_note(NEW, "code-4-2023.pdf", base=True) is None
    _site(_binding(), gate="site_unknown")
    assert edition_note(NEW, "code-4-2023.pdf", base=True) is None


def test_an_open_coverage_names_the_binding_edition_but_flags_no_other():
    _site(_binding(qualifier="uncurated"), gate="open")

    assert edition_note(NEW, None, base=True).endswith(", from a source not yet reviewed")
    assert edition_note(OLD, None, base=True) is None
