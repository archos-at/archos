from __future__ import annotations

from agent_testing import sorting
from agent_testing.sheets import plan_sheet
from knowledge_layer_testing.drawing_sheets import NumberedPlan
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

from agent.common.backend_tools import reading_only
from agent.drawings import kept_sorting
from agent.drawings import sheet_count
from agent.drawings.sheet_measure import Request
from agent.tools.drawings import sorting_store
from agent.tools.drawings.sheet_source import LoadedSheet

PLAN_PDF = build_sheet_pdf([NumberedPlan().page])


def _counted(monkeypatch, version: str | None = "v1") -> tuple[LoadedSheet, list]:
    sorting.install(monkeypatch, lambda n: ("door", 0.9))
    sent: list = []
    monkeypatch.setattr(sorting_store.bff_http, "post_json", lambda path, body, **_: sent.append((path, body)))
    sheet = plan_sheet(PLAN_PDF)
    sheet_count.count(sheet, None, Request(page=1), what="door", namer=sorting.namer("door"))
    return LoadedSheet("plan.pdf", 1, sheet, "project", "d1", version), sent


def test_a_new_sorting_is_kept_for_the_version_and_page_once(monkeypatch):
    monkeypatch.setattr(sorting_store.project_context, "get_request_envelope_from_context", lambda: ("ctx", "sig"))
    loaded, sent = _counted(monkeypatch)

    sorting_store.keep(loaded)
    sorting_store.keep(loaded)

    assert len(sent) == 1
    path, body = sent[0]
    assert path == sorting_store.SORTING_PATH
    assert (body["documentId"], body["versionId"], body["page"]) == ("d1", "v1", 1)
    assert body["groups"] and body["kinds"][0]["name"] == "door"


def test_nothing_is_kept_without_a_version_or_a_person_to_act_for(monkeypatch):
    monkeypatch.setattr(sorting_store.project_context, "get_request_envelope_from_context", lambda: ("ctx", "sig"))
    loaded, sent = _counted(monkeypatch, version=None)
    sorting_store.keep(loaded)
    monkeypatch.setattr(sorting_store.project_context, "get_request_envelope_from_context", lambda: (None, None))
    sorting_store.keep(LoadedSheet("plan.pdf", 1, loaded.sheet, "project", "d1", "v1"))

    assert sent == [] and kept_sorting.unsaved(loaded.sheet) is not None


def test_a_sorting_the_service_did_not_take_is_sent_again_next_time(monkeypatch):
    monkeypatch.setattr(sorting_store.project_context, "get_request_envelope_from_context", lambda: ("ctx", "sig"))
    loaded, _ = _counted(monkeypatch)

    def refused(*_: object, **__: object) -> None:
        raise sorting_store.bff_http.BffError("down")

    monkeypatch.setattr(sorting_store.bff_http, "post_json", refused)
    sorting_store.keep(loaded)

    assert kept_sorting.unsaved(loaded.sheet) is not None


def test_a_call_through_the_read_door_keeps_nothing(monkeypatch):
    monkeypatch.setattr(sorting_store.project_context, "get_request_envelope_from_context", lambda: ("ctx", "sig"))
    loaded, sent = _counted(monkeypatch)

    with reading_only():
        sorting_store.keep(loaded)

    assert sent == [] and kept_sorting.unsaved(loaded.sheet) is not None
