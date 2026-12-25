from types import SimpleNamespace
from unittest.mock import MagicMock

from agent.cards.surface_briefing import _BRIEF_SNIPPET_MAX
from agent.cards.surface_briefing import _briefing_for_agent
from agent.cards.surface_documents import _CHUNK_TOP_K
from agent.cards.surface_documents import SurfaceDocumentsConfig
from agent.cards.surface_documents import surface_documents
from agent.cards.surface_ranking import MAX_SURFACED_FILES
from agent.cards.surface_ranking import MIN_SURFACE_SCORE
from agent.cards.surface_ranking import _aggregate_surfaced
from agent.cards.surface_targets import _filename_mentioned_in_query
from agent.cards.surface_targets import _match_known_filename
from agent.cards.surface_targets import _source_for_collection
from agent.cards.surface_targets import _source_for_target
from agent.cards.surface_targets import _target_collections


def _chunk(file_name, score, content="passage", page=1):
    return SimpleNamespace(file_name=file_name, score=score, content=content, page_number=page)


class TestSourceForCollection:
    def test_project_and_office_shelf_and_base(self):
        assert _source_for_collection("proj_abc") == "project"
        assert _source_for_collection("archiv_org1") == "office"
        assert _source_for_collection("base_corpus") is None
        assert _source_for_collection("s_conversation") is None

    def test_signed_shelf_map_does_not_fall_back_to_prefix(self):
        signed = {"custom_project_store": "project"}
        assert _source_for_target("custom_project_store", signed) == "project"
        assert _source_for_target("proj_abc", signed) is None

    def test_names_only_scope_still_uses_the_legacy_prefix(self):
        assert _source_for_target("proj_abc", {}) == "project"
        assert _source_for_target("custom_project_store", {}) is None


class TestTargetCollections:
    def test_keeps_only_project_and_office_shelf_dedup_order(self):
        scope = ["base_corpus", "proj_a", "archiv_o", "proj_a", "s_x"]
        assert _target_collections(scope) == ["proj_a", "archiv_o"]

    def test_a_restricted_folders_collection_is_never_listed(self):
        from agent.common.source_kinds import Shelf
        from agent.knowledge.scoping import ScopedCollection

        scope = ["proj_a", "proj_a_r0123456789ab", "archiv_o"]
        assert _target_collections(scope) == ["proj_a", "archiv_o"]
        scoped = [ScopedCollection("proj_a", Shelf.PROJECT), ScopedCollection("proj_a_r0123456789ab", Shelf.PROJECT)]
        assert _target_collections(None, scoped=scoped) == ["proj_a"]

    def test_scoped_entries_use_the_stated_shelf_not_the_name(self):
        from agent.common.source_kinds import Shelf
        from agent.knowledge.scoping import ScopedCollection

        scoped = [
            ScopedCollection("custom_project_store", Shelf.PROJECT),
            ScopedCollection("custom_office_store", Shelf.OFFICE_SHELF),
            ScopedCollection("base_corpus", Shelf.BASE),
        ]
        assert _target_collections([], shelf="office_shelf", scoped=scoped) == ["custom_office_store"]
        assert _target_collections([], shelf="project", scoped=scoped) == ["custom_project_store"]
        assert _target_collections([], scoped=scoped) == ["custom_project_store", "custom_office_store"]


class TestNameResolution:
    def test_exact_and_casefold(self):
        known = ["Brandschutzplan_EG.pdf", "Schnitt.pdf"]
        assert _match_known_filename("Brandschutzplan_EG.pdf", known) == "Brandschutzplan_EG.pdf"
        assert _match_known_filename("brandschutzplan_eg.pdf", known) == "Brandschutzplan_EG.pdf"

    def test_query_that_names_a_file_is_that_file(self):
        known = ["Brandschutzplan_EG.pdf", "Schnitt.pdf"]
        assert _filename_mentioned_in_query("Was steht in Brandschutzplan_EG.pdf", known) == "Brandschutzplan_EG.pdf"
        assert _filename_mentioned_in_query("Fluchtwege allgemein", known) is None


class TestAggregateSurfaced:
    def test_mode_one_is_the_winner_only(self):
        hits = [
            (_chunk("a.pdf", 0.9, "best a", page=3), "project"),
            (_chunk("b.pdf", 0.88, "almost"), "project"),
            (_chunk("c.pdf", 0.5, "weak"), "office"),
        ]
        out = _aggregate_surfaced(hits, MAX_SURFACED_FILES, mode="one")
        assert [d["file_name"] for d in out] == ["a.pdf"]
        assert out[0]["snippet"] == "best a"

    def test_mode_many_keeps_close_matches_drops_the_tail(self):
        hits = [
            (_chunk("a.pdf", 0.90), "project"),
            (_chunk("b.pdf", 0.86), "project"),
            (_chunk("c.pdf", 0.50), "project"),
        ]
        out = _aggregate_surfaced(hits, 12, mode="many")
        assert [d["file_name"] for d in out] == ["a.pdf", "b.pdf"]

    def test_mode_many_collapses_when_the_winner_is_clear(self):
        hits = [
            (_chunk("citationhealth.light.png", 0.88), "project"),
            (_chunk("image.png", 0.61), "project"),
            (_chunk("Haus.ifc", 0.60), "project"),
        ]
        out = _aggregate_surfaced(hits, 12, mode="many")
        assert [d["file_name"] for d in out] == ["citationhealth.light.png"]

    def test_mode_many_does_not_mix_images_with_ifc(self):
        hits = [
            (_chunk("citationhealth.light.png", 0.80), "project"),
            (_chunk("Haus.ifc", 0.79), "project"),
            (_chunk("Duplex.ifc", 0.78), "project"),
        ]
        out = _aggregate_surfaced(hits, 12, mode="many")
        assert [d["file_name"] for d in out] == ["citationhealth.light.png"]

    def test_query_hint_keeps_only_that_kind(self):
        hits = [
            (_chunk("citationhealth.light.png", 0.70), "project"),
            (_chunk("Brandschutz.pdf", 0.85), "project"),
            (_chunk("Haus.ifc", 0.84), "project"),
        ]
        out = _aggregate_surfaced(hits, 12, mode="many", query="citation health screenshot")
        assert [d["file_name"] for d in out] == ["citationhealth.light.png"]

    def test_mode_many_is_capped_at_the_stated_number_of_files(self):
        hits = [(_chunk(f"f{i}.pdf", 0.90 - i * 0.005), "project") for i in range(20)]
        assert len(_aggregate_surfaced(hits, MAX_SURFACED_FILES, mode="many")) == MAX_SURFACED_FILES
        assert len(_aggregate_surfaced(hits, 4, mode="many")) == 4

    def test_drops_weak_matches_below_quality_floor(self):
        hits = [
            (_chunk("strong.pdf", MIN_SURFACE_SCORE + 0.1), "project"),
            (_chunk("weak.pdf", MIN_SURFACE_SCORE - 0.1), "project"),
        ]
        out = _aggregate_surfaced(hits, MAX_SURFACED_FILES, mode="many")
        assert [d["file_name"] for d in out] == ["strong.pdf"]


class TestPlatformCounts:
    def _make_env(self, monkeypatch, names=("plan.pdf", "schnitt.pdf", "ansicht.pdf")):
        import agent.cards.surface_documents as surface_module

        chunks = [_chunk(name, 0.9 - i * 0.02, content=name) for i, name in enumerate(names)]
        retriever = SimpleNamespace(calls=[], chunks=chunks)

        async def retrieve(query, collection_name, top_k, filters):
            retriever.calls.append({"collection": collection_name, "top_k": top_k})
            return SimpleNamespace(chunks=retriever.chunks)

        retriever.retrieve = retrieve
        registry = SimpleNamespace(add=MagicMock())

        async def fake_meta(_collections, _scoped):
            return {name: {"summary": name, "tags": []} for name in names}

        monkeypatch.setattr("agent.knowledge.scoping.get_collection_scope_from_context", lambda: ["proj_test"])
        monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: retriever)
        monkeypatch.setattr("agent.cards.registry.get_card_registry", lambda: registry)
        monkeypatch.setattr(surface_module, "_fetch_document_metadata", fake_meta)
        return retriever, registry

    async def test_default_mode_opens_one_file(self, monkeypatch):
        retriever, registry = self._make_env(monkeypatch)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(info.input_schema(query="Lageplan"))

        card = registry.add.call_args.args[0]
        assert card["type"] == "document_grid"
        assert [doc["file_name"] for doc in card["documents"]] == ["plan.pdf"]
        assert 'Opened "plan.pdf"' in output

    async def test_a_surfaced_file_is_filed_under_the_turns_round(self, monkeypatch):
        from agent.common import turn_status

        self._make_env(monkeypatch)
        token = turn_status.begin_lane_capture()
        try:
            async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
                await info.single_fn(info.input_schema(query="Lageplan"))
            hits = turn_status.get_lane_captures()
        finally:
            turn_status.end_lane_capture(token)

        assert [(hit["name"], hit.get("shelf")) for hit in hits] == [("plan.pdf", "project")]

    async def test_filename_skips_ambiguity(self, monkeypatch):
        _retriever, registry = self._make_env(monkeypatch)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            await info.single_fn(info.input_schema(filename="schnitt.pdf"))

        card = registry.add.call_args.args[0]
        assert card["type"] == "document_grid"
        assert [doc["file_name"] for doc in card["documents"]] == ["schnitt.pdf"]

    async def test_mode_many_returns_close_set(self, monkeypatch):
        _retriever, registry = self._make_env(monkeypatch)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(info.input_schema(query="Pläne", mode="many"))

        card = registry.add.call_args.args[0]
        assert card["type"] == "document_grid"
        names = [doc["file_name"] for doc in card["documents"]]
        assert names[0] == "plan.pdf"
        assert 1 <= len(names) <= MAX_SURFACED_FILES
        assert "close matches" in output or 'Opened "' in output

    async def test_platform_override_reaches_retriever(self, monkeypatch):
        def fake_get(key, fallback):
            return {"surface.chunk_top_k": 6, "surface.max_files": 1}[key]

        monkeypatch.setattr("agent.common.retrieval_settings.get_retrieval_setting", fake_get)
        retriever, registry = self._make_env(monkeypatch)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            await info.single_fn(info.input_schema(query="Lageplan", mode="many"))

        assert retriever.calls == [{"collection": "proj_test", "top_k": 6}]
        card = registry.add.call_args.args[0]
        assert card["type"] == "document_grid"
        assert len(card["documents"]) == 1

    async def test_bff_outage_falls_back_to_constants(self, monkeypatch):
        from agent.common import retrieval_settings

        def boom():
            raise RuntimeError("BFF unreachable")

        monkeypatch.setattr(retrieval_settings, "_fetch_settings", boom)
        retrieval_settings.reset_retrieval_settings_cache()
        retriever, _registry = self._make_env(monkeypatch)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            await info.single_fn(info.input_schema(query="Lageplan"))

        assert retriever.calls == [{"collection": "proj_test", "top_k": _CHUNK_TOP_K}]
        retrieval_settings.reset_retrieval_settings_cache()

    async def test_unknown_filename_steers_to_inventory(self, monkeypatch):
        _retriever, registry = self._make_env(monkeypatch)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(info.input_schema(filename="nicht-da.pdf"))

        registry.add.assert_not_called()
        assert "inventory" in output.lower()
        assert "nicht-da.pdf" in output

    async def test_empty_search_steers_to_narrower_query(self, monkeypatch):
        retriever, registry = self._make_env(monkeypatch)

        async def retrieve(query, collection_name, top_k, filters):
            retriever.calls.append({"collection": collection_name, "top_k": top_k})
            return SimpleNamespace(chunks=[])

        retriever.retrieve = retrieve

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(info.input_schema(query="xyz-no-match"))

        registry.add.assert_not_called()
        assert "narrower" in output
        assert "inventory" in output.lower()

    async def test_a_search_that_did_not_answer_is_not_reported_as_no_match(self, monkeypatch):
        retriever, registry = self._make_env(monkeypatch)

        async def retrieve(query, collection_name, top_k, filters):
            return SimpleNamespace(chunks=[], success=False, error_message="Retrieval failed: unreachable")

        retriever.retrieve = retrieve

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(info.input_schema(query="Brandschutzkonzept"))

        registry.add.assert_not_called()
        assert "did not answer" in output
        assert "No project or" not in output

    async def test_a_named_office_file_the_search_did_not_return_stays_an_office_file(self, monkeypatch):
        registry = SimpleNamespace(add=MagicMock())
        monkeypatch.setattr("agent.knowledge.scoping.get_collection_scope_from_context", lambda: ["proj_a", "archiv_o"])
        monkeypatch.setattr(
            "agent.knowledge.factory.get_active_retriever",
            lambda: SimpleNamespace(retrieve=_no_hits),
        )
        monkeypatch.setattr("agent.cards.registry.get_card_registry", lambda: registry)

        async def listed(collection):
            names = ["Bürostandard.dwg"] if collection == "archiv_o" else ["Schnitt.pdf"]
            return [SimpleNamespace(file_name=name) for name in names]

        monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", listed)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            await info.single_fn(info.input_schema(filename="Bürostandard.dwg"))

        assert [doc["source"] for doc in registry.add.call_args.args[0]["documents"]] == ["office"]


async def _no_hits(query, collection_name, top_k, filters):
    return SimpleNamespace(chunks=[])


class TestBriefingNamesTheFolder:
    def test_one_file_states_its_folder_beside_the_shelf(self):
        text = _briefing_for_agent(
            "Fluchtwege",
            [
                {
                    "file_name": "Brandschutzplan_EG.pdf",
                    "source": "project",
                    "summary": "Brandschutzplan Erdgeschoss",
                    "snippet": "Fluchtwege freihalten",
                    "page": 3,
                    "_folder_path": "Brandschutz/Fluchtwege",
                }
            ],
            "one",
        )
        assert 'Opened "Brandschutzplan_EG.pdf" (Projekt, Ordner Brandschutz/Fluchtwege)' in text

    def test_a_file_at_the_root_still_reads_as_before(self):
        text = _briefing_for_agent(
            "Fluchtwege",
            [
                {
                    "file_name": "Brandschutzplan_EG.pdf",
                    "source": "project",
                    "summary": "Brandschutzplan Erdgeschoss",
                    "snippet": "Fluchtwege freihalten",
                    "page": 3,
                }
            ],
            "one",
        )
        assert 'Opened "Brandschutzplan_EG.pdf" (Projekt)' in text
        assert "Ordner" not in text

    def test_a_browse_choice_states_each_file_folder(self):
        text = _briefing_for_agent(
            "Pläne",
            [
                {"file_name": "a.pdf", "source": "project", "summary": "Lageplan EG", "_folder_path": "Brandschutz"},
                {"file_name": "b.pdf", "source": "office", "summary": "Schnitt AA"},
            ],
            "many",
        )
        assert '- "a.pdf" (Projekt, Ordner Brandschutz)' in text
        assert '- "b.pdf" (Bürobibliothek)' in text


class TestBriefing:
    def test_one_file_is_four_to_six_lines_and_clips_snippet(self):
        text = _briefing_for_agent(
            "Fluchtwege",
            [
                {
                    "file_name": "Brandschutzplan_EG.pdf",
                    "source": "project",
                    "summary": "Brandschutzplan Erdgeschoss",
                    "snippet": "x" * 400,
                    "page": 3,
                    "_tags": ["brand", "flucht"],
                }
            ],
            "one",
        )
        lines = [ln for ln in text.splitlines() if ln.strip()]
        assert 4 <= len(lines) <= 6
        assert 'Opened "Brandschutzplan_EG.pdf" (Projekt)' in text
        assert "Brandschutzplan Erdgeschoss" in text
        assert "x" * 200 not in text
        assert len(next(ln for ln in lines if ln.startswith("S."))) <= _BRIEF_SNIPPET_MAX + 20

    def test_many_is_one_line_per_file_without_snippets(self):
        text = _briefing_for_agent(
            "Pläne",
            [
                {
                    "file_name": "a.pdf",
                    "source": "project",
                    "summary": "Lageplan EG",
                    "snippet": "long " * 80,
                },
                {
                    "file_name": "b.pdf",
                    "source": "office",
                    "summary": "Schnitt AA",
                    "snippet": "long " * 80,
                },
            ],
            "many",
        )
        lines = [ln for ln in text.splitlines() if ln.strip()]
        assert lines[0].startswith("Offered 2 close matches")
        file_lines = [ln for ln in lines if ".pdf" in ln]
        assert len(file_lines) == 2
        assert all(ln.startswith("- ") for ln in file_lines)
        assert "long long" not in text


class TestBrowseThroughWorkspaceSearch:
    PROJECT_ID = "0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11"

    @staticmethod
    def _hit(filename, shelf, page=None, text=None):
        passage = {"text": text, "page": page} if text else None
        return {"kind": "document", "id": filename, "filename": filename, "shelf": shelf, "passage": passage}

    @staticmethod
    def _answer(hits, total=None, similar=None):
        section = {"hits": hits, "total": len(hits) if total is None else total}
        if similar is not None:
            section["similar"] = similar
        return {"sections": {"document": section}}

    def _make_env(self, monkeypatch, answers):
        import agent.cards.surface_documents as surface_module
        from agent.common.source_kinds import Shelf

        calls = []

        async def read_operation(name, input):  # noqa: A002 - the server's argument name
            calls.append((name, input))
            return answers(input)

        retriever = SimpleNamespace(calls=[])

        async def retrieve(query, collection_name, top_k, filters):
            retriever.calls.append(collection_name)
            return SimpleNamespace(chunks=[_chunk("vektor.pdf", 0.9)])

        retriever.retrieve = retrieve
        registry = SimpleNamespace(add=MagicMock())

        async def fake_meta(_collections, _scoped):
            return {}

        scoped = [
            SimpleNamespace(collection="proj_test", shelf=Shelf.PROJECT),
            SimpleNamespace(collection="archiv_o", shelf=Shelf.OFFICE_SHELF),
        ]
        monkeypatch.setattr("agent.knowledge.scoping.get_scoped_collections_from_context", lambda: scoped)
        monkeypatch.setattr("agent.knowledge.scoping.get_collection_scope_from_context", lambda: None)
        monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: retriever)
        monkeypatch.setattr("agent.cards.registry.get_card_registry", lambda: registry)
        monkeypatch.setattr("agent.project_context.get_project_id_from_context", lambda: self.PROJECT_ID)
        monkeypatch.setattr("agent.tools.workspace.register.read_operation", read_operation)
        monkeypatch.setattr(surface_module, "_fetch_document_metadata", fake_meta)
        return calls, retriever, registry

    async def test_a_browse_of_both_shelves_asks_each_and_links_the_office_search(self, monkeypatch):
        def answers(scope):
            if scope.get("scope") == "project":
                return self._answer(
                    [
                        self._hit("Grundriss EG.pdf", "project", 2, "Grundriss Erdgeschoss"),
                        self._hit("Grundriss OG.pdf", "project"),
                    ],
                    total=7,
                )
            return self._answer([self._hit("Grundriss Referenz.pdf", "office_shelf")])

        calls, retriever, registry = self._make_env(monkeypatch, answers)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(info.input_schema(query="Grundriss", mode="many"))

        assert [name for name, _ in calls] == ["workspace-search", "workspace-search"]
        assert [{key: call[key] for key in ("scope", "projectId") if key in call} for _, call in calls] == [
            {"scope": "project", "projectId": self.PROJECT_ID},
            {"scope": "office_shelf"},
        ]
        body = calls[0][1]
        assert (body["query"], body["kinds"], body["facets"]) == ("Grundriss", ["document"], False)
        assert retriever.calls == []

        card = registry.add.call_args.args[0]
        assert [(doc["file_name"], doc["source"]) for doc in card["documents"]] == [
            ("Grundriss EG.pdf", "project"),
            ("Grundriss Referenz.pdf", "office"),
            ("Grundriss OG.pdf", "project"),
        ]
        assert card["documents"][0]["page"] == 2
        assert card["documents"][0]["snippet"] == "Grundriss Erdgeschoss"
        assert card["search"] == {"text": "Grundriss", "scope": "office"}
        assert "finds 8 document(s)" in output

    async def test_the_count_leaves_out_the_hits_only_near_in_meaning_and_names_them_apart(self, monkeypatch):
        self._make_env(
            monkeypatch,
            lambda scope: self._answer([self._hit("Brandschutzkonzept.pdf", "office_shelf")], total=12, similar=9),
        )

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(
                info.input_schema(query="Brandschutzkonzept", mode="many", shelf="office_shelf")
            )

        assert "finds 3 document(s) for 'Brandschutzkonzept', and 9 more only near in meaning" in output

    async def test_a_browse_of_one_shelf_links_that_shelf(self, monkeypatch):
        calls, _retriever, registry = self._make_env(
            monkeypatch, lambda scope: self._answer([self._hit("Statik.pdf", "office_shelf")])
        )

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            await info.single_fn(info.input_schema(query="Statik", mode="many", shelf="office_shelf"))

        assert [{key: call[key] for key in ("scope", "projectId") if key in call} for _, call in calls] == [
            {"scope": "office_shelf"}
        ]
        assert registry.add.call_args.args[0]["search"] == {"text": "Statik", "scope": "office_shelf"}

    async def test_without_an_answer_the_browse_reads_the_corpora_and_links_nothing(self, monkeypatch):
        _calls, retriever, registry = self._make_env(monkeypatch, lambda scope: None)

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            output = await info.single_fn(info.input_schema(query="Plan", mode="many"))

        assert retriever.calls
        card = registry.add.call_args.args[0]
        assert [doc["file_name"] for doc in card["documents"]] == ["vektor.pdf"]
        assert "search" not in card
        assert "workspace search" not in output

    async def test_opening_one_file_does_not_search_the_workspace(self, monkeypatch):
        calls, retriever, _registry = self._make_env(monkeypatch, lambda scope: self._answer([]))

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            await info.single_fn(info.input_schema(query="Plan"))

        assert calls == []
        assert retriever.calls

    async def test_a_browse_keeps_one_kind(self, monkeypatch):
        hits = [self._hit("foto.jpg", "project"), self._hit("modell.ifc", "project"), self._hit("bild.png", "project")]
        _calls, _retriever, registry = self._make_env(
            monkeypatch,
            lambda scope: self._answer(hits) if scope.get("scope") == "project" else self._answer([]),
        )

        async with surface_documents(SurfaceDocumentsConfig(), MagicMock()) as info:
            await info.single_fn(info.input_schema(query="Fotos", mode="many"))

        assert [doc["file_name"] for doc in registry.add.call_args.args[0]["documents"]] == ["foto.jpg", "bild.png"]
