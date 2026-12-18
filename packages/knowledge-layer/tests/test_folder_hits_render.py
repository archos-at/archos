from __future__ import annotations

from knowledge_layer.vector_store.folders import FolderHit
from knowledge_layer.vector_store.folders import render_folder_hits

from agent.common.door_calls import door_call


def _hit(scope: str, folder_path: str) -> FolderHit:
    return FolderHit(scope=scope, folder_path=folder_path, abstract="Brandschutzpläne.", status="fresh", score=0.5)


def test_a_folder_of_the_office_library_is_searched_on_that_shelf():
    text = render_folder_hits([_hit("archiv_org_1", "Brandschutz")], "Brandschutz")

    call = door_call("knowledge-search", query="Brandschutz", folder="Brandschutz", shelf="office_shelf")
    assert text.endswith(f"Search in it: {call}")


def test_a_project_folder_is_never_sent_to_the_office_library():
    text = render_folder_hits([_hit("proj_6a67b457", "Dokumente")], "Brandschutz")

    assert text.endswith(f"Search in it: {door_call('knowledge-search', query='Brandschutz', folder='Dokumente')}")
