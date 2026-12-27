from __future__ import annotations

import pytest
from agent_testing.canvas import ANNOTATION
from agent_testing.canvas import DOCUMENT
from agent_testing.canvas import HEADER
from agent_testing.canvas import LIST_BODY
from agent_testing.canvas import NAME
from agent_testing.canvas import SIGNATURE
from agent_testing.canvas import answering
from agent_testing.canvas import listed

from agent import project_context
from agent.tools.canvas import calls as canvas_calls
from agent.tools.canvas import marks
from agent.tools.canvas.client import CanvasRequestError
from agent.tools.canvas.register import run_marks


class TestWhoItActsAs:
    async def test_it_echoes_the_envelope_unchanged(self, monkeypatch, calls) -> None:
        answering(monkeypatch, calls, LIST_BODY)
        await run_marks()

        envelope = calls[0][1]
        assert (envelope.header, envelope.signature) == (HEADER, SIGNATURE)

    async def test_a_run_with_no_envelope_sends_nothing_and_says_so(self, monkeypatch, calls) -> None:
        monkeypatch.setattr(project_context, "get_request_envelope_from_context", lambda: (None, None))
        answering(monkeypatch, calls, LIST_BODY)

        result = await run_marks()

        assert calls == []
        assert result.startswith("Error:") and "signed session credential" in result

    async def test_a_run_with_no_conversation_names_no_answer(self, monkeypatch, calls) -> None:
        monkeypatch.setattr(project_context, "get_conversation_id_from_context", lambda: None)
        answering(monkeypatch, calls, LIST_BODY)
        await run_marks()

        assert "answerMessageId" not in calls[0][0]


class TestRefusals:
    @pytest.mark.parametrize(
        ("error", "expected"),
        [
            (
                CanvasRequestError("x", status=422, code="UNPROCESSABLE", reason="no-document-subject"),
                "Which document?",
            ),
            (CanvasRequestError("x", status=403, code="FORBIDDEN"), "Not possible"),
            (CanvasRequestError("x", status=404, code="NOT_FOUND"), "This document does not exist"),
            (CanvasRequestError("x", status=409, code="CONFLICT"), "just changed"),
            (CanvasRequestError("Too long", status=400, code="BAD_REQUEST"), "Too long"),
            (CanvasRequestError("x", status=500), "not reachable"),
            (CanvasRequestError("the canvas route could not be reached"), "not reachable"),
        ],
    )
    async def test_each_refusal_is_a_sentence_the_model_can_relay(self, monkeypatch, calls, error, expected):
        answering(monkeypatch, calls, error)

        assert expected in await run_marks()

    @pytest.mark.parametrize("reason", ["mark-discussed", "mark-carried"])
    def test_a_kept_mark_is_said_as_kept_not_as_a_race(self, reason) -> None:
        refused = canvas_calls.refusal_for(
            CanvasRequestError("x", status=409, code="CONFLICT", reason=reason), "delete"
        )

        assert "Not deleted" in str(refused) and "just changed" not in str(refused)


class TestWhatItSays:
    async def test_a_list_reads_as_text_a_model_can_cite(self, monkeypatch, calls) -> None:
        answering(monkeypatch, calls, LIST_BODY)

        result = await run_marks()

        for expected in (
            f"„{NAME}“",
            "No. 4",
            "p. 2",
            "defect",
            "open",
            "Martin Huber",
            "Fluchtweg im 1. OG zu lang.",
            "Basis: OIB-RL 2, Pkt. 5.1.1",
            "Assignee: Anna Berger, due 2026-10-20",
            "Anna Berger: Prüfe ich.",
            "region x 0.10–0.35, y 0.20–0.40",
            f"id {ANNOTATION}",
        ):
            assert expected in result, expected

    async def test_live_marks_come_first_and_proposals_say_nobody_took_them_over(self, monkeypatch, calls) -> None:
        body = {
            "documentId": DOCUMENT,
            "documentName": NAME,
            "annotations": [
                listed(id="a", number=1, page=1, status="resolved"),
                listed(id="b", number=2, page=3, status="proposed", authorKind="piloti", shape="point"),
            ],
        }
        answering(monkeypatch, calls, body)

        result = await run_marks()

        assert result.index("No. 2") < result.index("No. 1")
        assert "proposal, not yet taken over" in result and "by you, for Martin Huber" in result
        assert "point x 0.10, y 0.20" in result

    async def test_an_agent_proposal_under_its_new_actor_kind_reads_the_same(self, monkeypatch, calls) -> None:
        body = {
            "documentId": DOCUMENT,
            "documentName": NAME,
            "annotations": [listed(id="b", number=2, page=3, status="proposed", authorKind="agent", shape="point")],
        }
        answering(monkeypatch, calls, body)

        result = await run_marks()

        assert "proposal, not yet taken over" in result and "by you, for Martin Huber" in result

    async def test_an_older_revision_is_named(self, monkeypatch, calls) -> None:
        answering(monkeypatch, calls, {**LIST_BODY, "annotations": [listed(onCurrentRevision=False)]})

        assert "earlier Fassung" in await run_marks()

    async def test_a_bff_that_has_not_rolled_yet_names_the_older_revision_the_old_way(self, monkeypatch, calls) -> None:
        mark = {key: value for key, value in listed().items() if key != "onCurrentRevision"}
        answering(monkeypatch, calls, {**LIST_BODY, "annotations": [{**mark, "onCurrentFassung": False}]})

        assert "earlier Fassung" in await run_marks()


class TestWhatIsLeftOut:
    def test_open_proposals_past_the_cap_are_not_called_settled(self) -> None:
        items = [{"status": "proposed", "number": n, "page": 1} for n in range(marks.MAX_LISTED + 50)]

        text = marks.render_list({"annotations": items})

        assert text.endswith("[50 more not listed, 50 of them still open or proposed.]")

    def test_settled_ones_past_the_cap_are_named_as_settled(self) -> None:
        items = [{"status": "resolved", "number": n, "page": 1} for n in range(marks.MAX_LISTED + 2)]

        assert marks.render_list({"annotations": items}).endswith("[2 more, resolved or dismissed, not listed.]")


class TestObservability:
    async def test_every_call_tags_the_turn_and_records_counts_not_text(self, monkeypatch, calls) -> None:
        tags: list[str] = []
        spans: list[tuple[str, dict, dict]] = []
        monkeypatch.setattr(canvas_calls, "add_trace_tag", tags.append)
        monkeypatch.setattr(canvas_calls, "emit_step_span", lambda name, i, o: spans.append((name, i, o)))
        answering(monkeypatch, calls, LIST_BODY)

        await run_marks()

        assert tags == ["feature:canvas"]
        name, _, outcome = spans[0]
        assert name == "canvas.marks"
        assert outcome == {"document": DOCUMENT, "annotations": 1, "live": 1, "by_kind": {"defect": 1}}
        assert "Fluchtweg" not in str(spans)
