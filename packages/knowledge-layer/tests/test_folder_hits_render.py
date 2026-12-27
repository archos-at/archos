from __future__ import annotations

from knowledge_layer.vector_store import folders
from knowledge_layer.vector_store.folders import FolderHit
from knowledge_layer.vector_store.folders import render_folder_hits

from agent.common.door_calls import door_call


def _hit(scope: str, folder_path: str) -> FolderHit:
    return FolderHit(scope=scope, folder_path=folder_path, abstract="Brandschutzpläne.", status="fresh", score=0.5)


def test_a_folder_of_the_office_library_is_searched_on_that_shelf():
    text = render_folder_hits([_hit("archiv_org_1", "Brandschutz")], "Brandschutz")

    call = door_call("knowledge-search", query="Brandschutz", folder="Brandschutz", shelf="office_shelf")
    assert text.endswith(f"Search in it: {call}")


def test_a_project_folder_is_searched_in_its_project(monkeypatch):
    monkeypatch.setattr(folders, "get_project_id_from_context", lambda: "38d1bb85-5d06-40a5-b88d-1b74043b11a4")
    text = render_folder_hits([_hit("proj_6a67b457", "Dokumente")], "Brandschutz")

    call = door_call(
        "knowledge-search", query="Brandschutz", folder="Dokumente", projectId="38d1bb85-5d06-40a5-b88d-1b74043b11a4"
    )
    assert text.endswith(f"Search in it: {call}")
