from __future__ import annotations

from agent.common.plan_documents import MAX_PLAN_DOCUMENTS
from agent.common.plan_documents import PlanDocuments
from agent.common.plan_documents import sanitize_plan_documents


class TestSanitize:
    def test_a_row_without_a_name_is_dropped_and_the_rest_stay(self):
        docs = sanitize_plan_documents(
            {"basis": [{"title": "no name"}, {"name": " a.pdf ", "title": "A", "shelf": "project"}, "b.pdf"]}
        )
        assert docs is not None
        assert [(d.name, d.title, d.shelf) for d in docs.basis] == [
            ("a.pdf", "A", "project"),
            ("b.pdf", None, None),
        ]

    def test_the_stricter_intention_wins_a_name_in_both_lists(self):
        docs = sanitize_plan_documents({"basis": ["a.pdf", "b.pdf"], "excluded": ["A.PDF"]})
        assert docs is not None
        assert [d.name for d in docs.excluded] == ["A.PDF"]
        assert [d.name for d in docs.basis] == ["b.pdf"]

    def test_nothing_named_is_none_not_an_empty_object(self):
        assert sanitize_plan_documents({"basis": [], "excluded": [{"no": "name"}]}) is None
        assert sanitize_plan_documents("x") is None

    def test_the_cap_holds(self):
        docs = sanitize_plan_documents({"basis": [f"{i}.pdf" for i in range(MAX_PLAN_DOCUMENTS + 5)]})
        assert docs is not None and len(docs.basis) == MAX_PLAN_DOCUMENTS


def test_a_checkpointed_state_or_an_old_pod_still_says_grundlage():

    stored = PlanDocuments.model_validate({"grundlage": [{"name": "a.pdf"}], "ausgeschlossen": [{"name": "b.pdf"}]})
    assert [d.name for d in stored.basis] == ["a.pdf"]
    assert [d.name for d in stored.excluded] == ["b.pdf"]
    both = PlanDocuments.model_validate({"basis": [{"name": "x.pdf"}], "grundlage": [{"name": "y.pdf"}]})
    assert [d.name for d in both.basis] == ["x.pdf"]


def test_a_pinned_basis_file_keeps_its_document_and_version():
    docs = sanitize_plan_documents({"basis": [{"name": "a.pdf", "documentId": "d1", "versionId": "v1"}]})
    assert docs is not None
    assert (docs.basis[0].document_id, docs.basis[0].version_id) == ("d1", "v1")
