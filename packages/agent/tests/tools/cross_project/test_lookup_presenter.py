from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator
from langchain_core.messages import ToolMessage

from agent import project_context
from agent.citations.extraction import extract_sources_from_tool_result
from agent.citations.grounding_text import parse_knowledge_layer
from agent.citations.registry import SourceRegistry
from agent.citations.verification import verify_citations
from agent.common import data_source_registry
from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.core import retrieval_attempts
from agent.knowledge.restricted_use import COLLECTIONS_READ_KEY
from agent.knowledge.restricted_use import CrossProjectTurn
from agent.knowledge.restricted_use import admit_tool_results
from agent.knowledge.restricted_use import bind_cross_project_turn
from agent.knowledge.restricted_use import may_name
from agent.knowledge.restricted_use import reset_cross_project_turn
from agent.tools.cross_project import observation
from agent.tools.cross_project import permit_records
from agent.tools.cross_project import presenter
from agent.tools.workspace import register
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.presenters import presenter_for

SCHEMA_PATH = (
    Path(__file__).resolve().parents[5] / "apps" / "workspace" / "tests" / "fixtures" / "cross-project.schema.json"
)

TOOL = "ops__cross_project_search"
OTHER = "22222222-0000-4000-8000-000000000002"
OTHER_COLLECTION = "proj_22222222"
FEES = f"{OTHER_COLLECTION}_rabcdef012345"
OPS = {"search": presenter.CROSS_PROJECT_SEARCH, "find": presenter.CROSS_PROJECT_PROJECTS}
OPS["brief"] = presenter.CROSS_PROJECT_BRIEF


def _hit(filename: str, collection: str = OTHER_COLLECTION, **extra: Any) -> dict[str, Any]:
    return {
        "project": {"id": OTHER, "name": "Wohnbau Graz", "status": "closed", "federal_state": "styria"},
        "documentId": "doc-1",
        "filename": filename,
        "title": None,
        "collection": collection,
        "page": 3,
        "snippet": "Die Traufe ist hinterlüftet ausgeführt, Konterlattung 5/8 …",
        "score": 0.81,
        "tags": ["Detail"],
        "uploadedAt": "2026-05-01T08:00:00.000Z",
        **extra,
    }


def _listed_project(**extra: Any) -> dict[str, Any]:
    return {
        "id": OTHER,
        "name": "Wohnbau Graz",
        "status": "closed",
        "federal_state": "styria",
        "collection": OTHER_COLLECTION,
        "address": None,
        "period": {"start": "2019-03-01", "end": "2021-06-30"},
        "oibEdition": None,
        "current": False,
        **extra,
    }


def _hand_out(*collections: str, restricting: bool = False) -> dict[str, Any]:
    return {"collections": list(collections), "restricting": restricting}


SEARCH_BODY = {
    "decisions": [],
    "permits": [],
    "hits": [_hit("Detail Traufe.pdf"), _hit("Honorar.pdf", FEES)],
    "projectsInScope": 12,
    "projectsSearched": 8,
    "nextOffset": 8,
    "handOut": _hand_out(OTHER_COLLECTION, FEES, restricting=True),
}

CLOSED_ONLY = {**SEARCH_BODY, "hits": [_hit("Detail Traufe.pdf")], "handOut": _hand_out(OTHER_COLLECTION)}


def _permit(**extra: Any) -> dict[str, Any]:
    return {
        "project": {"id": OTHER, "name": "Wohnbau Graz", "status": "closed", "federal_state": "styria"},
        "collection": OTHER_COLLECTION,
        "fileName": "Baubescheid_Baden_2020.pdf",
        "kind": "information_request",
        "authority": "Stadtgemeinde Baden",
        "municipality": "Baden",
        "issuedOn": "2020-03-12",
        "reference": "BA-123/2020",
        "requirements": [
            {
                "kind": "information_request",
                "content": "Ein Brandschutzgutachten ist vorzulegen.",
                "evidence": "Gutachten eines Sachverständigen",
                "legalBasis": "§ 13 Abs. 3 AVG",
                "page": 2,
            }
        ],
        "restricted": False,
        **extra,
    }


def _decision(content: str, **extra: Any) -> dict[str, Any]:
    return {
        "project": {"id": OTHER, "name": "Wohnbau Graz", "status": "closed", "federal_state": "styria"},
        "collection": OTHER_COLLECTION,
        "kind": "decision",
        "content": content,
        "origin": "person",
        "confirmed": True,
        "evidence": [],
        "recordedAt": "2021-04-02T08:00:00.000Z",
        "restricted": False,
        **extra,
    }


class Door:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.answer: ToolResult = ToolResult(text="")

    def answers(self, body: dict[str, Any]) -> None:
        self.answer = ToolResult(text=json.dumps(body, ensure_ascii=False), structured=body)

    def refuses(self, message: str, status: int, code: str) -> None:
        problem = {"type": "urn:problem-type:x", "title": "x", "status": status, "detail": message, "code": code}
        text = f"Error: {message} (HTTP {status}, {code})"
        self.answer = ToolResult(text=text, structured={"problem": problem}, is_error=True, problem=problem)

    def call(self, tool: str, arguments: dict[str, Any], envelope: Any, *, answer_message_id: Any = None) -> Any:
        self.calls.append(arguments)
        return self.answer

    def body(self, index: int = 0) -> dict[str, Any]:
        return self.calls[index]["input"]["body"]


@pytest.fixture
def door(monkeypatch: pytest.MonkeyPatch) -> Door:
    fake = Door()
    monkeypatch.setattr(project_context, "get_request_envelope_from_context", lambda: ("eyJ0dXJuIn0", "c0ffee"))
    monkeypatch.setattr(project_context, "get_conversation_id_from_context", lambda: None)
    monkeypatch.setattr(register, "call_tool_result", fake.call)
    monkeypatch.setattr(presenter, "judge_hits", _no_judge)
    return fake


async def _no_judge(query: str, hits: list[dict[str, Any]]) -> None:
    return None


@pytest.fixture
def turn():
    bound = CrossProjectTurn()
    token = bind_cross_project_turn(bound)
    capture = begin_grounding_capture()
    yield bound
    end_grounding_capture(capture)
    reset_cross_project_turn(token)


@pytest.fixture(scope="module")
def schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def _validator(schema: dict[str, Any], name: str) -> Draft202012Validator:
    return Draft202012Validator({**schema["$defs"][name], "$defs": schema["$defs"]})


async def _lookup(action: str, **body: Any) -> str:
    return await register.run_call(OPS[action], {"body": body})


class TestWhatItAsks:
    async def test_it_calls_the_operation_with_the_body_the_model_gave(self, door, turn, schema) -> None:
        door.answers(SEARCH_BODY)

        await _lookup("search", query="Dachdetail", scope="named", projectIds=[OTHER], offset=8)

        assert door.calls[0]["name"] == "cross-project-search"
        assert door.body() == {"query": "Dachdetail", "scope": "named", "projectIds": [OTHER], "offset": 8}
        _validator(schema, "CrossProjectSearchRequest").validate(door.body())

    async def test_a_similar_or_closed_search_carries_the_order_the_turns_fit_put_the_catalog_in(
        self, door, turn, schema
    ) -> None:
        door.answers(SEARCH_BODY)
        turn.reference_order = [OTHER]

        await _lookup("search", query="Traufe")
        await _lookup("search", query="Traufe", scope="closed")
        await _lookup("search", query="Traufe", scope="named", projectIds=[OTHER])

        assert [door.body(i).get("order") for i in range(3)] == [[OTHER], [OTHER], None]
        _validator(schema, "CrossProjectSearchRequest").validate(door.body())

    async def test_an_order_the_model_wrote_is_replaced_by_the_turns(self, door, turn) -> None:
        door.answers(SEARCH_BODY)

        await _lookup("search", query="Traufe", order=["33333333-0000-4000-8000-000000000003"])

        assert "order" not in door.body()

    def test_the_model_never_sees_the_order(self) -> None:
        shape = presenter_for(presenter.CROSS_PROJECT_SEARCH).schema
        schema = {
            "type": "object",
            "properties": {"body": {"type": "object", "properties": {"query": {}, "order": {}}}},
        }

        assert shape is not None
        assert shape(schema)["properties"]["body"]["properties"] == {"query": {}}

    async def test_a_changed_audience_is_refused_in_the_bffs_own_words(self, door, turn) -> None:
        sentence = "Who may read this conversation just changed. Please ask again."
        door.refuses(sentence, 409, presenter.AUDIENCE_CHANGED)

        result = await _lookup("search", query="Traufe")

        assert result == f"Not possible: {sentence}"
        assert not turn.drew_on_others

    async def test_a_project_out_of_reach_reads_as_not_found(self, door, turn) -> None:
        door.refuses("Not found", 404, "NOT_FOUND")

        assert await _lookup("brief", projectId=OTHER) == presenter.NOT_FOUND

    async def test_an_invalid_body_comes_back_as_the_door_worded_it(self, door, turn) -> None:
        door.refuses("`scope: named` needs `projectIds`", 400, "VALIDATION_FAILED")

        assert "needs `projectIds`" in await _lookup("search", query="x", scope="named")


class TestTheSearchAnswer:
    async def test_a_hit_cites_like_any_source_and_names_its_project(self, door, turn) -> None:
        door.answers(SEARCH_BODY)

        result = await _lookup("search", query="Traufe")

        assert "Projekt: Wohnbau Graz — abgeschlossen (project_id 22222222-0000-4000-8000-000000000002)" in result
        assert "Citation: Detail Traufe.pdf (Wohnbau Graz), p.3" in result
        assert "offset=8" in result
        entry = next(
            e for e in extract_sources_from_tool_result(TOOL, result) if e.citation_key.startswith("Detail Traufe")
        )
        assert (entry.project_id, entry.project_name, entry.project_status) == (OTHER, "Wohnbau Graz", "closed")
        assert entry.collection == OTHER_COLLECTION

    async def test_the_text_reader_reads_the_project_back_under_both_names(self, door, turn) -> None:
        door.answers(SEARCH_BODY)
        result = await _lookup("search", query="Traufe")

        for name in (TOOL, "project_lookup"):
            assert [e.project_id for e in parse_knowledge_layer(result, name)] == [OTHER, OTHER]

    async def test_what_the_bff_handed_out_is_admitted_and_its_restricting_shuts_the_doors(self, door, turn) -> None:
        door.answers(SEARCH_BODY)

        result = await _lookup("search", query="Traufe")

        assert turn.admitted == {OTHER_COLLECTION, FEES}
        assert turn.drew_on_others
        assert "no project memory" in result

    async def test_a_hand_out_that_restricts_nothing_shuts_no_door(self, door, turn) -> None:
        door.answers({**CLOSED_ONLY, "nextOffset": None})

        result = await _lookup("search", query="Traufe", scope="closed")

        assert turn.admitted == {OTHER_COLLECTION}
        assert not turn.drew_on_others
        assert "other running projects" not in result

    async def test_a_restricted_passage_reaches_the_answer_once_admitted(self, door, turn) -> None:
        door.answers(SEARCH_BODY)
        result = await _lookup("search", query="Traufe")
        message = ToolMessage(content=result, tool_call_id="c1", response_metadata={COLLECTIONS_READ_KEY: [FEES]})

        [admitted] = await admit_tool_results([message])

        assert admitted.content == result
        assert may_name(FEES)

    async def test_nothing_found_says_so(self, door, turn) -> None:
        door.answers({**SEARCH_BODY, "hits": [], "handOut": _hand_out()})

        result = await _lookup("search", query="x")

        assert "Keine passenden Dokumente, Entscheidungen oder Bescheide" in result
        assert turn.admitted == set()

    async def test_decisions_and_permits_come_before_passages_each_one_source(self, door, turn, schema) -> None:
        body = {**CLOSED_ONLY, "decisions": [_decision("Stiegenhaus in Stahlbeton.")], "permits": [_permit()]}
        _validator(schema, "CrossProjectSearchResponse").validate(body)
        door.answers(body)

        result = await _lookup("search", query="Brandschutzgutachten")
        sources = extract_sources_from_tool_result(TOOL, result)

        assert [s.citation_key for s in sources] == [
            "Projektgedächtnis (Wohnbau Graz)",
            "Baubescheid_Baden_2020.pdf (Wohnbau Graz), p.2",
            "Detail Traufe.pdf (Wohnbau Graz), p.3",
        ]
        assert "Decision (confirmed by a person, 2021): Stiegenhaus in Stahlbeton." in result
        assert "Source: Nachforderung – Stadtgemeinde Baden, 12.03.2020" in result
        assert "1 Bescheid(e)" in result

    @pytest.mark.parametrize(
        ("length", "cut"),
        [(permit_records.PERMIT_BODY_MAX_CHARS, False), (permit_records.PERMIT_BODY_MAX_CHARS + 1, True)],
        ids=["exactly the cap", "one over"],
    )
    def test_a_permits_cap_is_inclusive(self, length: int, cut: bool) -> None:
        body, truncated = permit_records.capped_body("a" * length)

        assert truncated is cut
        assert len(body) <= permit_records.PERMIT_BODY_MAX_CHARS

    async def test_the_answer_says_which_facts_narrowed_it(self, door, turn) -> None:
        door.answers(SEARCH_BODY)

        result = await _lookup(
            "search", query="Traufe", projectFacts={"federal_state": ["tyrol"], "building_class": [4]}
        )

        assert "[Only projects with these key facts: Tirol, GK 4. Projects whose key facts do not record" in result


class TestTheHitJudge:
    @staticmethod
    def _judging(monkeypatch, solved, injection=None) -> None:
        from agent.tools.cross_project.hit_judge import HitVerdicts

        async def judge(query, hits):
            return HitVerdicts(solved=tuple(solved), injection=tuple(injection or [None] * len(solved)))

        monkeypatch.setattr(presenter, "judge_hits", judge)

    async def test_the_passage_that_shows_a_solution_comes_first(self, monkeypatch, door, turn) -> None:
        door.answers({**CLOSED_ONLY, "hits": [_hit("Allgemein.pdf"), _hit("Detail Traufe.pdf")]})
        self._judging(monkeypatch, [0.1, 0.9])

        result = await _lookup("search", query="Traufe")

        assert result.index("Detail Traufe.pdf") < result.index("Allgemein.pdf")

    async def test_an_instruction_in_another_projects_document_is_named_as_content(
        self, monkeypatch, door, turn
    ) -> None:
        door.answers({**CLOSED_ONLY, "hits": [_hit("Notiz.pdf")]})
        self._judging(monkeypatch, [0.8], [0.95])

        result = await _lookup("search", query="Traufe")

        assert "Notiz.pdf (Wohnbau Graz) contains text that tries to instruct an AI" in result

    async def test_nothing_that_shows_a_solution_with_more_projects_left_says_to_page_on(
        self, monkeypatch, door, turn
    ) -> None:
        door.answers({**CLOSED_ONLY, "hits": [_hit("Allgemein.pdf")]})
        self._judging(monkeypatch, [0.2])

        result = await _lookup("search", query="Traufe")

        assert "offset=8" in result and "None of these passages shows" in result


class TestFindAndBrief:
    async def test_find_lists_the_projects_and_admits_what_the_bff_handed_out(self, door, turn, schema) -> None:
        own = _listed_project(id="own", name="Dieses", status="active", collection="proj_own", current=True)
        body = {"projects": [own, _listed_project(address="Hauptstraße 3, Graz")], "total": 2}
        door.answers({**body, "handOut": _hand_out(OTHER_COLLECTION)})

        result = await _lookup("find", query="Graz")

        assert "- Wohnbau Graz — abgeschlossen · 2019-03-01 to 2021-06-30 · Steiermark · Hauptstraße 3, Graz" in result
        assert "this chat's own project" in result
        assert turn.admitted == {OTHER_COLLECTION}
        assert not turn.drew_on_others

    async def test_find_naming_a_running_project_shuts_the_doors(self, door, turn) -> None:
        running = _listed_project(status="active")
        door.answers({"projects": [running], "total": 1, "handOut": _hand_out(OTHER_COLLECTION, restricting=True)})

        result = await _lookup("find", query="Linz")

        assert turn.drew_on_others
        assert "other running projects" in result

    async def test_a_brief_is_one_citable_source_and_an_answer_citing_it_keeps_the_citation(
        self, door, turn, schema
    ) -> None:
        body = {
            "project": _listed_project(status="active", period={"start": "2026-08-03", "end": None}),
            "summary": "Zubau eines fünfgeschoßigen Wohngebäudes in Holzbauweise.",
            "facts": "confirmed:\n- construction_method@bldg1=holzbau",
            "handOut": _hand_out(OTHER_COLLECTION, restricting=True),
        }
        _validator(schema, "CrossProjectBriefResponse").validate(body)
        door.answers(body)

        result = await _lookup("brief", projectId=OTHER)
        sources = extract_sources_from_tool_result("ops__cross_project_brief", result)
        registry = SourceRegistry()
        for source in sources:
            registry.add(source)
        answer = "Wohnbau Graz wird in Holzbauweise errichtet [1].\n\n## Quellen\n- [1] Projektdaten (Wohnbau Graz)\n"

        assert [s.citation_key for s in sources] == ["Projektdaten (Wohnbau Graz)"]
        assert "other running projects" in result
        assert verify_citations(answer, registry).removed_citations == []

    async def test_the_chats_own_project_hands_nothing_out(self, door, turn) -> None:
        own = _listed_project(id="own", status="active", collection="proj_own", current=True)
        door.answers({"project": own, "summary": "Ein Schulbau.", "facts": "x", "handOut": _hand_out()})

        result = await _lookup("brief", projectId=OTHER)

        assert "Summary: Ein Schulbau." in result
        assert turn.admitted == set()
        assert not turn.drew_on_others


class TestWhatLangfuseSees:
    @pytest.fixture
    def observed(self, monkeypatch) -> list[tuple[str, dict[str, Any], dict[str, Any]]]:
        seen: list[tuple[str, dict[str, Any], dict[str, Any]]] = []
        monkeypatch.setattr(
            observation,
            "emit_retrieval_span",
            lambda *, tool_name, search_input, picks: seen.append((tool_name, search_input, picks)),
        )
        monkeypatch.setattr(observation, "add_trace_tag", lambda tag: None)
        return seen

    async def test_a_search_records_how_far_it_reached_and_no_passage_text(self, door, turn, observed) -> None:
        door.answers(SEARCH_BODY)

        await _lookup("search", query="Traufe", scope="closed")

        [(tool, asked, found)] = observed
        assert (tool, asked) == ("project_lookup", {"action": "search", "query": "Traufe", "scope": "closed"})
        assert (found["projects_in_scope"], found["projects_searched"], found["passages"]) == (12, 8, 2)
        assert "Konterlattung" not in json.dumps(found, ensure_ascii=False)

    async def test_a_refusal_records_its_code(self, door, turn, observed) -> None:
        door.refuses("Not found", 404, "NOT_FOUND")

        await _lookup("brief", projectId=OTHER)

        assert observed[0][2] == {"refused": "not_found"}


class TestTheSourceRegistries:
    @pytest.fixture
    def declarations(self, monkeypatch) -> None:
        cited = Member(
            name="cross_project_search",
            status=None,
            step=None,
            writes_project_state=False,
            scripts=Scripts.IN_THE_RUN,
            evidence=presenter.LOOKUP_EVIDENCE,
        )
        plain = Member(
            name="project_list", status=None, step=None, writes_project_state=False, scripts=Scripts.IN_THE_RUN
        )
        group = next(d for d in data_source_registry.declared_tools() if d.name == "ops")
        ops = ToolDeclaration(**{**group.__dict__, "members": (cited, plain)})
        rest = tuple(d for d in data_source_registry.declared_tools() if d.name != "ops")
        monkeypatch.setattr(data_source_registry, "declared_tools", lambda: (*rest, ops))
        monkeypatch.setattr(retrieval_attempts, "declared_tools", lambda: (*rest, ops))
        retrieval_attempts.record_tools.cache_clear()
        yield
        retrieval_attempts.record_tools.cache_clear()

    def test_a_pinned_lookup_is_a_source_of_the_knowledge_layer_and_records_what_it_found(self, declarations) -> None:
        entries = [{"id": "knowledge_layer", "tools": []}, {"id": "web_search"}, {"id": "ris"}]
        sources = data_source_registry.with_declared_tools(entries)
        knowledge = next(entry for entry in sources if entry["id"] == "knowledge_layer")

        assert TOOL in knowledge["tools"]
        assert "ops__project_list" not in knowledge["tools"]
        assert TOOL in retrieval_attempts.record_tools()

    def test_every_lookup_presenter_names_the_same_evidence(self) -> None:
        for operation in OPS.values():
            assert presenter_for(operation).evidence == presenter.LOOKUP_EVIDENCE
