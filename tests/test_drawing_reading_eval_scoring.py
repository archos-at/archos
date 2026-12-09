from __future__ import annotations

from collections import Counter
from pathlib import Path

import pytest
import yaml

from scripts.drawing_reading_eval import ask
from scripts.drawing_reading_eval import labels
from scripts.drawing_reading_eval import source
from scripts.drawing_reading_eval import stored
from scripts.drawing_reading_eval.labels import Fact
from scripts.drawing_reading_eval.labels import Page
from scripts.drawing_reading_eval.report import render
from scripts.drawing_reading_eval.scoring import PROD
from scripts.drawing_reading_eval.scoring import PageReads
from scripts.drawing_reading_eval.scoring import behind_gate
from scripts.drawing_reading_eval.scoring import fold
from scripts.drawing_reading_eval.scoring import holds
from scripts.drawing_reading_eval.scoring import label_doubts
from scripts.drawing_reading_eval.scoring import summarise

PAGES = labels.load()
WOHNEN = Fact("wohnen", "Wohnen has 30,69 m2", "layer", (("Wohnen", "30.69"),))
STAIR = Fact("stair", "A staircase", "picture", ("trepp", "stair"))
COURTYARD = Fact("courtyard", "Arranged around a courtyard", "picture", None)
PLAN = Page(
    "00000000-0000-0000-0000-000000000001",
    1,
    "floor_plan",
    {"kind": ("drawing",), "view": ("floor_plan",)},
    (WOHNEN, STAIR, COURTYARD),
)
SKIPPED = Page("00000000-0000-0000-0000-000000000002", 1, "floor_plan", {"kind": ("drawing",)}, (STAIR,))


def _reads(
    page: Page, unread: str | None, texts: dict[str, str | None], judged: dict[str, dict[str, bool]] | None = None
) -> PageReads:
    return PageReads(page, "0.01 Wohnen 30,69 m²", {"kind": "drawing", "view": None}, unread, texts, judged or {})


class TestTheLabels:
    def test_there_are_at_least_forty_pages_over_the_kinds_the_eval_reports(self):
        assert len(PAGES) >= 40
        assert set(Counter(page.category for page in PAGES)) == set(labels.CATEGORIES)

    def test_every_page_but_the_text_controls_holds_a_picture_fact(self):
        assert all(page.picture_facts for page in PAGES if page.category not in {"text", "table"})

    def test_a_layer_fact_without_strings_is_refused(self, tmp_path: Path):
        page = {
            "doc": PLAN.doc,
            "page": 1,
            "category": "floor_plan",
            "facts": [{"id": "a", "claim": "x", "from": "layer"}],
        }
        (tmp_path / "pages.yaml").write_text(yaml.safe_dump({"pages": [page]}), encoding="utf-8")
        with pytest.raises(labels.LabelError, match="layer fact"):
            labels.load(tmp_path / "pages.yaml")

    def test_an_expectation_outside_looks_enums_is_refused(self, tmp_path: Path):
        page = {
            "doc": PLAN.doc,
            "page": 1,
            "category": "floor_plan",
            "expect": {"storey": ["first_floor"]},
            "facts": [],
        }
        (tmp_path / "pages.yaml").write_text(yaml.safe_dump({"pages": [page]}), encoding="utf-8")
        with pytest.raises(labels.LabelError, match="Look's"):
            labels.load(tmp_path / "pages.yaml")


class TestMatching:
    @pytest.mark.parametrize(
        ("read", "alternative"),
        [
            ("Wärmepumpe im Keller", "Waermepumpe"),
            ("Fläche 30,69 m²", "30.69 m2"),
            ("Maßstab 1 : 50", "1:50"),
            ("16′0″ x 14′5″", "16'0"),
            ("Gefälle 1–2 %", "1-2 %"),
        ],
    )
    def test_folding_makes_spellings_meet(self, read: str, alternative: str):
        assert holds(fold(read), [alternative])

    def test_an_alternative_that_is_a_list_needs_every_part(self):
        assert holds(fold("Keller ZF: 49.7m2"), [("Keller", "49.7")])
        assert not holds(fold("Keller ohne Fläche"), [("Keller", "49.7")])


class TestTheStoredRead:
    def test_own_text_is_the_page_text_without_the_description_appended_to_it(self):
        row = {
            "text": "Grundriss EG\nEin Grundriss mit Küche.",
            "read": {"depiction": {"words": "Ein Grundriss mit Küche."}},
        }
        assert stored.own_text(row) == "Grundriss EG"

    def test_a_transcribed_page_has_no_own_text(self):
        assert stored.own_text({"text": "RECHNUNG", "read": {"transcript": "RECHNUNG"}}) == ""

    def test_a_lettered_read_keeps_no_annotations_and_no_title_block(self):
        depiction = {
            "words": "Plan.",
            "regions": [
                {"kind": "floor_plan", "title": "EG", "scale": "1:100", "quantities": [], "annotations": ["Bad"]}
            ],
            "title_block": {"document_number": "A-101"},
        }
        assert "Bad" not in stored.read_text(depiction, None, lettered_page=True)
        assert "Bad" in stored.read_text(depiction, None, lettered_page=False)
        assert "A-101" in stored.read_text(depiction, None, lettered_page=False)

    @pytest.mark.parametrize(
        ("read", "reason"),
        [
            ({"look": {"settled_by": "rule", "kind": "table"}}, "settled by rule as table"),
            ({"look": {"settled_by": "model", "needs_looking": 0.79}}, "needs_looking 0.79"),
            ({"look": {}, "not_read": "render_cap"}, "not read: render_cap"),
        ],
    )
    def test_an_unread_page_says_why(self, read: dict, reason: str):
        assert reason in (stored.unread_because({"read": read}) or "")

    def test_a_described_page_is_read(self):
        assert stored.unread_because({"read": {"depiction": {"words": "x"}}}) is None


class TestTheScore:
    def test_a_gate_miss_loses_the_picture_facts_prod_reads_and_the_same_gate_keeps_them_lost(self):
        pages = [
            _reads(
                PLAN,
                None,
                {PROD: "Grundriss mit Treppe", "terra": "Treppe um einen Hof"},
                {PROD: {"courtyard": False}, "terra": {"courtyard": True}},
            ),
            _reads(SKIPPED, "settled by rule as text", {PROD: None, "terra": "eine Treppe"}),
        ]
        rows = summarise(pages, ["terra"])
        assert (rows["all"].gate_misses, rows["all"].picture_facts) == (1, 3)
        assert (
            rows["all"].recall[PROD].hit,
            rows["all"].recall[behind_gate("terra")].hit,
            rows["all"].recall["terra"].hit,
        ) == (1, 2, 3)
        assert rows["all"].same_pages["terra"].of == 2

    def test_a_layer_fact_counts_as_found_through_the_text_layer(self):
        rows = summarise([_reads(PLAN, None, {PROD: None})], [])
        assert rows["all"].indexed[PROD].hit == 1

    def test_look_is_scored_only_where_the_label_expects_something(self):
        rows = summarise([_reads(PLAN, None, {PROD: None})], [])
        assert (rows["all"].look["kind"].hit, rows["all"].look["view"].hit, "storey" in rows["all"].look) == (
            1,
            0,
            False,
        )

    def test_a_picture_fact_the_text_layer_holds_is_a_label_to_check(self):
        mislabelled = Page(PLAN.doc, 1, "floor_plan", {}, (Fact("w", "Wohnen", "picture", ("Wohnen",)),))
        assert label_doubts([_reads(mislabelled, None, {PROD: None})])

    def test_the_report_renders_without_a_model(self):
        report = render(
            [_reads(PLAN, None, {PROD: "Treppe"})],
            ["terra"],
            {"models": {"terra": "m"}, "judge": "j", "stored": "s", "spend": {}},
        )
        assert "| all pages |" in report


class TestTheServiceSource:
    def test_the_prompts_come_from_the_rust_source_resolved(self):
        instructions, lettered, unlettered = source.describe_prompt()
        assert instructions.startswith("You look at ONE page") and "\\" not in instructions
        assert "annotations empty" in lettered and "title_block" in unlettered
        assert source.transcribe_prompt().rstrip().endswith(ask.NO_TEXT)

    def test_the_schema_is_strict_at_every_object(self):
        schema = source.depiction_schema()
        objects = [schema, *(definition for definition in schema["$defs"].values() if definition["type"] == "object")]
        assert all(
            sorted(obj["required"]) == sorted(obj["properties"]) and obj["additionalProperties"] is False
            for obj in objects
        )
        assert "box" in schema["$defs"]["Region"]["properties"]
        assert "site_plan" in schema["$defs"]["RegionKind"]["enum"]

    def test_the_routing_pins_zero_retention_to_the_services_providers(self):
        body = ask.chat_body("m", "i", [], 10, None)
        assert body["provider"] == {
            "zdr": True,
            "data_collection": "deny",
            "only": ask.PREFERRED,
            "allow_fallbacks": False,
        }
        assert body["reasoning"] == {"effort": "none"} and ask.PREFERRED
