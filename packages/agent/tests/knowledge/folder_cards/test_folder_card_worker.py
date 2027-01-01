from __future__ import annotations

import pytest
from agent_testing import folder_cards_engine_worker
from agent_testing.folder_cards import FakeModel
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from agent.common.llm_credentials import ambient_organization_id
from agent.knowledge import factory
from agent.knowledge.folder_cards import build
from agent.knowledge.folder_cards import queue
from agent.knowledge.folder_cards import worker
from agent.observability import direct_trace

ORG = "org_1"


@pytest.fixture
def quiet(monkeypatch):
    monkeypatch.setattr(queue, "QUIET_SECONDS", 0)


DECISIONS = ("Bescheid 1.pdf", "Bescheid 2.pdf", "Bescheid 3.pdf")


def _file(name, folder, summary="Ein Dokument."):
    factory.register_summary("proj", name, summary)
    factory.set_document_folder_path("proj", name, folder)


def _refile(names, folder):
    for name in names:
        factory.set_document_folder_path("proj", name, folder)


def _paths():
    return [path for path, _dirty, _marked in queue.queued("proj")]


@pytest.fixture
def project(agent_db, bff, quiet):
    for name in ("BS-Gutachten.pdf", "Statik.pdf", "Schall.pdf"):
        _file(name, "Gutachten")
    for name in DECISIONS:
        _file(name, "Gutachten/Behörde")
    _file("Grundriss.pdf", "Pläne")
    bff.folders |= {("proj", "Gutachten"), ("proj", "Gutachten/Behörde"), ("proj", "Pläne")}
    queue.remember_collection("proj", ORG)
    return bff


def _abstracts(prompt: str) -> dict:
    folder = prompt.split("\n")[1]
    return {"abstract": f"Ordner {folder}.", "key_facts": []}


class TestHooks:
    def test_filing_a_document_marks_its_folder_and_every_folder_above(self, agent_db):
        _file("Bescheid.pdf", "Gutachten/Behörde/2026")

        assert _paths() == ["Gutachten", "Gutachten/Behörde", "Gutachten/Behörde/2026"]

    def test_a_move_marks_the_folder_it_left(self, agent_db):
        _file("Bescheid.pdf", "Alt")
        queue.drop("proj", "Alt")

        factory.set_document_folder_path("proj", "Bescheid.pdf", "Neu")

        assert _paths() == ["Alt", "Neu"]

    def test_a_delete_marks_the_folder_it_left(self, agent_db):
        _file("Bescheid.pdf", "Alt")
        queue.drop("proj", "Alt")

        factory.unregister_summary("proj", "Bescheid.pdf")

        assert _paths() == ["Alt"]

    def test_an_ingest_names_the_organization(self, agent_db, quiet):
        from agent.common.cost_tracking import BudgetSnapshot
        from agent.common.cost_tracking import track_llm_costs

        with track_llm_costs(identity={"organization_id": ORG}, budget=BudgetSnapshot(), inline_flush=False):
            _file("Bescheid.pdf", "Behörde")

        (folder,) = queue.due()
        assert folder.organization_id == ORG

    def test_flag_off_marks_nothing(self, agent_db, folder_cards_flag):
        folder_cards_flag.off(ORG)

        _file("Bescheid.pdf", "Behörde")

        assert _paths() == []

    def test_no_known_organization_marks_nothing(self, agent_db, folder_cards_flag, monkeypatch):
        monkeypatch.setattr("agent.knowledge.folder_cards.organization_for", lambda collection: None)

        _file("Bescheid.pdf", "Behörde")

        assert _paths() == []


async def test_the_engine_suites_stand_in_still_builds_a_folder(agent_db, tmp_path, monkeypatch):
    folder_cards_engine_worker.script(tmp_path / "events.log", monkeypatch.setattr)
    queue.mark("proj", ["ok-folder"], ORG)

    report = await worker.build_collection("proj", ORG)

    assert report.outcomes == {"fresh": 1}


def _run(llm, **kwargs):
    return worker.build_collection("proj", ORG, llm=llm, **kwargs)


class TestBuildCollection:
    async def test_children_first_then_the_parent_reads_the_childs_abstract(self, project):
        model = FakeModel(_abstracts)

        report = await _run(model)

        assert report.outcomes == {"fresh": 2, "skipped": 1}  # Behörde, then Gutachten; Pläne too small
        assert [prompt.split("\n")[1] for prompt in model.calls] == ["Gutachten/Behörde", "Gutachten"]
        assert "- Behörde/: Ordner Gutachten/Behörde." in model.calls[1]
        assert set(project.cards) == {("proj", "Gutachten/Behörde"), ("proj", "Gutachten")}
        assert _paths() == []

    async def test_every_model_call_of_a_card_is_the_offices(self, project, monkeypatch):
        payers = []
        monkeypatch.setattr(worker, "_publish_point", lambda *_: payers.append(ambient_organization_id()))

        def answer(prompt):
            payers.append(ambient_organization_id())
            return _abstracts(prompt)

        await _run(FakeModel(answer))

        assert len(payers) == 4 and set(payers) == {ORG}

    async def test_flag_off_builds_nothing_and_drops_the_collections_folders(self, project, folder_cards_flag):
        folder_cards_flag.off(ORG)
        model = FakeModel(_abstracts)

        report = await _run(model)

        assert report.outcomes == {"skipped": 3}
        assert model.calls == []
        assert project.cards == {}
        assert _paths() == []

    async def test_flag_lookup_failure_fails_the_attempt_and_keeps_the_folders(self, project, monkeypatch):
        from agent.knowledge.folder_cards import gate

        def down(organization_id):
            raise OSError("BFF down")

        gate.forget()
        monkeypatch.setattr(gate, "_fetch", down)
        model = FakeModel(_abstracts)

        with pytest.raises(OSError):
            await _run(model)

        assert model.calls == []
        assert _paths() != []

    async def test_nothing_changed_is_no_model_call(self, project):
        model = FakeModel(_abstracts)
        await _run(model)
        queue.mark("proj", ["Gutachten/Behörde"], ORG, with_ancestors=False)

        report = await _run(model)

        assert report.outcomes == {"unchanged": 1}
        assert len(model.calls) == 2

    async def test_an_identical_abstract_stops_the_climb(self, project):
        model = FakeModel(_abstracts)
        await _run(model)

        _file("Bescheid 3.pdf", "Gutachten/Behörde")  # re-read: a new summary, same folder
        factory.register_summary("proj", "Bescheid 3.pdf", "Bescheid, neu gelesen.")
        report = await _run(model)

        assert report.outcomes == {"fresh": 1, "unchanged": 1}  # the child rewritten, the parent as it was
        assert len(model.calls) == 3

    async def test_a_fact_citing_no_child_never_reaches_the_bff(self, project):
        def reply(prompt):
            return {
                "abstract": "Bescheide.",
                "key_facts": [
                    {"statement": "Bescheid erteilt.", "documents": ["Bescheid 1.pdf"], "pages": None},
                    {"statement": "Erfunden.", "documents": ["Gibt es nicht.pdf"], "pages": None},
                ],
            }

        await _run(FakeModel(reply))

        put = project.puts[0]
        assert put["key_facts"] == [{"statement": "Bescheid erteilt.", "documents": ["Bescheid 1.pdf"]}]
        assert put["status"] == "fresh" and put["organization_id"] == ORG

    async def test_over_budget_the_card_is_marked_stale_and_nothing_is_built(self, project, monkeypatch):
        model = FakeModel(_abstracts)
        await _run(model)
        monkeypatch.setenv(worker.MONTHLY_TOKENS_ENV, "1000")
        factory.register_summary("proj", "Bescheid 1.pdf", "Bescheid, geändert.")
        queue.drop("proj", "Gutachten")

        report = await _run(model)

        assert report.outcomes == {"stale": 1}
        assert len(model.calls) == 2
        assert project.cards[("proj", "Gutachten/Behörde")]["status"] == "stale"
        assert project.points[-1] == ("status", "proj", "Gutachten/Behörde", "stale")

    async def test_a_folder_that_shrank_below_the_threshold_loses_its_card(self, project):
        await _run(FakeModel(_abstracts))
        factory.unregister_summary("proj", "Bescheid 1.pdf")
        factory.unregister_summary("proj", "Bescheid 2.pdf")
        queue.drop("proj", "Gutachten")

        report = await _run(FakeModel(_abstracts))

        assert report.outcomes == {"skipped": 1, "fresh": 1}  # the card dropped, and its parent rewritten
        assert ("proj", "Gutachten/Behörde") in project.deletes
        assert ("proj", "Gutachten/Behörde") not in project.cards
        assert ("delete", "proj", "Gutachten/Behörde", None) in project.points

    async def test_a_folder_this_collection_does_not_own_is_dropped_without_a_model_call(self, project):
        for name in ("Schnitt.pdf", "Ansicht.pdf", "Detail.pdf"):
            _file(name, "Pläne")
        project.folders.discard(("proj", "Pläne"))
        model = FakeModel(_abstracts)

        report = await _run(model)

        assert report.outcomes == {"fresh": 2, "skipped": 1}  # Behörde and Gutachten built, Pläne not ours
        assert all("Pläne" not in prompt.split("\n")[1] for prompt in model.calls)
        assert queue.tokens_used(ORG) == 2200  # two builds, none for Pläne
        assert "Pläne" not in _paths()

    async def test_a_card_the_bff_refuses_is_skipped_not_fresh(self, project, monkeypatch):
        monkeypatch.setattr(worker.client, "put_card", lambda body: False)

        report = await _run(FakeModel(_abstracts))

        assert report.outcomes == {"skipped": 3}
        assert queue.get_manifest("proj", "Gutachten/Behörde") is None

    async def test_no_summary_model_builds_nothing(self, project, monkeypatch):
        monkeypatch.setattr(worker, "summary_llm", lambda: None)

        assert (await worker.build_collection("proj", ORG)).outcomes == {}
        assert _paths() != []

    async def test_a_run_told_to_stop_leaves_the_rest_dirty(self, project):
        model = FakeModel(_abstracts)

        report = await _run(model, should_stop=lambda: len(model.calls) >= 1)

        assert report.outcomes == {"fresh": 1}
        assert _paths() == ["Gutachten", "Pläne"]

    async def test_a_folder_marked_again_while_it_is_built_is_not_built_twice_in_one_run(self, project):

        def reply(prompt):
            queue.mark("proj", ["Gutachten/Behörde"], ORG)
            return _abstracts(prompt)

        model = FakeModel(reply)

        await _run(model)

        assert [prompt.split("\n")[1] for prompt in model.calls].count("Gutachten/Behörde") == 1
        assert "Gutachten/Behörde" in _paths()

    async def test_a_document_filed_after_the_run_read_the_collection_keeps_its_folder_dirty(self, project):
        def reply(prompt):
            if prompt.split("\n")[1] == "Gutachten/Behörde":
                _file("Lageplan.pdf", "Gutachten")
            return _abstracts(prompt)

        model = FakeModel(reply)

        await _run(model)

        assert "Lageplan.pdf" not in model.calls[-1]
        assert _paths() == ["Gutachten"]


class TestAFailedFolder:
    @staticmethod
    def _failing(folder: str, error: Exception | None = None):
        def reply(prompt):
            if prompt.split("\n")[1] == folder:
                raise error or RuntimeError("provider down")
            return _abstracts(prompt)

        return reply

    async def test_it_fails_the_attempt_after_the_other_folders_were_built(self, project):
        for name in ("Schnitt.pdf", "Ansicht.pdf", "Detail.pdf"):
            _file(name, "Pläne")

        with pytest.raises(RuntimeError, match="provider down"):
            await _run(FakeModel(self._failing("Gutachten/Behörde")))

        assert [put["folder_path"] for put in project.puts] == ["Pläne"]  # built all the same
        assert _paths() == ["Gutachten", "Gutachten/Behörde"]  # the parent waits for its child

    async def test_the_next_attempt_builds_what_the_first_could_not(self, project):
        with pytest.raises(RuntimeError, match="provider down"):
            await _run(FakeModel(self._failing("Gutachten/Behörde")))
        model = FakeModel(_abstracts)

        report = await _run(model)

        assert report.outcomes == {"fresh": 2}
        assert _paths() == []

    async def test_the_last_attempt_gives_the_folder_up_and_marks_its_card_failed(self, project):
        await _run(FakeModel(_abstracts))
        factory.register_summary("proj", "Bescheid 1.pdf", "Bescheid, geändert.")

        report = await _run(FakeModel(self._failing("Gutachten/Behörde")), final=True)

        assert report.outcomes == {"failed": 1, "unchanged": 1}  # given up; the parent then has nothing new
        assert _paths() == []
        assert project.cards[("proj", "Gutachten/Behörde")]["status"] == "failed"

    async def test_the_nightly_reconcile_marks_a_card_that_was_given_up(self, project):
        await _run(FakeModel(_abstracts))
        factory.register_summary("proj", "Bescheid 1.pdf", "Bescheid, geändert.")
        await _run(FakeModel(self._failing("Gutachten/Behörde")), final=True)

        assert worker.reconcile_collection("proj", ORG) == 1
        assert _paths() == ["Gutachten/Behörde"]

    async def test_an_unparsable_reply_still_costs_the_budget(self, project):
        class Garbage(FakeModel):
            async def ainvoke(self, messages):
                message = await super().ainvoke(messages)
                message.content = "kein JSON"
                return message

        with pytest.raises(build.GenerationRejected):
            await _run(Garbage(_abstracts))

        assert queue.tokens_used(ORG) == 1100


class TestSweep:
    def _llm(self, monkeypatch):
        monkeypatch.setattr(worker, "summary_llm", lambda: FakeModel())

    def test_one_run_per_collection_with_a_due_folder(self, project, monkeypatch):
        self._llm(monkeypatch)
        queue.mark("other", ["A/B"], "org_2")
        started = []

        assert worker.sweep(lambda collection, organization: started.append((collection, organization)) or True) == 2

        assert sorted(started) == [("other", "org_2"), ("proj", ORG)]

    def test_a_collection_whose_run_is_live_counts_as_not_started(self, project, monkeypatch):
        self._llm(monkeypatch)

        assert worker.sweep(lambda collection, organization: False) == 0
        assert _paths() != []

    def test_nothing_due_starts_nothing(self, agent_db, monkeypatch):
        self._llm(monkeypatch)
        monkeypatch.setattr(queue, "QUIET_SECONDS", 600)
        queue.mark("proj", ["A"], ORG)

        assert worker.sweep(lambda collection, organization: pytest.fail("nothing is due")) == 0

    def test_the_organization_the_builder_learned_names_a_row_without_one(self, agent_db, quiet, monkeypatch):
        self._llm(monkeypatch)
        queue.mark("proj", ["A"], None)
        started = []

        worker.sweep(lambda collection, organization: started.append((collection, organization)) or True)

        assert started == [("proj", ORG)]

    def test_a_collection_nobody_can_name_an_organization_for_is_dropped(self, agent_db, quiet, monkeypatch):
        self._llm(monkeypatch)
        queue.mark("unknown", ["A"], None)

        assert worker.sweep(lambda collection, organization: pytest.fail("no organization")) == 0
        assert queue.queued("unknown") == []

    def test_no_summary_model_starts_nothing(self, project, monkeypatch):
        monkeypatch.setattr(worker, "summary_llm", lambda: None)

        assert worker.sweep(lambda collection, organization: pytest.fail("no model")) == 0

    def test_a_run_that_failed_for_good_makes_its_folders_wait_again(self, project, monkeypatch):
        assert worker.give_up_run("proj") == {"deferred": 3, "dropped": 0}
        monkeypatch.setattr(queue, "QUIET_SECONDS", 600)

        assert queue.due("proj") == []
        assert _paths() == ["Gutachten", "Gutachten/Behörde", "Pläne"]

    def test_a_build_that_dies_on_every_attempt_is_not_tried_for_ever(self, project, caplog):
        rounds = [worker.give_up_run("proj") for _round in range(queue.GIVE_UP_ROUNDS)]

        assert rounds[-1] == {"deferred": 0, "dropped": 3}
        assert _paths() == []
        (logged,) = [record.getMessage() for record in caplog.records if record.name == worker.__name__]
        assert "3 folder(s) of proj left the dirty set" in logged and "Behörde" not in logged
        assert worker.reconcile_collection("proj", ORG) == 2


class TestFreshnessScore:
    async def test_a_run_that_built_writes_the_share_on_its_generations_trace(self, project, monkeypatch):
        from agent.observability import langfuse_scores

        direct_trace.reset_tracer_provider()
        direct_trace.install_tracer_provider(None, env={}, exporter=InMemorySpanExporter())
        written = []
        monkeypatch.setattr(langfuse_scores, "emit_scores", lambda scores, **kw: written.append((list(scores), kw)))
        try:
            report = await _run(FakeModel(_abstracts))
        finally:
            direct_trace.reset_tracer_provider()

        (((score,), kwargs),) = written
        assert (score.name, score.value) == ("folder-card-fresh", 1.0)
        assert kwargs["trace_id"] == report.trace_id and report.trace_id


class TestReconcile:
    async def test_a_card_whose_inputs_moved_on_is_marked_and_a_missing_card_too(self, project):
        await _run(FakeModel(_abstracts))
        project.cards[("proj", "Gutachten")]["input_hash"] = "outdated"
        project.cards.pop(("proj", "Gutachten/Behörde"))

        marked = worker.reconcile_collection("proj", ORG)

        assert marked == 2
        assert _paths() == ["Gutachten", "Gutachten/Behörde"]
        assert queue.collections_due_for_reconcile(worker.RECONCILE_EVERY_SECONDS) == []


class TestAFailedRead:
    @pytest.fixture
    def unreadable(self, monkeypatch):
        from agent.knowledge.document_metadata_store import DocumentMetadataStore

        def _down(*_args):
            raise RuntimeError("database is down")

        return lambda: monkeypatch.setattr(DocumentMetadataStore, "_row_to_document", _down)

    async def test_a_build_deletes_no_card(self, project, unreadable):
        await _run(FakeModel(_abstracts))
        cards = dict(project.cards)
        queue.mark("proj", ["Gutachten"], ORG)
        unreadable()

        with pytest.raises(RuntimeError, match="database is down"):
            await _run(FakeModel(_abstracts))

        assert cards and project.cards == cards
        assert "Gutachten" in _paths()

    async def test_a_reconcile_marks_no_folder_for_deletion(self, project, unreadable):
        await _run(FakeModel(_abstracts))
        unreadable()

        with pytest.raises(RuntimeError, match="database is down"):
            worker.reconcile_collection("proj", ORG)

        assert _paths() == []


def _dropped(project) -> set[str]:
    return {path for op, _collection, path, _detail in project.points if op == "delete"}


class TestTheQdrantPoint:
    async def test_every_card_the_bff_accepted_gets_its_point_with_the_written_card(self, project):
        await _run(FakeModel(_abstracts))

        written = {(collection, path): card for op, collection, path, card in project.points if op == "put"}
        assert set(written) == {("proj", put["folder_path"]) for put in project.puts}
        assert (
            written[("proj", "Gutachten/Behörde")]["abstract"]
            == project.cards[("proj", "Gutachten/Behörde")]["abstract"]
        )

    async def test_a_card_the_bff_refused_gets_no_point(self, project):
        project.folders.discard(("proj", "Gutachten/Behörde"))

        await _run(FakeModel(_abstracts))

        assert ("proj", "Gutachten/Behörde") not in {(c, p) for _op, c, p, _d in project.points}

    async def test_a_folder_that_left_the_collection_loses_its_point_and_those_below_it(self, project):
        await _run(FakeModel(_abstracts))
        project.folders -= {("proj", "Gutachten"), ("proj", "Gutachten/Behörde")}
        queue.mark("proj", ["Gutachten"], ORG)

        await _run(FakeModel(_abstracts))

        assert _dropped(project) == {"Gutachten", "Gutachten/Behörde"}
        assert queue.carded_folders("proj") == set()

    async def test_the_nightly_reconcile_drops_a_point_no_run_dropped(self, project):
        await _run(FakeModel(_abstracts))
        project.folders.discard(("proj", "Gutachten/Behörde"))

        worker.reconcile_collection("proj", ORG)

        assert _dropped(project) == {"Gutachten/Behörde"}

    async def test_a_point_that_could_not_be_dropped_is_tried_again(self, project, monkeypatch):
        await _run(FakeModel(_abstracts))
        project.folders.discard(("proj", "Gutachten/Behörde"))
        with monkeypatch.context() as down:
            down.setattr(worker, "_drop_point", lambda collection, path: False)
            worker.reconcile_collection("proj", ORG)

        worker.reconcile_collection("proj", ORG)

        assert _dropped(project) == {"Gutachten/Behörde"}

    async def test_a_renamed_folder_takes_its_point_along_without_a_model_call(self, project):
        await _run(FakeModel(_abstracts))
        project.rename("proj", "Gutachten/Behörde", "Gutachten/Baubehörde")
        _refile(DECISIONS, "Gutachten/Baubehörde")
        queue.drop("proj", "Gutachten")
        model = FakeModel(_abstracts)

        await _run(model)

        assert model.calls == []
        assert _dropped(project) == {"Gutachten/Behörde"}
        assert project.points[-1][:3] == ("put", "proj", "Gutachten/Baubehörde")

    async def test_a_folder_renamed_in_case_only_keeps_the_point_both_names_share(self, project):
        await _run(FakeModel(_abstracts))
        project.rename("proj", "Gutachten/Behörde", "Gutachten/BEHÖRDE")
        _refile(DECISIONS, "Gutachten/BEHÖRDE")
        queue.drop("proj", "Gutachten")

        await _run(FakeModel(_abstracts))

        assert _dropped(project) == set()
        assert project.points[-1][:3] == ("put", "proj", "Gutachten/BEHÖRDE")

    def test_a_point_that_cannot_be_written_never_fails_the_card(self, monkeypatch, caplog):
        from agent.knowledge import factory as knowledge_factory

        def broken():
            raise RuntimeError("no embedder")

        monkeypatch.setattr(knowledge_factory, "get_active_retriever", broken)

        worker._publish_point("proj_1", {"folder_path": "Gutachten", "abstract": "Ein Ordner.", "key_facts": []})

        assert "no Qdrant point for Gutachten" in caplog.text
