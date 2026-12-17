from __future__ import annotations

from unittest.mock import patch

import pytest

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.citations.session import reset_session_registry
from agent.citations.session import set_session_registry
from agent.citations.verification import verify_citations
from agent.common.door_sources import hits_from_door_sources
from agent.common.tool_facts import collecting_facts
from agent_host.jobs.callbacks import AgentEventCallback
from agent_host.jobs.step_events import ArtifactType

OIB_KEY = "oib-rl_2_ausgabe_mai_2023.pdf, p.12"
REAL_URL = "https://example.com/oib-2-zusammenfassung"

KB_TOOL_OUTPUT = (
    "Found 1 passage in 1 document, best first:\n\n"
    "## OIB-Richtlinie 2\n"
    "Shelf: base\n\n"
    f"### [1] `{OIB_KEY}`\n"
    "<document_content>\n"
    "Brandabschnitte sind auf 1.200 m2 zu begrenzen.\n"
    "</document_content>\n"
)

FINAL_REPORT = (
    "Brandabschnitte sind auf 1.200 m2 zu begrenzen [1]. Ergaenzend ist die "
    "Rauchableitung nachzuweisen [2]. Fluchtwege duerfen 40 m nicht "
    "ueberschreiten [1].\n\n"
    "## Quellen\n"
    f"- [1] [KB] {OIB_KEY}\n"
    f"- [2] [Web] Zusammenfassung: {REAL_URL}\n"
)


@pytest.fixture(autouse=True)
def _unbound_session_registry():
    token = set_session_registry(None)
    yield
    reset_session_registry(token)


def _run_registry() -> SourceRegistry:
    registry = SourceRegistry()
    registry.add(
        SourceEntry(
            citation_key=OIB_KEY,
            title="OIB-Richtlinie 2",
            source_type="knowledge_layer",
            collection="base_corpus",
            tool_name="knowledge_retrieval",
        )
    )
    registry.add(SourceEntry(url=REAL_URL, title="Zusammenfassung", source_type="generic", tool_name="web_search"))
    return registry


def _capture(callback: AgentEventCallback):
    emitted: list[dict] = []
    patcher = patch.object(
        callback,
        "_emit_artifact",
        side_effect=lambda artifact_type, content, **kw: emitted.append(
            {"type": artifact_type, "content": content, **kw}
        ),
    )
    return emitted, patcher


def _cited(emitted: list[dict]) -> list[dict]:
    return [item for item in emitted if item["type"] == ArtifactType.CITATION_USE]


def _cited_keys(emitted: list[dict]) -> list[str]:
    return [item["citation_key"] for item in _cited(emitted) if item.get("citation_key")]


def _cited_urls(emitted: list[dict]) -> list[str]:
    return [item["url"] for item in _cited(emitted) if item.get("url")]


class _StubMessage:
    def __init__(self, content: str) -> None:
        self.content = content
        self.tool_calls: list = []
        self.additional_kwargs: dict = {}
        self.response_metadata: dict = {}


class _StubGeneration:
    def __init__(self, content: str) -> None:
        self.message = _StubMessage(content)


class _StubLLMResult:
    def __init__(self, content: str) -> None:
        self.generations = [[_StubGeneration(content)]]


class TestADocumentCitationIsMarkableInsideAJob:
    def test_a_registry_passed_to_the_constructor_marks_the_document_cited(self):
        callback = AgentEventCallback(source_registry=_run_registry())
        emitted, patcher = _capture(callback)
        with patcher:
            callback.emit_final_report(FINAL_REPORT)

        assert OIB_KEY in _cited_keys(emitted)

    def test_an_accessor_is_re_read_rather_than_pinned_at_wiring_time(self):
        holder: dict[str, SourceRegistry | None] = {"registry": None}
        callback = AgentEventCallback(source_registry=lambda: holder["registry"])
        emitted, patcher = _capture(callback)
        with patcher:
            holder["registry"] = _run_registry()
            callback.emit_final_report(FINAL_REPORT)

        assert OIB_KEY in _cited_keys(emitted)

    def test_a_run_that_binds_the_session_registry_marks_the_document_cited(self):
        callback = AgentEventCallback()
        emitted, patcher = _capture(callback)
        token = set_session_registry(_run_registry())
        try:
            with patcher:
                callback.emit_final_report(FINAL_REPORT)
        finally:
            reset_session_registry(token)

        assert OIB_KEY in _cited_keys(emitted)

    def test_the_runs_own_tool_results_stand_in_when_nothing_is_bound(self):
        callback = AgentEventCallback()
        emitted, patcher = _capture(callback)
        with patcher:
            callback.on_tool_end(KB_TOOL_OUTPUT, name="knowledge_retrieval", run_id="tool-1")
            callback.emit_final_report(FINAL_REPORT)

        assert OIB_KEY in _cited_keys(emitted)

    def test_with_nothing_retrieved_no_document_is_claimed_as_cited(self):
        callback = AgentEventCallback()
        emitted, patcher = _capture(callback)
        with patcher:
            callback.emit_final_report(FINAL_REPORT)

        assert _cited_keys(emitted) == []
        assert [item["type"] for item in emitted if item["type"] == ArtifactType.OUTPUT]

    def test_a_registry_accessor_that_raises_never_costs_the_user_the_report(self):

        def _explode() -> SourceRegistry:
            raise RuntimeError("middleware is gone")

        callback = AgentEventCallback(source_registry=_explode)
        emitted, patcher = _capture(callback)
        with patcher:
            callback.on_tool_end(KB_TOOL_OUTPUT, name="knowledge_retrieval", run_id="tool-1")
            callback.emit_final_report(FINAL_REPORT)

        assert OIB_KEY in _cited_keys(emitted)


class TestCitedIsClaimedOnlyForTheVerifiedReport:
    def test_raw_streaming_output_claims_nothing_as_cited(self):
        callback = AgentEventCallback(source_registry=_run_registry())
        emitted, patcher = _capture(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(FINAL_REPORT + "x" * 200), run_id="llm-1")

        assert _cited(emitted) == []
        assert any(item["type"] == ArtifactType.OUTPUT for item in emitted)

    def test_a_document_verification_stripped_is_absent_from_the_final_cited_set(self):
        never_retrieved = "oib-rl_3_ausgabe_mai_2023.pdf, p.4"
        registry = _run_registry()
        draft = (
            "Brandabschnitte sind auf 1.200 m2 zu begrenzen [1]. Fluchtwege duerfen "
            "40 m nicht ueberschreiten [2]. Die Rauchableitung ist nachzuweisen [1].\n\n"
            "## Quellen\n"
            f"- [1] [Web] Zusammenfassung: {REAL_URL}\n"
            f"- [2] {never_retrieved} - https://oib.example.org/rl3-nie-abgerufen\n"
        )
        verification = verify_citations(draft, registry)
        assert verification.removed_citations, "fixture no longer exercises a stripped citation"
        assert never_retrieved not in verification.verified_report

        callback = AgentEventCallback(source_registry=registry)
        emitted, patcher = _capture(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(draft + "x" * 200), run_id="llm-1")
            callback.emit_final_report(verification.verified_report)

        assert _cited_keys(emitted) == []
        assert _cited_urls(emitted) == [REAL_URL]

    def test_a_url_verification_stripped_is_absent_from_the_final_cited_set(self):
        registry = _run_registry()
        stray = "https://example.com/nur-im-snippet"
        draft = (
            "Brandabschnitte sind auf 1.200 m2 zu begrenzen [1]. Ein weiterer "
            "Hinweis findet sich dort [2]. Die Rauchableitung ist nachzuweisen [1].\n\n"
            "## Quellen\n"
            f"- [1] [Web] Zusammenfassung: {REAL_URL}\n"
            f"- [2] [Web] Hinweis: {stray}\n"
        )
        verification = verify_citations(draft, registry)
        assert any(c["reason"] == "url_not_in_registry" for c in verification.removed_citations)

        callback = AgentEventCallback()
        callback._discovered_urls.update({REAL_URL, stray})
        emitted, patcher = _capture(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(draft + "x" * 200), run_id="llm-1")
            callback.emit_final_report(verification.verified_report)

        assert stray not in _cited_urls(emitted)
        assert _cited_urls(emitted) == [REAL_URL]

    def test_a_source_only_an_intermediate_agent_cited_is_never_announced(self):
        registry = _run_registry()
        notes = (
            "Recherchenotizen: Beide Fundstellen sind einschlaegig [1][2]. Die "
            "Begrenzung der Brandabschnitte ist in beiden Quellen belegt und "
            "wird hier zusammengefasst.\n\n"
            "## Quellen\n"
            f"- [1] [Web] Zusammenfassung: {REAL_URL}\n"
            f"- [2] [KB] {OIB_KEY}\n"
        )
        writers_report = (
            "Brandabschnitte sind auf 1.200 m2 zu begrenzen [1].\n\n"
            "## Quellen\n"
            f"- [1] [Web] Zusammenfassung: {REAL_URL}\n"
        )

        callback = AgentEventCallback(source_registry=registry)
        emitted, patcher = _capture(callback)
        with patcher:
            callback.on_llm_end(_StubLLMResult(notes), run_id="llm-researcher")
            callback.emit_final_report(writers_report)

        assert _cited_keys(emitted) == []
        assert _cited_urls(emitted) == [REAL_URL]

    def test_the_runners_second_emit_adds_no_duplicate_citation(self):
        callback = AgentEventCallback(source_registry=_run_registry())
        emitted, patcher = _capture(callback)
        with patcher:
            callback.emit_final_report(FINAL_REPORT)
            callback.emit_final_report(FINAL_REPORT, cards=[{"type": "legal_basis"}])

        assert len(_cited(emitted)) == 2  # one document, one URL, each announced once

    def test_a_citation_failure_never_costs_the_user_the_report(self):
        callback = AgentEventCallback(source_registry=_run_registry())
        emitted, patcher = _capture(callback)
        with patcher, patch.object(callback, "_emit_cited_sources", side_effect=RuntimeError("boom")):
            callback.emit_final_report(FINAL_REPORT)

        assert [item["type"] for item in emitted] == [ArtifactType.OUTPUT]


class TestAnExcludedDocumentIsNeverAnnounced:
    def test_the_runs_exclusion_drops_the_source_before_it_is_emitted(self):
        callback = AgentEventCallback()
        callback.set_source_exclusion(lambda entry: (entry.citation_key or "").startswith("alt.pdf"))
        emitted, patcher = _capture(callback)
        output = (
            "## alt.pdf\n"
            "\n"
            "### [1] `alt.pdf, p.5`\n"
            "<document_content>\n"
            "Text.\n"
            "</document_content>\n"
            "\n"
            "## neu.pdf\n"
            "\n"
            "### [2] `neu.pdf, p.2`\n"
            "<document_content>\n"
            "Text.\n"
            "</document_content>\n"
            "\n"
        )
        with patcher:
            callback._emit_structured_citation_sources("knowledge_search", output, agent_id=None, workflow=None)

        keys = [item.get("citation_key") for item in emitted if item["type"] == ArtifactType.CITATION_SOURCE]
        assert keys == ["neu.pdf, p.2"]

    def test_a_door_answer_names_its_sources_by_record_and_never_by_its_text(self):
        hits = hits_from_door_sources({"sources": [{"citation": "EG.pdf, p.1", "fileName": "EG.pdf", "page": 1}]})
        callback = AgentEventCallback()
        emitted, patcher = _capture(callback)
        with patcher, collecting_facts() as facts:
            facts.from_door = True
            facts.hits.extend(hits)
            callback._emit_structured_citation_sources("web_search", f"x {REAL_URL}", agent_id=None, workflow=None)

        (source,) = [item for item in emitted if item["type"] == ArtifactType.CITATION_SOURCE]
        assert source["citation_key"] == "EG.pdf, p.1"
