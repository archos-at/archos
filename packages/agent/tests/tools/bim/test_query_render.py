from __future__ import annotations

from agent.tools.bim.query_render import _element_link
from agent.tools.bim.query_render import render_query as _render


class TestRender:
    def test_a_resolved_query_files_the_model_it_read_under_the_turns_round(self):
        from agent.common import turn_status

        token = turn_status.begin_lane_capture()
        try:
            _render(
                {
                    "resolved": True,
                    "op": "overview",
                    "model": {"filename": "haus-a.ifc"},
                    "summary": "120 Bauteile auf 3 Geschoßen.",
                    "overview": {"storeys": [{"name": "EG", "elementCount": 40}], "typeCounts": {"IfcWall": 12}},
                }
            )
            _render({"resolved": False, "message": "Kein Modell hinterlegt."})
            hits = turn_status.get_lane_captures()
        finally:
            turn_status.end_lane_capture(token)

        assert [(hit["name"], hit.get("detail")) for hit in hits] == [("haus-a.ifc", "overview")]

    def test_an_unresolved_result_reports_the_reason_and_the_choices(self):
        rendered = _render(
            {
                "resolved": False,
                "reason": "ambiguous",
                "message": "Mehrere Modelle.",
                "models": [
                    {"filename": "haus-a.ifc", "status": "ready", "elements": 120},
                    {"filename": "haus-b.ifc", "status": "ready", "elements": 90},
                ],
            }
        )
        assert "Mehrere Modelle." in rendered
        assert "haus-a.ifc (ready, 120 elements)" in rendered

    def test_a_project_without_its_own_model_is_told_so_before_the_shelf_is_listed(self):
        rendered = _render(
            {
                "resolved": False,
                "reason": "no_own_model",
                "message": "Dieses Projekt hat kein eigenes IFC-Modell.",
                "models": [{"filename": "Castle.ifc", "status": "ready", "elements": 120, "shelf": "office"}],
            }
        )
        assert "NO IFC model of its own" in rendered
        assert "Castle.ifc (ready, 120 elements, office shelf, not the project's)" in rendered
        assert "never present it as this project's building" in rendered

    def test_an_answer_from_a_shelf_model_opens_with_a_notice(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "overview",
                "model": {"filename": "Castle.ifc"},
                "summary": "6 storeys",
                "selection": {"shelf": "office", "projectId": None, "projectHasOwnModel": False},
            }
        )
        first = rendered.splitlines()[0]
        assert first.startswith("NOTICE: this is an office-shelf model")
        assert "no IFC model of its own" in first

    def test_an_answer_from_the_projects_own_model_has_no_notice(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "overview",
                "model": {"filename": "Haus.ifc"},
                "summary": "3 storeys",
                "selection": {"shelf": "project", "projectId": "p", "projectHasOwnModel": True},
            }
        )
        assert "NOTICE" not in rendered


class TestTheFiveWaysAModelIsNotResolved:
    NO_MODELS = {
        "resolved": False,
        "reason": "no_models",
        "message": "Für dieses Projekt ist kein IFC-Modell hinterlegt.",
        "models": [],
    }

    EXTRACTION_FAILED = {
        "resolved": False,
        "reason": "extraction_failed",
        "message": "Dieses IFC-Modell konnte nicht gelesen werden.",
        "models": [{"filename": "haus-a.ifc", "status": "failed", "elements": 0}],
    }

    NOT_READY = {
        "resolved": False,
        "reason": "not_ready",
        "message": "Dieses IFC-Modell wird derzeit verarbeitet. Es steht noch nicht zur Abfrage bereit.",
        "models": [{"filename": "haus-a.ifc", "status": "extracting", "elements": 0}],
    }

    AMBIGUOUS = {
        "resolved": False,
        "reason": "ambiguous",
        "message": "Mehrere Modelle.",
        "models": [{"filename": "haus-a.ifc", "status": "ready", "elements": 120}],
    }

    NO_MATCH = {
        "resolved": False,
        "reason": "no_match",
        "message": "Kein Modell mit dem Namen „haus-c“ gefunden.",
        "models": [{"filename": "haus-a.ifc", "status": "ready", "elements": 120}],
    }

    def test_no_models_says_the_call_is_the_answer(self):
        rendered = _render(self.NO_MODELS)

        assert "Für dieses Projekt ist kein IFC-Modell hinterlegt." in rendered
        assert "This one call is the answer" in rendered
        assert "without any claim about the building" in rendered
        assert "returns this same result" in rendered

    def test_extraction_failed_says_the_same_and_still_names_the_model(self):
        rendered = _render(self.EXTRACTION_FAILED)

        assert "haus-a.ifc (failed, 0 elements)" in rendered
        assert "This one call is the answer" in rendered

    def test_not_ready_closes_the_turn_and_still_names_the_model(self):
        rendered = _render(self.NOT_READY)

        assert "haus-a.ifc (extracting, 0 elements)" in rendered
        assert "not yet queryable" in rendered
        assert "This one call is the answer for this turn" in rendered
        assert "not ready to be queried yet" in rendered
        assert "without any claim about the building" in rendered

    def test_not_ready_also_covers_the_model_whose_extraction_failed(self):
        failed = {
            **self.NOT_READY,
            "message": "Dieses IFC-Modell konnte nicht gelesen werden.",
            "models": [{"filename": "haus-a.ifc", "status": "failed", "elements": 0}],
        }
        rendered = _render(failed)

        assert "Dieses IFC-Modell konnte nicht gelesen werden." in rendered
        assert "not ready to be queried yet" in rendered

    def test_not_ready_is_not_told_that_no_model_is_stored(self):
        from agent.tools.bim.failures import NO_MODEL_TEXT

        assert NO_MODEL_TEXT not in _render(self.NOT_READY)

    def test_ambiguous_keeps_the_alternatives_and_invites_the_retry(self):
        rendered = _render(self.AMBIGUOUS)

        assert "Available models: haus-a.ifc (ready, 120 elements)." in rendered
        assert "This one call is the answer" not in rendered

    def test_no_match_keeps_the_alternatives_and_invites_the_retry(self):
        rendered = _render(self.NO_MATCH)

        assert "Available models: haus-a.ifc (ready, 120 elements)." in rendered
        assert "This one call is the answer" not in rendered

    def test_the_do_not_retry_wording_has_one_source(self):
        from agent.tools.bim.failures import NO_MODEL_TEXT

        assert NO_MODEL_TEXT in _render(self.NO_MODELS)

    def test_the_summary_line_is_the_answer(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "aggregate",
                "model": {"filename": "haus-a.ifc"},
                "summary": "Erdgeschoss: 44.5 (2), Obergeschoss: 24.5 (2).",
                "groups": [],
            }
        )
        assert "Model: haus-a.ifc" in rendered
        assert "Erdgeschoss: 44.5 (2)" in rendered

    def test_overview_adds_storeys_and_types_the_summary_cannot_carry(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "overview",
                "model": {"filename": "haus-a.ifc"},
                "summary": "Modell „Haus A“ (IFC4), 19 Bauteile.",
                "overview": {
                    "storeys": [{"name": "Erdgeschoss", "elementCount": 12}],
                    "typeCounts": {"IfcWall": 5, "IfcSpace": 4},
                },
            }
        )
        assert "Storeys: Erdgeschoss (12 elements)" in rendered
        assert "Element types: IfcWall (5), IfcSpace (4)" in rendered

    def test_element_lists_carry_the_global_id_the_viewer_highlights_by(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "elements",
                "model": {"filename": "haus-a.ifc"},
                "summary": "1 Bauteil erfüllt die Abfrage.",
                "elements": [
                    {
                        "ifcType": "IfcWall",
                        "name": "Aussenwand Nord",
                        "storeyName": "Erdgeschoss",
                        "globalId": "0TestFixtureWall0001",
                    }
                ],
            }
        )
        assert "IfcWall „Aussenwand Nord“ · Erdgeschoss · GlobalId 0TestFixtureWall0001" in rendered

    def test_a_partial_whole_model_answer_is_not_advice_to_narrow_the_query(self):
        from agent.tools.bim.query_render import _truncation_note

        assert "only part of the model" in _truncation_note("schedule")
        assert "only part of the model" in _truncation_note("compliance")
        assert "only part of the model" in _truncation_note("takeoff")
        assert "narrow the query" in _truncation_note("elements")
        assert "narrow the query" in _truncation_note("aggregate")

    def test_a_truncated_result_says_so(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "elements",
                "model": {"filename": "haus-a.ifc"},
                "summary": "500 Bauteile erfüllen die Abfrage, davon 25 aufgelistet.",
                "elements": [],
                "truncated": True,
            }
        )
        assert "narrow the query or aggregate" in rendered

    def test_a_comparison_lists_added_removed_and_changed_with_deltas(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "compare",
                "model": {"filename": "haus-a-v3.ifc"},
                "summary": "Vergleich: 1 neu, 1 entfallen, 1 geändert, 40 unverändert.",
                "comparison": {
                    "added": [{"ifcType": "IfcDoor", "name": "Fluchttuer", "storeyName": "Erdgeschoss"}],
                    "removed": [{"ifcType": "IfcWall", "name": "Innenwand alt", "storeyName": "Erdgeschoss"}],
                    "changed": [
                        {
                            "ifcType": "IfcWall",
                            "name": "Aussenwand Nord",
                            "changes": [{"field": "Pset_WallCommon.FireRating", "before": "REI 90", "after": "REI 30"}],
                        }
                    ],
                },
            }
        )
        assert "+ IfcDoor „Fluchttuer“ · Erdgeschoss" in rendered
        assert "- IfcWall „Innenwand alt“ · Erdgeschoss" in rendered
        assert "Pset_WallCommon.FireRating: REI 90 → REI 30" in rendered

    def test_the_property_catalog_shows_real_values_with_counts(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "properties",
                "model": {"filename": "haus-a.ifc"},
                "summary": "2 Merkmale im Modell.",
                "properties": [
                    {
                        "set": "Pset_WallCommon",
                        "name": "FireRating",
                        "source": "property",
                        "values": [{"value": "REI 90", "elements": 3}],
                    },
                    {
                        "set": "Qto_SpaceBaseQuantities",
                        "name": "NetFloorArea",
                        "source": "quantity",
                        "values": [{"value": "32", "elements": 1}],
                    },
                ],
            }
        )
        assert "[property] Pset_WallCommon.FireRating: REI 90 (3×)" in rendered
        assert "[quantity] Qto_SpaceBaseQuantities.NetFloorArea" in rendered


class TestElementLinks:
    def test_the_path_matches_what_the_frontend_parses(self):
        assert _element_link("p1", "haus-a.ifc", "1kTvXnbbzCWw8lcMd1dR4o") == (
            "/app/projects/p1/model?model=haus-a.ifc&element=1kTvXnbbzCWw8lcMd1dR4o&hl=info%3A1kTvXnbbzCWw8lcMd1dR4o"
        )

    def test_a_space_in_the_file_name_is_encoded(self):
        assert "model=haus%20a.ifc" in _element_link("p1", "haus a.ifc", "g1")

    def test_a_failing_element_opens_red_rather_than_neutral(self):
        assert _element_link("p1", None, "g1", "fail") == "/app/projects/p1/model?element=g1&hl=fail%3Ag1"
        assert _element_link("p1", None, "g1", "warning").endswith("hl=warning%3Ag1")

    def test_an_unknown_status_falls_back_instead_of_reaching_the_url(self):
        assert _element_link("p1", None, "g1", "rot").endswith("hl=info%3Ag1")

    def test_an_element_list_carries_a_link_per_row(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "elements",
                "model": {"filename": "haus-a.ifc"},
                "summary": "1 Bauteil erfüllt die Abfrage.",
                "elements": [
                    {
                        "ifcType": "IfcWall",
                        "name": "Aussenwand Nord",
                        "storeyName": "Erdgeschoss",
                        "globalId": "0TestFixtureWall0001",
                    }
                ],
            },
            "p1",
        )
        assert "Link: /app/projects/p1/model?model=haus-a.ifc&element=0TestFixtureWall0001" in rendered

    def test_one_element_carries_its_own_link(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "element",
                "model": {"filename": "haus-a.ifc"},
                "summary": "IfcWall „Aussenwand Nord“.",
                "element": {
                    "globalId": "0TestFixtureWall0001",
                    "storeyName": "Erdgeschoss",
                    "materials": [],
                    "properties": {},
                    "quantities": {},
                },
            },
            "p1",
        )
        assert "Link: /app/projects/p1/model?model=haus-a.ifc&element=0TestFixtureWall0001" in rendered


class TestComplianceOperation:
    def test_the_shopping_list_reaches_the_model_as_actions(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "compliance",
                "model": {"filename": "haus-a.ifc"},
                "summary": "OIB 2 3 — Tragende Bauteile: 0 erfüllt, 0 nicht erfüllt, 34 nicht entscheidbar",
                "complianceShoppingList": [
                    {
                        "path": "Pset_WallCommon.FireRating",
                        "elements": 34,
                        "rules": ["oib2-fire-resistance-load-bearing"],
                    }
                ],
            },
            "p1",
        )
        assert "missing: Pset_WallCommon.FireRating on 34 elements" in rendered

    def test_a_failing_element_carries_its_reading_and_its_link(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "compliance",
                "model": {"filename": "haus-a.ifc"},
                "summary": "…",
                "compliance": [
                    {
                        "richtlinie": "OIB 4",
                        "failures": [
                            {
                                "globalId": "0TestFixtureDoor00001",
                                "name": "T-14",
                                "reading": "Breite 0.7 m — Schwellwert ≥ 0,80 m",
                            }
                        ],
                    }
                ],
            },
            "p1",
        )
        assert "Breite 0.7 m — Schwellwert ≥ 0,80 m" in rendered
        assert "element=0TestFixtureDoor00001" in rendered
        assert "hl=fail%3A0TestFixtureDoor00001" in rendered

    def test_a_rule_that_left_work_behind_prints_the_id_the_card_asks_for(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "compliance",
                "model": {"filename": "haus-a.ifc"},
                "summary": "…",
                "compliance": [
                    {
                        "ruleId": "oib4-door-clear-width",
                        "titleDe": "Türen — lichte Durchgangsbreite",
                        "richtlinie": "OIB 4",
                        "failed": 3,
                        "undecidable": 0,
                        "failures": [],
                    }
                ],
            },
            "p1",
        )

        assert "Rule oib4-door-clear-width" in rendered
        assert "3 not met" in rendered

    def test_a_hinted_rule_carries_its_reason_on_its_line(self):
        reason = "Hinweis: Schwellwerte aus Ausgabe Mai 2023; am Standort gilt Ausgabe April 2019 über StBTV"
        rendered = _render(
            {
                "resolved": True,
                "op": "compliance",
                "model": {"filename": "haus-a.ifc"},
                "summary": f"OIB-Richtlinie 4, Ausgabe Mai 2023 3 — Türen: {reason}",
                "compliance": [
                    {
                        "ruleId": "oib4-door-clear-width",
                        "titleDe": "Türen — lichte Durchgangsbreite",
                        "richtlinie": "OIB-Richtlinie 4, Ausgabe Mai 2023",
                        "failed": 0,
                        "undecidable": 12,
                        "hint": reason,
                        "failures": [],
                    }
                ],
            },
            "p1",
        )

        assert (
            f"- Rule oib4-door-clear-width: Türen — lichte Durchgangsbreite — 0 not met, 12 undecidable — {reason}"
            in rendered
        )

    def test_a_clean_rule_is_not_offered_as_a_card_row(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "compliance",
                "model": {"filename": "haus-a.ifc"},
                "summary": "…",
                "compliance": [
                    {
                        "ruleId": "oib3-room-height",
                        "titleDe": "Aufenthaltsräume — lichte Raumhöhe",
                        "richtlinie": "OIB 3",
                        "failed": 0,
                        "undecidable": 0,
                        "failures": [],
                    }
                ],
            },
            "p1",
        )

        assert "oib3-room-height" not in rendered

    def test_an_undecidable_rule_is_work_too(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "compliance",
                "model": {"filename": "haus-a.ifc"},
                "summary": "…",
                "compliance": [
                    {
                        "ruleId": "oib2-feuerwiderstand",
                        "titleDe": "Tragende Bauteile — Feuerwiderstand",
                        "richtlinie": "OIB 2",
                        "failed": 0,
                        "undecidable": 34,
                        "failures": [],
                    }
                ],
            },
            "p1",
        )

        assert "Rule oib2-feuerwiderstand" in rendered
        assert "34 undecidable" in rendered

    def test_the_open_items_come_back_as_a_bcf_download(self):
        rendered = _render(
            {
                "resolved": True,
                "op": "compliance",
                "model": {"filename": "Haus-A_V3.ifc"},
                "summary": "…",
                "compliance": [],
            },
            "p1",
            4,
            "residential",
        )
        assert (
            "BCF export of the open issues: /api/projects/p1/bim/checks/export"
            "?model=Haus-A_V3.ifc&buildingClass=4&mainUse=residential" in rendered
        )

    def test_the_bcf_link_carries_no_fact_the_run_did_not_have(self):
        rendered = _render(
            {"resolved": True, "op": "compliance", "model": {"filename": "haus.ifc"}, "summary": "…"},
            "p1",
        )
        assert "/api/projects/p1/bim/checks/export?model=haus.ifc" in rendered
        assert "buildingClass" not in rendered
        assert "mainUse" not in rendered
