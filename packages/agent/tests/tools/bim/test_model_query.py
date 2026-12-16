from __future__ import annotations

from typing import Any

import pytest

from agent.tools.bim import model_query
from agent.tools.bim.failures import NO_PROJECT_TEXT
from agent.tools.bim.failures import QUERY_UNAVAILABLE_TEXT
from agent.tools.workspace import presenters
from agent.tools.workspace import register as workspace
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.client import WorkspaceError
from agent.tools.workspace.presenters import PresenterRefusal

PROJECT = "11111111-1111-4111-8111-111111111111"
HAUS_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
HAUS_A_OLD = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
HAUS_B = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
CASTLE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"


def header(model_id: str, filename: str, *, shelf: str = "project", status: str = "ready") -> dict[str, Any]:
    return {
        "id": model_id,
        "filename": filename,
        "status": status,
        "shelf": shelf,
        "projectId": PROJECT if shelf == "project" else None,
        "elementCount": 120,
        "summary": {"totals": {"elements": 120, "storeys": 3}},
    }


def query_arguments(body: dict[str, Any], model: str | None = None) -> dict[str, Any]:
    call_input: dict[str, Any] = {"body": body}
    if model is not None:
        call_input["params"] = {"modelId": model}
    return {"name": "bim-model-query", "input": call_input}


class Listing(list):
    def __init__(self, *models: dict[str, Any]) -> None:
        super().__init__(models)
        self.asked: list[tuple[str, dict[str, Any]]] = []


@pytest.fixture
def listing(monkeypatch: pytest.MonkeyPatch) -> Listing:
    models = Listing(header(HAUS_A, "Haus-A.ifc"))

    async def read(name: str, call_input: dict[str, Any]) -> ToolResult:
        models.asked.append((name, call_input))
        return ToolResult(text="", structured={"models": models})

    monkeypatch.setattr(workspace, "read_operation_result", read)
    monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)
    return models


async def prepared(arguments: dict[str, Any]) -> dict[str, Any]:
    return (await model_query.prepare(arguments))["input"]


async def refused(arguments: dict[str, Any]) -> str:
    with pytest.raises(PresenterRefusal) as caught:
        await model_query.prepare(arguments)
    return caught.value.message


class TestWhichModelIsQueried:
    async def test_the_projects_one_own_model_is_used_when_none_is_named(self, listing) -> None:
        call_input = await prepared(query_arguments({"op": "overview"}))

        assert call_input["params"] == {"modelId": HAUS_A}
        assert listing.asked == [("bim-model-get", {"view": "list", "params": {"id": PROJECT}})]

    async def test_an_id_the_project_lists_is_used_as_given(self, listing) -> None:
        listing.append(header(HAUS_B, "Haus-B.ifc"))

        call_input = await prepared(query_arguments({"op": "overview"}, HAUS_B))

        assert call_input["params"] == {"modelId": HAUS_B}

    async def test_a_part_of_the_file_name_selects_it(self, listing) -> None:
        listing.append(header(HAUS_B, "Haus-B.ifc"))

        call_input = await prepared(query_arguments({"op": "overview"}, "haus-b"))

        assert call_input["params"] == {"modelId": HAUS_B}

    async def test_an_exact_file_name_wins_over_longer_names_and_says_so(self, listing) -> None:
        listing[:] = [header(HAUS_A, "Haus-A.ifc"), header(HAUS_B, "Alt-Haus-A.ifc")]

        call_input = await prepared(query_arguments({"op": "overview"}, "Haus-A.ifc"))

        assert call_input["params"] == {"modelId": HAUS_A}
        assert model_query._SELECTION.get()["chosenFromSeveral"] is True

    async def test_one_match_carries_no_notice(self, listing) -> None:
        await prepared(query_arguments({"op": "overview"}, "Haus-A.ifc"))

        assert model_query._SELECTION.get()["chosenFromSeveral"] is False

    async def test_two_files_of_one_name_are_listed_with_ids_shelf_and_date(self, listing) -> None:
        listing[:] = [
            {**header(HAUS_A, "Haus-A.ifc"), "updatedAt": "2026-12-01T10:00:00Z"},
            {**header(CASTLE, "Haus-A.ifc", shelf="office"), "updatedAt": "2026-11-02T10:00:00Z"},
        ]

        text = await refused(query_arguments({"op": "overview"}, "Haus-A.ifc"))

        assert HAUS_A in text and CASTLE in text
        assert "this project, 2026-12-01" in text and "office shelf, 2026-11-02" in text
        assert "params.modelId" in text

    async def test_an_explicit_id_or_scope_picks_one_of_two_same_name_files(self, listing) -> None:
        listing[:] = [header(HAUS_A, "Haus-A.ifc"), header(CASTLE, "Haus-A.ifc", shelf="office")]

        by_id = await prepared(query_arguments({"op": "overview"}, CASTLE))
        by_scope = await prepared(query_arguments({"op": "overview"}, "office:Haus-A.ifc"))
        own = await prepared(query_arguments({"op": "overview"}, "project:Haus-A.ifc"))

        assert by_id["params"] == by_scope["params"] == {"modelId": CASTLE}
        assert own["params"] == {"modelId": HAUS_A}

    async def test_a_part_of_a_name_two_models_share_is_refused_with_the_choices(self, listing) -> None:
        listing.append(header(HAUS_B, "Haus-B.ifc"))

        text = await refused(query_arguments({"op": "overview"}, "haus"))

        assert "Mehrere Modelle passen" in text
        assert "Haus-A.ifc (ready, 120 elements)" in text
        assert "Haus-B.ifc (ready, 120 elements)" in text

    async def test_a_name_nothing_matches_lists_what_there_is(self, listing) -> None:
        text = await refused(query_arguments({"op": "overview"}, "Keller"))

        assert "Kein Modell mit dem Namen „Keller“" in text
        assert "Haus-A.ifc" in text

    async def test_two_own_models_and_no_name_is_ambiguous(self, listing) -> None:
        listing.append(header(HAUS_B, "Haus-B.ifc"))

        assert "mehrere IFC-Modelle" in await refused(query_arguments({"op": "overview"}))

    async def test_a_project_without_a_model_says_so(self, listing) -> None:
        listing.clear()

        text = await refused(query_arguments({"op": "overview"}))

        assert "kein IFC-Modell hinterlegt" in text
        assert "tell the user (in German)" in text

    async def test_a_model_still_being_read_is_not_yet_queryable(self, listing) -> None:
        listing[:] = [header(HAUS_A, "Haus-A.ifc", status="extracting")]

        text = await refused(query_arguments({"op": "overview"}))

        assert "verarbeitet" in text
        assert "returns this same result" in text

    async def test_the_office_shelf_is_not_read_unasked(self, listing) -> None:
        listing[:] = [header(CASTLE, "Castle.ifc", shelf="office")]

        text = await refused(query_arguments({"op": "overview"}))

        assert "NO IFC model of its own" in text
        assert "Castle.ifc (ready, 120 elements, office shelf, not the project's)" in text

    async def test_a_named_shelf_model_is_read_under_a_notice(self, listing) -> None:
        listing[:] = [header(CASTLE, "Castle.ifc", shelf="office")]

        call_input = await prepared(query_arguments({"op": "overview"}, "Castle"))
        answer = await model_query.present(
            ToolResult(
                text="", structured={"op": "overview", "model": {"filename": "Castle.ifc"}, "summary": "6 storeys"}
            ),
            {"name": "bim-model-query", "input": call_input},
            {},
        )

        assert call_input["params"] == {"modelId": CASTLE}
        assert answer.splitlines()[0].startswith("NOTICE: this is an office-shelf model")
        assert "no IFC model of its own" in answer.splitlines()[0]

    async def test_a_conversation_outside_a_project_is_refused_before_anything_is_asked(
        self, listing, monkeypatch
    ) -> None:
        monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: None)

        assert await refused(query_arguments({"op": "overview"})) == NO_PROJECT_TEXT
        assert listing.asked == []


class TestTheOlderRevisionOfAComparison:
    @pytest.fixture(autouse=True)
    def _two_revisions(self, listing) -> None:
        listing[:] = [header(HAUS_A, "Haus-A-v2.ifc"), header(HAUS_A_OLD, "Haus-A-v1.ifc")]

    @pytest.mark.parametrize("op", ["compare", "compliance-diff"])
    async def test_a_part_of_the_older_file_name_becomes_its_id(self, op) -> None:
        call_input = await prepared(query_arguments({"op": op, "baseModelId": "v1"}, HAUS_A))

        assert call_input["body"] == {"op": op, "baseModelId": HAUS_A_OLD}

    async def test_an_id_is_left_for_the_route_to_check(self) -> None:
        call_input = await prepared(query_arguments({"op": "compare", "baseModelId": HAUS_B}, HAUS_A))

        assert call_input["body"]["baseModelId"] == HAUS_B

    @pytest.mark.parametrize("op", ["compare", "compliance-diff"])
    async def test_naming_no_counterpart_is_refused(self, op) -> None:
        text = await refused(query_arguments({"op": op}, HAUS_A))

        assert "zweite Revision benannt werden" in text

    async def test_a_name_that_matches_the_model_itself_alone_finds_nothing(self) -> None:
        text = await refused(query_arguments({"op": "compare", "baseModelId": "v2"}, HAUS_A))

        assert "Keine zweite Revision" in text

    async def test_an_overview_never_looks_for_one(self) -> None:
        call_input = await prepared(query_arguments({"op": "overview"}, HAUS_A))

        assert "baseModelId" not in call_input["body"]


class TestWhenTheModelListCannotBeRead:
    async def test_a_refused_list_is_passed_on(self, monkeypatch) -> None:
        async def read(_name, _input):
            return ToolResult(text="Error: IFC models are not enabled (HTTP 403)", is_error=True)

        monkeypatch.setattr(workspace, "read_operation_result", read)
        monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)

        assert "not enabled" in await refused(query_arguments({"op": "overview"}))

    @pytest.mark.parametrize("failure", [None, WorkspaceError("down")])
    async def test_an_unreachable_door_reads_as_unavailable(self, monkeypatch, failure) -> None:
        async def read(_name, _input):
            if failure is not None:
                raise failure

        monkeypatch.setattr(workspace, "read_operation_result", read)
        monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)

        assert await refused(query_arguments({"op": "overview"})) == QUERY_UNAVAILABLE_TEXT


def answered(
    structured: dict[str, Any] | None, body: dict[str, Any], **fields: Any
) -> tuple[ToolResult, dict[str, Any]]:
    return ToolResult(text="", structured=structured, **fields), query_arguments(body, HAUS_A)


class TestWhatTheModelIsToldOfAnAnswer:
    async def test_the_numbers_come_back_as_the_old_tool_rendered_them(self, monkeypatch) -> None:
        monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)
        structured = {
            "op": "overview",
            "model": {"filename": "Haus-A.ifc"},
            "summary": "120 Bauteile auf 3 Geschoßen.",
            "overview": {"storeys": [{"name": "EG", "elementCount": 40}], "typeCounts": {"IfcWall": 12}},
        }

        text = await model_query.present(*answered(structured, {"op": "overview"}), {})

        assert "Model: Haus-A.ifc" in text
        assert "Storeys: EG (40 elements)" in text
        assert "Element types: IfcWall (12)" in text

    async def test_a_compliance_answer_links_the_bcf_export_with_the_facts_it_was_asked_with(self, monkeypatch) -> None:
        monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)
        structured = {"op": "compliance", "model": {"filename": "Haus A.ifc"}, "summary": "s", "compliance": []}
        body = {"op": "compliance", "buildingClass": 4, "mainUse": "Residential"}

        text = await model_query.present(*answered(structured, body), {})

        assert (
            f"/api/projects/{PROJECT}/bim/checks/export?model=Haus%20A.ifc&buildingClass=4&mainUse=residential" in text
        )

    async def test_an_element_row_carries_a_link_the_model_can_copy(self, monkeypatch) -> None:
        monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)
        structured = {
            "op": "elements",
            "model": {"filename": "Haus-A.ifc"},
            "summary": "1 element",
            "elements": [{"globalId": "G1", "ifcType": "IfcWall", "name": "AW1", "storeyName": "EG"}],
        }

        text = await model_query.present(*answered(structured, {"op": "elements"}), {})

        assert f"/app/projects/{PROJECT}/model?model=Haus-A.ifc&element=G1" in text

    async def test_a_model_not_ready_is_the_answer_for_the_turn(self) -> None:
        problem = {"status": 409, "code": "MODEL_NOT_READY", "detail": "Model is still being extracted"}

        text = await model_query.present(*answered(None, {"op": "overview"}, is_error=True, problem=problem), {})

        assert "Model is still being extracted" in text
        assert "another call returns this same result" in text

    async def test_a_failed_extraction_says_there_is_nothing_to_read(self) -> None:
        problem = {"status": 409, "code": "MODEL_NOT_READY", "detail": "Model extraction failed: broken file"}

        text = await model_query.present(*answered(None, {"op": "overview"}, is_error=True, problem=problem), {})

        assert "Model extraction failed: broken file" in text
        assert "no readable IFC model is stored" in text

    async def test_a_rejected_query_names_the_fix_and_forbids_claims_about_the_building(self) -> None:
        problem = {"status": 400, "code": "BAD_REQUEST", "detail": "Invalid request body"}
        result = ToolResult(
            text="Error: Invalid request body: body.filter: Unrecognized key 'storey'", is_error=True, problem=problem
        )

        text = await model_query.present(result, query_arguments({"op": "elements"}, HAUS_A), {})

        assert "Unrecognized key 'storey'" in text
        assert "Correct them and call the tool again" in text
        assert "Do NOT state anything about the building" in text

    @pytest.mark.parametrize("status", [500, 503])
    async def test_a_failing_service_is_not_reported_as_a_fact_about_the_building(self, status) -> None:
        problem = {"status": status, "code": "INTERNAL"}

        text = await model_query.present(*answered(None, {"op": "overview"}, is_error=True, problem=problem), {})

        assert text == QUERY_UNAVAILABLE_TEXT

    async def test_a_refusal_of_the_door_is_passed_on_as_it_was_worded(self) -> None:
        problem = {"status": 403, "code": "READ_GATE"}
        result = ToolResult(text="Error: read refused in this conversation", is_error=True, problem=problem)

        text = await model_query.present(result, query_arguments({"op": "overview"}, HAUS_A), {})

        assert text == "Error: read refused in this conversation"

    async def test_a_listing_result_is_kept_for_execute_and_the_answer_records_the_model(self, monkeypatch) -> None:
        monkeypatch.setattr(model_query, "get_project_id_from_context", lambda: PROJECT)
        observed: dict[str, Any] = {}
        structured = {"op": "types", "model": {"filename": "Haus-A.ifc"}, "summary": "s"}

        await model_query.present(*answered(structured, {"op": "types"}), observed)

        assert observed["ifc_op"] == "types"
        assert observed["ifc_model"]


class TestWhatTheModelSees:
    def test_params_may_be_left_out_so_the_projects_one_model_needs_no_id(self) -> None:
        schema = {
            "type": "object",
            "properties": {
                "params": {"type": "object", "properties": {"modelId": {"type": "string"}}, "required": ["modelId"]},
                "body": {"type": "object"},
            },
            "required": ["params", "body"],
        }

        shaped = model_query.model_schema(schema)

        assert shaped["required"] == ["body"]
        assert "required" not in shaped["properties"]["params"]
        assert shaped["properties"]["params"]["properties"] == {
            "modelId": {"type": "string", "description": model_query.MODEL_ID}
        }
        assert "part of its file name" in model_query.MODEL_ID and "bim-model-list" not in model_query.MODEL_ID

    def test_its_text_names_ifc_measure_in_the_first_sentence_as_the_geometry_tool(self) -> None:
        first = model_query.DESCRIPTION[: model_query.DESCRIPTION.index(". ")]

        assert "ifc_measure" in first and "declares" in first
        assert "ifc-measure" not in model_query.DESCRIPTION and "UNDECIDABLE" not in model_query.DESCRIPTION

    def test_the_operation_has_its_own_presenter_with_that_schema(self) -> None:
        presenter = presenters.presenter_for("bim-model-query")

        assert presenter.prepare is model_query.prepare
        assert presenter.present is model_query.present
        assert presenter.schema is model_query.model_schema


class TestThroughTheDoor:
    @pytest.fixture
    def sent(self, listing, monkeypatch) -> list[dict[str, Any]]:
        calls: list[dict[str, Any]] = []
        monkeypatch.setattr(workspace, "_envelope", lambda: object())

        def send(_step, arguments, _envelope, answer_message_id=None):
            calls.append(arguments)
            structured = {"op": "overview", "model": {"filename": "Haus-A.ifc"}, "summary": "120 Bauteile."}
            return ToolResult(text="{}", structured=structured)

        monkeypatch.setattr(workspace, "call_tool_result", send)
        return calls

    async def test_the_route_is_asked_with_the_id_the_name_resolved_to(self, listing, sent) -> None:
        listing.append(header(HAUS_B, "Haus-B.ifc"))

        text = await workspace.run_call(
            "bim-model-query", {"params": {"modelId": "haus-b"}, "body": {"op": "overview"}}
        )

        assert sent == [
            {"name": "bim-model-query", "input": {"params": {"modelId": HAUS_B}, "body": {"op": "overview"}}}
        ]
        assert "Model: Haus-A.ifc" in text

    async def test_a_refused_selection_never_reaches_the_route(self, listing, sent) -> None:
        listing.clear()

        text = await workspace.run_call("bim-model-query", {"body": {"op": "overview"}})

        assert sent == []
        assert "kein IFC-Modell hinterlegt" in text


class TestAsAPinnedTool:
    ENTRY = {
        "name": "bim-model-query",
        "tool": "bim_model_query",
        "title": "Ask a structured question of a BIM model",
        "description": "Exact facts about one model.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "params": {
                    "type": "object",
                    "properties": {"modelId": {"type": "string"}},
                    "required": ["modelId"],
                    "additionalProperties": False,
                },
                "body": {
                    "type": "object",
                    "properties": {"op": {"type": "string"}, "limit": {"type": "integer"}},
                    "required": ["op"],
                },
            },
            "required": ["params", "body"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True},
        "agentWrites": None,
        "feature": None,
    }

    def test_the_model_may_leave_the_model_out_for_the_projects_own(self) -> None:
        from agent.tools.workspace import pinned

        call = pinned.pinned_function(pinned._operation(self.ENTRY))
        arguments = call.__annotations__["value"]

        assert arguments.model_validate({"body": {"op": "overview"}}).model_dump(exclude_none=True) == {
            "body": {"op": "overview"}
        }
        assert arguments.model_validate({"params": {"modelId": "Haus-A"}, "body": {"op": "overview"}})

    def test_the_body_stays_required(self) -> None:
        from pydantic import ValidationError

        from agent.tools.workspace import pinned

        call = pinned.pinned_function(pinned._operation(self.ENTRY))

        with pytest.raises(ValidationError):
            call.__annotations__["value"].model_validate({"params": {"modelId": "Haus-A"}})


def test_the_ops_reach_the_model_as_one_object_with_an_op_enum() -> None:
    from agent.tools.bim.model_query import one_object

    body = {
        "oneOf": [
            {"type": "object", "properties": {"op": {"const": "overview"}}, "required": ["op"]},
            {
                "type": "object",
                "properties": {"op": {"const": "element"}, "globalId": {"type": "string"}},
                "required": ["op", "globalId"],
            },
        ]
    }

    shaped = one_object(body)

    assert shaped["properties"]["op"]["enum"] == ["overview", "element"]
    assert shaped["properties"]["globalId"] == {"type": "string", "description": "For element."}
    assert shaped["required"] == ["op"]


def test_each_field_names_the_ops_that_read_it_and_the_base_model_takes_a_name() -> None:
    from agent.tools.bim.model_query import BASE_MODEL_ID
    from agent.tools.bim.model_query import one_object

    base = {"type": "string", "format": "uuid", "description": "The older revision, by id from bim-model-list."}
    body = {
        "oneOf": [
            {"properties": {"op": {"const": "compare"}, "baseModelId": base}},
            {"properties": {"op": {"const": "compliance-diff"}, "baseModelId": base}},
        ]
    }

    field = one_object(body)["properties"]["baseModelId"]

    assert field == {"type": "string", "description": f"{BASE_MODEL_ID} For compare, compliance-diff."}
