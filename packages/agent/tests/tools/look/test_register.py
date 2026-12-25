from __future__ import annotations

import knowledge_layer.view_image as view
import pytest
from agent_testing import look
from agent_testing.canvas import DOCUMENT
from agent_testing.canvas import LIST_BODY
from agent_testing.canvas import OTHER_DOCUMENT
from agent_testing.canvas import answering
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import JPEG
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import bound_stand_in
from agent_testing.file_service import word
from agent_testing.file_service import words
from agent_testing.look import _pdf
from agent_testing.tool_payloads import built_tools

from agent import project_context
from agent.common import image_view_budget
from agent.common.focus_file import set_turn_intent
from agent.common.stored_file import StoredFile
from agent.tools.look import resolve
from agent.tools.look.place_look import context_of
from agent.tools.look.register import run_look

stored = look.stored
room = look.room

CORPUS_FILE_ID = "5b0d2f0e-3c1a-5e6f-8a7b-9c0d1e2f3a4b"
PLAN_BYTES = 8_000_000


def _measured(what: str, service) -> None:
    print(f"[measured] {what}: {len(service.asked)} service round trips, {service.sent} bytes")


def _glows(calls) -> list[dict]:
    return [payload for payload, _ in calls if payload["op"] == "look"]


def test_every_argument_whose_name_does_not_say_it_says_what_it_takes() -> None:
    _, schema = built_tools()["look"]

    assert [name for name, field in schema["properties"].items() if not field.get("description")] == ["page"]


class TestWhichFile:
    async def test_the_canvas_document_is_looked_at_with_its_inventory_collection(self, stored) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
        token = image_view_budget.begin_image_view_budget()
        try:
            result = await run_look(page=1, region=[0.1, 0.1, 0.3, 0.2])
            budget = image_view_budget.get_image_view_budget()
            assert budget is not None and budget.regions_viewed == 1
        finally:
            image_view_budget.end_image_view_budget(token)

        assert stored == [("proj_1", "Grundriss_EG.pdf")]
        assert isinstance(result, list) and result[0]["text"].startswith("Region [x=0.100")
        assert "from collection 'proj_1'" in result[0]["text"]

    async def test_the_subject_the_decision_signs_is_read_when_the_turn_does_not_know_its_file(
        self, stored, monkeypatch, calls
    ) -> None:
        answering(monkeypatch, calls, LIST_BODY)

        result = await run_look(page=1)

        assert sorted(payload["op"] for payload, _ in calls) == ["list", "look"]
        assert {"op": "look", "page": 1, "documentId": DOCUMENT} in [payload for payload, _ in calls]
        assert isinstance(result, list) and "Rendered page 1 of 'Grundriss_EG.pdf'" in result[0]["text"]

    async def test_a_base_corpus_file_needs_no_envelope_and_glows_nowhere(self, stored, monkeypatch, calls) -> None:
        corpus_file = StoredFile("platform", CORPUS_FILE_ID)
        service = bound_stand_in()
        service.hold(CORPUS_FILE_ID, data=_pdf(), pictures={1: JPEG}, words={1: words()}, organisation="platform")
        monkeypatch.setattr(view, "_corpus_file", lambda name: corpus_file if name == "OIB-RL2.pdf" else None)
        monkeypatch.setattr(project_context, "get_request_envelope_from_context", lambda: (None, None))

        result = await run_look("OIB-RL2.pdf", page=1)

        assert isinstance(result, list) and "Rendered page 1 of 'OIB-RL2.pdf'" in result[0]["text"]
        assert stored == [] and calls == []
        assert {asked.headers["x-organization-id"] for asked in service.asked} == {"platform"}

    async def test_an_inventory_name_in_a_chat_is_read_from_its_collection_and_glows_there(
        self, stored, calls, lookups
    ) -> None:
        result = await run_look("Grundriss_OG", page=1, region=[0.5, 0.5, 0.2, 0.2])

        assert lookups == [("proj_1", "Grundriss_OG.pdf")]
        assert stored == [("proj_1", "Grundriss_OG.pdf")]
        assert isinstance(result, list)
        [glow] = _glows(calls)
        assert (glow["documentId"], glow["page"], glow["x"]) == (OTHER_DOCUMENT, 1, 0.5)

    async def test_the_canvas_documents_own_name_is_the_canvas_document(self, stored, calls, lookups) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        await run_look("Grundriss_EG.pdf", page=1)

        assert lookups == []  # the id is the focus's, never asked again
        assert _glows(calls)[0]["documentId"] == DOCUMENT

    async def test_a_name_that_means_two_files_is_a_question(self, stored, lookups) -> None:
        result = await run_look("Grundriss", page=1)

        assert isinstance(result, str) and result.startswith("Ambiguous")
        assert stored == [] and lookups == []

    async def test_a_file_the_inventory_does_not_list_is_found_in_the_turns_collections(
        self, stored, monkeypatch, lookups
    ) -> None:
        monkeypatch.setattr(resolve, "probe_collections", lambda: ["proj_9", "proj_1"])

        result = await run_look("Brandschutz_Nachweis.pdf", page=1)

        assert stored == [
            ("proj_9", "Brandschutz_Nachweis.pdf"),
            ("proj_1", "Brandschutz_Nachweis.pdf"),
            ("proj_1", "Brandschutz_Nachweis.pdf"),
        ]
        assert lookups == [("proj_1", "Brandschutz_Nachweis.pdf")]
        assert isinstance(result, list)

    async def test_a_file_no_collection_holds_is_not_guessed(self, stored, monkeypatch) -> None:
        monkeypatch.setattr(resolve, "probe_collections", lambda: ["proj_9"])

        result = await run_look("Erfunden.pdf", page=1)

        assert isinstance(result, str) and result.startswith("Not found")


class TestTheRenderersChecks:
    async def test_an_invalid_region_is_refused_in_looks_own_name(self, stored) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        result = await run_look(page=1, region=[0.9, 0.1, 0.3, 0.2])

        assert isinstance(result, str) and result.startswith("[look] Invalid region")

    async def test_a_collection_outside_the_turns_scope_is_never_fetched(self, stored, monkeypatch) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
        monkeypatch.setattr(view, "_may_read", lambda _collection: False)

        result = await run_look(page=1)

        assert stored == [] and isinstance(result, str) and "not in a collection this turn may read" in result
        assert "Collection:" not in result  # the model is never asked for a collection

    async def test_a_look_reports_the_collection_it_read(self, stored, monkeypatch) -> None:
        reported: list[list[str]] = []
        monkeypatch.setattr(view, "note_collections_read", lambda collections: reported.append(list(collections)))
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        result = await run_look(page=1, region=[0.0, 0.0, 0.5, 0.5])

        assert isinstance(result, list)
        assert reported == [["proj_1"]]


class TestTheBudget:
    async def test_the_whole_pages_then_only_regions_and_every_look_says_what_is_left(self, stored) -> None:
        looks, pages = image_view_budget.MAX_IMAGE_VIEWS_PER_TURN, image_view_budget.MAX_OVERVIEW_VIEWS_PER_TURN
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
        token = image_view_budget.begin_image_view_budget()
        try:
            whole = [await run_look(page=1) for _ in range(pages)]
            refused = await run_look(page=1)
            region = await run_look(page=1, region=[0.1, 0.1, 0.2, 0.2])
        finally:
            image_view_budget.end_image_view_budget(token)

        assert all(isinstance(look, list) for look in whole)
        assert whole[0][0]["text"].endswith(
            f"{looks - 1} looks left this turn ({pages - 1} of them whole pages, 3 contact sheets)."
        )
        assert whole[-1][0]["text"].endswith("(0 of them whole pages, 3 contact sheets).")
        assert isinstance(refused, str) and refused.startswith("[look] Whole-page cap reached")
        assert "region=[x, y, w, h]" in refused and f"{looks - pages} looks left this turn" in refused
        assert isinstance(region, list)
        assert region[0]["text"].endswith(
            f"{looks - pages - 1} looks left this turn (0 of them whole pages, 3 contact sheets)."
        )

    async def test_the_last_look_of_the_budget_is_the_last(self, stored) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
        token = image_view_budget.begin_image_view_budget()
        try:
            looks = [
                await run_look(page=1, region=[0.1, 0.1, 0.2, 0.2])
                for _ in range(image_view_budget.MAX_IMAGE_VIEWS_PER_TURN)
            ]
            capped = await run_look(page=1, region=[0.1, 0.1, 0.2, 0.2])
        finally:
            image_view_budget.end_image_view_budget(token)

        assert all(isinstance(result, list) for result in looks)
        assert isinstance(capped, str) and capped.startswith("[look] Look cap reached")


class TestTheRoom:
    async def test_a_room_that_cannot_be_told_never_stops_the_look(self, stored, monkeypatch, calls) -> None:
        from agent.tools.canvas.client import CanvasRequestError

        answering(monkeypatch, calls, CanvasRequestError("down", status=503))
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        result = await run_look(page=1)

        assert isinstance(result, list)


class TestTheRow:
    @staticmethod
    def _one_call(emitted) -> tuple:
        actions = [step for step in emitted.steps if step.kind == "action"]
        assert len(actions) == 2
        started, finished = actions
        assert (started.id, started.status, started.verb) == (finished.id, "running", "look")
        return started, finished

    async def test_a_look_names_the_document_its_page_and_its_id(self, stored, emitted) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        await run_look(page=1, region=[0.1, 0.1, 0.3, 0.2])

        started, finished = self._one_call(emitted)
        assert (started.pages, started.target) == ("1", "Grundriss_EG.pdf")
        assert (finished.status, finished.target, finished.document_id) == ("ok", "Grundriss_EG.pdf", DOCUMENT)
        look = next(step for step in emitted.steps if step.kind == "look")
        assert look.document_name == finished.target and look.document_id == finished.document_id

    async def test_a_refused_look_is_an_error_row(self, stored, monkeypatch, emitted) -> None:
        monkeypatch.setattr(resolve, "probe_collections", lambda: ["proj_9"])

        await run_look("Erfunden.pdf", page=1)

        finished = self._one_call(emitted)[1]
        assert (finished.status, finished.target) == ("error", "Erfunden.pdf")

    async def test_an_unadmitted_restricted_file_carries_no_id(self, stored, monkeypatch, emitted, lookups) -> None:
        restricted = "proj_1_r0123456789ab"
        monkeypatch.setattr(resolve, "probe_collections", lambda: [restricted])

        async def locate(collection, file_name, organization_id=None, document_id=None, version=None, strict=False):
            return StoredFile(ORGANISATION, FILE_ID) if collection == restricted else None

        monkeypatch.setattr(view, "locate", locate)
        monkeypatch.setattr(view, "_may_read", lambda _collection: True)

        await run_look("gehaltsliste.pdf", page=1)

        finished = self._one_call(emitted)[1]
        assert lookups == [(restricted, "gehaltsliste.pdf")]  # the resolver knew the id; the row does not say it
        assert (finished.status, finished.target, finished.document_id) == ("ok", "gehaltsliste.pdf", None)
        assert [step for step in emitted.steps if step.kind == "look"] == []

    async def test_an_admitted_restricted_file_is_named_with_its_id(
        self, stored, monkeypatch, emitted, lookups
    ) -> None:
        from agent.knowledge.restricted_use import RestrictedUse
        from agent.knowledge.restricted_use import bind_restricted_use
        from agent.knowledge.restricted_use import reset_restricted_use

        restricted = "proj_1_r0123456789ab"
        monkeypatch.setattr(resolve, "probe_collections", lambda: [restricted])

        async def locate(collection, file_name, organization_id=None, document_id=None, version=None, strict=False):
            return StoredFile(ORGANISATION, FILE_ID) if collection == restricted else None

        monkeypatch.setattr(view, "locate", locate)
        monkeypatch.setattr(view, "_may_read", lambda _collection: True)
        use = RestrictedUse("org", "user", "conversation", "proj_1", drawable={restricted}, admitted={restricted})
        token = bind_restricted_use(use)
        try:
            await run_look("gehaltsliste.pdf", page=1)
        finally:
            reset_restricted_use(token)

        finished = self._one_call(emitted)[1]
        (look,) = [step for step in emitted.steps if step.kind == "look"]
        assert finished.document_id is not None
        assert (look.document_name, look.document_id) == (finished.target, finished.document_id)

    async def test_a_look_that_raises_settles_error(self, stored, monkeypatch, emitted) -> None:
        async def boom(_document):
            raise RuntimeError("boom")

        monkeypatch.setattr("agent.tools.look.register.resolve_document", boom)

        with pytest.raises(RuntimeError):
            await run_look("Grundriss_EG.pdf", page=1)

        assert self._one_call(emitted)[1].status == "error"


class TestWhereThePixelsComeFrom:
    @pytest.fixture
    def service(self, stored):
        return bound_stand_in()

    @pytest.fixture
    def plan(self, service):
        held = service.files[FILE_ID]
        held.data = b"%PDF-1.7 " + b"0" * PLAN_BYTES
        held.words = {number: words(word("2,38", 300.0, 400.0), width=595.0, height=842.0) for number in (1, 2)}
        return service

    async def test_a_whole_page_is_the_services_picture_and_its_printed_words_and_never_the_file(self, plan) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        result = await run_look(page=2)
        _measured("whole-page look", plan)

        assert isinstance(result, list) and "2,38 | x=0.504 y=0.475" in result[0]["text"]
        assert sorted((asked.route, tuple(asked.query.items())) for asked in plan.asked) == [
            ("GET /v1/files/{id}/pages/{number}/picture", (("long_side", "2048"),)),
            ("GET /v1/files/{id}/pages/{number}/words", ()),
        ]
        assert {asked.path.split("/")[5] for asked in plan.asked} == {"2"}
        assert plan.reads == 0 and plan.sent < len(JPEG) + 1_000
        assert plan.off_contract == []

    async def test_a_region_is_drawn_with_its_surroundings_and_read_by_the_service_and_never_downloaded(
        self, plan
    ) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        result = await run_look(page=1, region=[0.1, 0.1, 0.5, 0.5])
        _measured("region look", plan)

        assert isinstance(result, list) and "2,38 | x=0.504 y=0.475" in result[0]["text"]
        box = (("height", "0.5"), ("width", "0.5"), ("x", "0.1"), ("y", "0.1"))
        x, y, w, h = context_of((0.1, 0.1, 0.5, 0.5))
        shown = (("height", str(h)), ("width", str(w)), ("x", str(x)), ("y", str(y)))
        assert sorted((asked.route, tuple(sorted(asked.query.items()))) for asked in plan.asked) == [
            ("GET /v1/files/{id}/pages/{number}/picture", tuple(sorted((*shown, ("long_side", "2048"))))),
            ("GET /v1/files/{id}/pages/{number}/words", box),
        ]
        assert plan.reads == 0 and plan.sent < len(JPEG) + 1_000

    async def test_a_page_the_service_has_no_picture_of_is_said_and_never_drawn_here(self, service) -> None:
        set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)

        result = await run_look(page=7)

        assert isinstance(result, str) and "has no page 7" in result
