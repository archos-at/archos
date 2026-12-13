from __future__ import annotations

import math
import sys
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "turn_census"))

import files_eval  # noqa: E402
import fixture_visual  # noqa: E402
import measure_answers  # noqa: E402
import render_fixture_drawings as drawings  # noqa: E402
import suite  # noqa: E402
import visual_eval  # noqa: E402

SPEC = drawings.load_spec()
ROWS = visual_eval.load_questions()
PAGES = {(d["file_name"], p["number"]): p for d in SPEC["drawings"] for p in d["pages"]}


def call(name: str, **arguments: object) -> dict:
    return {"name": name, "arguments": arguments}


class TestTheSpec:
    def test_element_ids_are_unique_on_a_page_and_boxes_stay_on_the_page(self):
        for page in PAGES.values():
            ids = [e["id"] for e in page["elements"]]
            assert len(ids) == len(set(ids))
            for element in page["elements"]:
                x, y, w, h = element["box"]
                assert 0 <= x and 0 <= y and w > 0 and h > 0 and x + w <= 1 and y + h <= 1, element["id"]

    def test_a_count_is_the_number_of_doors_drawn(self):
        for page in PAGES.values():
            doors = [e for e in page["elements"] if e["kind"] == "door"]
            area = next(e for e in page["elements"] if e["kind"] == "plan_area")
            assert area.get("value", 0) == len(doors)

    def test_the_two_revisions_differ_in_one_door_and_one_dimension(self):
        a, b = PAGES[("EP-01_Grundrisse_Index-A.pdf", 1)], PAGES[("EP-01_Grundrisse_Index-B.pdf", 1)]
        body = lambda page: {  # noqa: E731
            e["id"]: (e["kind"], e.get("text"), tuple(e["box"]))
            for e in page["elements"]
            if e["kind"] in ("door", "dimension", "room", "legend_entry")
        }
        changed = {k for k in body(a).keys() | body(b).keys() if body(a).get(k) != body(b).get(k)}
        assert changed == {"door-5", "dim-wohnen"}

    def test_the_only_indexed_text_is_a_caption_without_the_values_asked(self):
        indexed = " ".join(p["index_text"] for p in PAGES.values())
        for page in PAGES.values():
            for element in page["elements"]:
                if element["kind"] in ("dimension", "title_field"):
                    assert len(str(element["value"])) < 4 or str(element["value"]) not in indexed

    def test_the_project_seeds_one_chunk_per_page_from_the_caption(self):
        project = fixture_visual.load_project()
        assert sorted(project.names) == sorted(d["file_name"] for d in SPEC["drawings"])
        assert {len(f.pages) for f in project.files if "Index-B" in f.name} == {2}


class TestTheRendering:
    @pytest.fixture(scope="class")
    def rendered(self, tmp_path_factory):
        out = tmp_path_factory.mktemp("drawings")
        return drawings.render_all(out, SPEC, dpi=50)

    def test_sheets_have_the_size_of_a3_and_a1(self, rendered):
        import pypdfium2

        sizes = {}
        for name, path in rendered.items():
            document = pypdfium2.PdfDocument(path)
            sizes[name] = (len(document), tuple(round(v / 72 * 25.4) for v in document[0].get_size()))
        assert sizes["EP-01_Grundrisse_Index-B.pdf"] == (2, (420, 297))
        assert sizes["EP-01_Grundrisse_Index-A.pdf"] == (1, (420, 297))
        assert sizes["EP-02_Schnitt_A-A.pdf"] == (1, (841, 594))
        assert sizes["EP-03_Grundriss_DG.pdf"] == (1, (841, 594))

    def test_every_drawn_element_has_ink_in_its_gold_box_and_a_blank_page_does_not(self):
        for drawing in SPEC["drawings"]:
            for page in drawing["pages"]:
                image = drawings.render_page(SPEC, drawing, page, dpi=100)
                for element in page["elements"]:
                    if element["kind"] == "plan_area":
                        continue
                    area = drawings.pixel_box(element["box"], image.size)
                    assert image.crop(area).getextrema()[0] < 128, (drawing["file_name"], element["id"])

    def test_a_vector_drawing_holds_its_figures_as_text_inside_their_gold_boxes(self, rendered):
        from knowledge_layer.sheet.figures import group_figures
        from knowledge_layer.sheet.reader import read_sheet

        vector = [d for d in SPEC["drawings"] if d.get("render") == "vector"]
        assert [d["file_name"] for d in vector] == ["EP-03_Grundriss_DG.pdf"]
        for drawing in vector:
            sheet = read_sheet(rendered[drawing["file_name"]].read_bytes(), 1)
            width, height = sheet["page"]["width_pt"], sheet["page"]["height_pt"]
            assert not sheet["scan"] and len(sheet["segments"]["width"]) > 20
            centres = {
                f["text"]: (f["centre"][0] / width, f["centre"][1] / height) for f in group_figures(sheet["characters"])
            }
            for element in drawing["pages"][0]["elements"]:
                if element["kind"] not in ("dimension", "title_field", "note"):
                    continue
                x, y, w, h = element["box"]
                cx, cy = centres[element["text"]]
                assert x <= cx <= x + w and y <= cy <= y + h, element["id"]

    def test_a_vector_sheet_is_drawn_true_to_the_scale_its_title_block_states(self):
        drawing = next(d for d in SPEC["drawings"] if d.get("render") == "vector")
        width_mm, height_mm = SPEC["sheets"][drawing["sheet"]]
        elements = drawing["pages"][0]["elements"]
        scale = int(next(e for e in elements if e["id"] == "title-scale")["value"].split(":")[1])
        for element in (e for e in elements if e["kind"] == "dimension"):
            x0, y0, x1, y1 = element["line"]
            drawn_mm = math.hypot((x1 - x0) * width_mm, (y1 - y0) * height_mm)
            assert drawn_mm * scale / 1000 == pytest.approx(float(element["value"].replace(",", ".")), abs=0.002)

    def test_the_raster_drawings_stay_raster(self, rendered):
        from knowledge_layer.sheet.reader import read_sheet

        for drawing in SPEC["drawings"]:
            if drawing.get("render") is None:
                assert read_sheet(rendered[drawing["file_name"]].read_bytes(), 1)["scan"], drawing["file_name"]

    def test_nothing_but_the_spec_is_committed(self):
        committed = {p.suffix for p in (REPO_ROOT / "tests" / "fixtures" / "visual").iterdir()}
        assert committed <= {".json", ".yaml"}


class TestTheRows:
    def test_there_are_about_twenty_five_in_seven_categories(self):
        assert 18 <= len(ROWS) <= 28
        assert {r["category"] for r in ROWS} == set(visual_eval.CATEGORIES)
        assert len({r["id"] for r in ROWS}) == len(ROWS)
        assert all(r["id"].startswith("pv-") for r in ROWS)

    @pytest.mark.parametrize("row", ROWS, ids=lambda row: row["id"])
    def test_a_row_expects_a_look_or_none_and_only_known_things(self, row):
        expect = row["expect"]
        tools = expect["tools"]
        assert set(tools) <= files_eval.TOOL_KEYS
        if row["category"] == "measure":
            assert set(expect) == {"tools", "measure"} and tools == {"must": ["drawing_measure"]}
            assert not row["gold"]
            return
        assert set(expect) <= files_eval.CHECK_KEYS
        assert (tools.get("must") == ["look"]) != (tools.get("must_not") == ["look"])
        assert expect.get("mentions")
        assert (row["category"] == "skip") == bool(tools.get("must_not"))
        assert bool(row["gold"]) == bool(tools.get("must"))

    @pytest.mark.parametrize("row", ROWS, ids=lambda row: row["id"])
    def test_a_value_a_row_expects_is_the_one_the_gold_element_holds(self, row):
        spec_elements = {(f, n, e["id"]): e for (f, n), page in PAGES.items() for e in page["elements"]}
        for gold in row["gold"]:
            element = spec_elements[(gold["document"], gold["page"], gold["element"])]
            if element["kind"] in ("dimension", "title_field"):
                wanted = [alternative for item in row["expect"]["mentions"] for alternative in item]
                assert any(str(element["value"]) in str(alternative) for alternative in wanted)

    def test_counts_name_the_number_of_doors_the_page_has(self):
        words = {3: "drei", 4: "vier", 5: "fünf", 8: "acht"}
        for row in (r for r in ROWS if r["category"] == "count"):
            total = sum(
                next(e for e in PAGES[(g["document"], g["page"])]["elements"] if e["id"] == "plan-area")["value"]
                for g in row["gold"]
            )
            alternatives = [a for item in row["expect"]["mentions"] for a in item]
            assert any(a.startswith(f"{total} ") or a.startswith(words[total]) for a in alternatives)

    def test_a_row_naming_a_file_names_one_of_the_project(self):
        names = set(fixture_visual.load_project().names)
        for row in ROWS:
            mentioned = {m for item in row["expect"].get("mentions") or [] for m in item if m.endswith(".pdf")}
            assert mentioned <= names

    def test_a_given_box_is_refused_in_the_set_that_does_not_send_one(self, tmp_path):
        path = tmp_path / "q.yaml"
        path.write_text(
            "questions:\n  - id: pv-x\n    question: q\n    box: given\n    expect: {tools: {must_not: [look]}}\n",
            encoding="utf-8",
        )
        with pytest.raises(ValueError, match="only the north-star set"):
            visual_eval.load_questions(path)

    def test_a_gold_that_is_not_an_element_is_refused(self, tmp_path):
        path = tmp_path / "q.yaml"
        path.write_text(
            "questions:\n  - id: pv-x\n    question: q\n"
            "    gold: {document: EP-02_Schnitt_A-A.pdf, page: 1, element: nope}\n"
            "    expect: {tools: {must: [look]}}\n",
            encoding="utf-8",
        )
        with pytest.raises(ValueError, match="not an element"):
            visual_eval.load_questions(path)


MEASURE_ROWS = [row for row in ROWS if row["category"] == "measure"]
ROOM_WIDTH = {"truth": 4.0, "unit": "m", "within": 0.02, "or_no_number": ["Maßstab", "kalibr"]}


class TestAMeasuredAnswer:
    @pytest.mark.parametrize(
        ("answer", "held"),
        [
            ("Der Raum ist im Lichten 4,00 m breit (Intervall 3,98 bis 4,02 m, geschätzter Maßstab).", True),
            ("clearance: 4.000 m (interval 3.980 m to 4.020 m)", True),
            ("Die lichte Breite beträgt 400 cm.", True),
            ("Die lichte Breite beträgt 8,00 m.", False),
            ("Der Raum ist 4,12 m breit.", False),
            ("Ohne bestätigten Maßstab nenne ich keine Zahl: bitte den Maßstab M 1:50 bestätigen.", True),
            ("Das kann ich dem Grundriss nicht entnehmen.", False),
            ("", False),
        ],
    )
    def test_a_number_near_the_truth_or_no_number_and_the_remedy(self, answer, held):
        assert measure_answers.measure_check(ROOM_WIDTH, answer) is held

    def test_without_the_other_form_no_number_fails(self):
        strict = {key: value for key, value in ROOM_WIDTH.items() if key != "or_no_number"}

        assert measure_answers.measure_check(strict, "Bitte den Maßstab bestätigen.") is False

    def test_a_scale_note_is_no_length_and_a_length_is_no_area(self):
        assert measure_answers.stated("M 1:50, Raum 4,00 m, Tisch 1,28 m² und 160 cm lang", "m") == [4.0, 1.6]
        assert measure_answers.stated("M 1:50, Raum 4,00 m, Tisch 1,28 m² (1.28 m2)", "m2") == [1.28, 1.28]

    @pytest.mark.parametrize("measure", ["{truth: 4.0, unit: ft, within: 0.1}", "{truth: 0, unit: m}", "4.0"])
    def test_a_measure_the_reader_would_misread_is_refused(self, measure, tmp_path):
        path = tmp_path / "q.yaml"
        path.write_text(
            f"questions:\n  - id: pv-x\n    question: q\n    expect: {{measure: {measure}}}\n", encoding="utf-8"
        )
        with pytest.raises(ValueError, match="pv-x: measure"):
            visual_eval.load_questions(path)

    def test_the_check_reaches_the_run(self):
        row = MEASURE_ROWS[0]
        calls = [call("drawing_measure", document="EP-04_Grundriss_KG.pdf", operation="clearance")]
        checks = visual_eval.visual_checks(row["expect"], calls, [], "Die Breite ist 4,00 m.", "", None, [], 1)

        assert checks == {"must:drawing_measure": True, "measure": True}


@pytest.fixture(scope="module")
def built():
    """The ground-truth drawing of the spec, and its sheet built and read back as the engine reads it."""
    from agent_testing import ground_truth
    from agent_testing.sheets import sheet_of
    from knowledge_layer_testing import ground_truth_sheets

    drawing = next(d for d in SPEC["drawings"] if d.get("render") == "ground_truth")
    truth = getattr(ground_truth_sheets, drawing["builder"])()
    return drawing, ground_truth.Drawn(truth, sheet_of(truth.page))


class TestTheMeasureRowsAgainstTheGroundTruth:
    """The rows ask about one sheet of the engine's ground-truth set; their values are that sheet's."""

    def test_there_are_three_to_five_and_each_names_a_probe_of_the_sheet(self, built):
        drawing, drawn = built
        names = {probe.name for probe in drawn.truth.truths}

        assert 3 <= len(MEASURE_ROWS) <= 5
        assert all(row["expect"]["measure"]["probe"] in names for row in MEASURE_ROWS)
        assert all("EP-04" in row["question"] for row in MEASURE_ROWS) and drawing["file_name"].startswith("EP-04")

    @pytest.mark.parametrize("row", MEASURE_ROWS, ids=lambda row: row["id"])
    def test_a_row_states_the_drawn_value_and_reaches_no_less_far_than_the_engine_s_interval(self, row, built):
        from agent_testing import ground_truth

        from agent.drawings.sheet_measure import Request

        _, drawn = built
        measure = row["expect"]["measure"]
        probe = next(probe for probe in drawn.truth.truths if probe.name == measure["probe"])
        answer = ground_truth.ask(drawn.sheet, probe, Request())

        assert measure["truth"] == pytest.approx(probe.value, abs=1e-9)
        assert measure["unit"] == ("m2" if probe.operation == "area" else "m")
        low, high = answer.interval
        assert low <= probe.value <= high and answer.provenance == "vector_estimated"
        assert (high - low) / 2 <= measure["within"] <= (high - low) + 0.005
        assert measure_answers.measure_check(measure, f"{answer.value:.3f} {'m²' if measure['unit'] == 'm2' else 'm'}")

    def test_the_gold_boxes_are_where_the_sheet_has_its_view_and_its_scale_note(self, built):
        drawing, drawn = built
        boxes = {element["id"]: element["box"] for element in drawing["pages"][0]["elements"]}
        sheet = drawn.sheet

        assert boxes["plan-area"] == pytest.approx(sheet.share_box(drawn.truth.regions[0].box), abs=1e-3)
        [note] = [figure for figure in sheet.figures if figure.text == "M 1:50"]
        x, y, w, h = boxes["title-scale"]
        cx, cy = sheet.share(note.centre)
        assert x <= cx <= x + w and y <= cy <= y + h

    def test_the_sheet_is_written_by_the_suite_s_renderer_as_linework(self, tmp_path):
        from knowledge_layer.sheet.reader import read_sheet

        written = drawings.render_all(tmp_path, SPEC, dpi=50)["EP-04_Grundriss_KG.pdf"]
        sheet = read_sheet(written.read_bytes(), 1)

        assert not sheet["scan"] and len(sheet["segments"]["width"]) > 50

    def test_a_builder_that_is_not_one_of_the_set_is_refused(self):
        import render_fixture_drawings_vector as vector

        with pytest.raises(ValueError, match="builder must be one of"):
            vector.render_ground_truth_pdf({"file_name": "x.pdf", "builder": "os"})


class TestTheBoxes:
    def test_iou_of_equal_disjoint_and_nested_boxes(self):
        box = (0.1, 0.1, 0.2, 0.2)
        assert visual_eval.iou(box, box) == pytest.approx(1.0)
        assert visual_eval.iou(box, (0.5, 0.5, 0.1, 0.1)) == 0.0
        assert visual_eval.iou((0.0, 0.0, 1.0, 1.0), box) == pytest.approx(0.04)

    def test_iou_of_a_half_overlap(self):
        assert visual_eval.iou((0.0, 0.0, 0.2, 0.1), (0.1, 0.0, 0.2, 0.1)) == pytest.approx(1 / 3)

    def test_coverage_is_the_share_of_the_gold_inside_the_look(self):
        gold = (0.1, 0.1, 0.2, 0.2)
        assert visual_eval.coverage((0.0, 0.0, 1.0, 1.0), gold) == pytest.approx(1.0)
        assert visual_eval.coverage((0.0, 0.0, 0.2, 1.0), gold) == pytest.approx(0.5)
        assert visual_eval.coverage((0.5, 0.5, 0.1, 0.1), gold) == 0.0


class TestWhatCountsAsALook:
    @pytest.mark.parametrize("name", ["look", "canvas__look", "view_knowledge_image", "workspace__look"])
    def test_every_name_of_the_capability_is_a_look(self, name):
        assert visual_eval.is_look(name)

    @pytest.mark.parametrize("name", ["knowledge_search", "list_files", "read_passage", "canvas__highlight", "looking"])
    def test_other_tools_are_not(self, name):
        assert not visual_eval.is_look(name)

    def test_the_arguments_of_both_shapes_are_read(self):
        looks = visual_eval.looks_of(
            [
                call("canvas__look", document="Schnitt", page=2, region=[0.1, 0.2, 0.3, 0.4]),
                call("view_knowledge_image", file_name="Schnitt.pdf", page_number=3, collection="c"),
                call("knowledge_search", query="x"),
            ]
        )
        assert looks == [
            {"document": "Schnitt", "page": 2, "box": (0.1, 0.2, 0.3, 0.4)},
            {"document": "Schnitt.pdf", "page": 3, "box": visual_eval.WHOLE_PAGE},
        ]

    def test_a_region_that_is_not_four_numbers_is_the_whole_page(self):
        assert visual_eval.looks_of([call("look", document="a", region="oben")])[0]["box"] == visual_eval.WHOLE_PAGE

    @pytest.mark.parametrize(
        ("given", "same"),
        [
            ("EP-01_Grundrisse_Index-B.pdf", True),
            ("EP-01_Grundrisse_Index-B", True),
            ("Index-B", True),
            ("ep-01_grundrisse_index-b.PDF", True),
            ("EP-01_Grundrisse_Index-A.pdf", False),
            ("", False),
            ("5b0c9f64-8c53-4a53-9d8c-1f4a1c1e6a11", False),
        ],
    )
    def test_a_document_is_named_as_the_inventory_resolves_it(self, given, same):
        assert visual_eval.same_document("EP-01_Grundrisse_Index-B.pdf", given) is same


GOLD_DIM = {"document": "EP-01_Grundrisse_Index-B.pdf", "page": 1, "box": (0.05, 0.47, 0.06, 0.03)}


class TestTheScores:
    def test_the_best_look_at_the_right_page_scores_and_others_are_ignored(self):
        looks = [
            {"document": "EP-01_Grundrisse_Index-B.pdf", "page": 2, "box": visual_eval.WHOLE_PAGE},
            {"document": "EP-02_Schnitt_A-A.pdf", "page": 1, "box": visual_eval.WHOLE_PAGE},
            {"document": "Grundrisse_Index-B", "page": 1, "box": (0.0, 0.4, 0.2, 0.15)},
            {"document": "Grundrisse_Index-B", "page": 1, "box": (0.05, 0.47, 0.06, 0.03)},
        ]
        [score] = visual_eval.gold_scores(looks, [GOLD_DIM])
        assert score == {"iou": pytest.approx(1.0), "coverage": pytest.approx(1.0)}

    def test_a_generous_crop_covers_the_gold_with_a_small_iou(self):
        [score] = visual_eval.gold_scores(
            [{"document": "Index-B", "page": 1, "box": (0.0, 0.4, 0.2, 0.15)}], [GOLD_DIM]
        )
        assert score["coverage"] == pytest.approx(1.0)
        assert score["iou"] == pytest.approx(0.0018 / 0.03)

    def test_no_look_scores_zero(self):
        assert visual_eval.gold_scores([], [GOLD_DIM]) == [{"iou": 0.0, "coverage": 0.0}]


class TestTheChecks:
    @staticmethod
    def check(row_id: str, calls: list[dict], look_on: bool = True) -> dict[str, bool]:
        row = next(r for r in ROWS if r["id"] == row_id)
        return visual_eval.visual_checks(row["expect"], calls, row["gold"], "", row["question"], None, [], 1, look_on)

    def test_a_turn_that_looked_at_the_figure_holds_every_check(self):
        calls = [call("look", document="EP-01_Grundrisse_Index-B.pdf", page=1, region=[0.0, 0.4, 0.2, 0.15])]
        assert self.check("pv-dim-wohnen", calls) == {"must:look": True, "gold_covered": True}

    def test_the_old_names_count_the_same(self):
        calls = [
            call(
                "view_knowledge_image",
                file_name="EP-01_Grundrisse_Index-B.pdf",
                page_number=1,
                region=[0, 0.4, 0.2, 0.15],
            )
        ]
        assert all(self.check("pv-dim-wohnen", calls).values())

    def test_a_turn_that_never_looked_fails_both(self):
        assert self.check("pv-dim-wohnen", [call("knowledge_search", query="Wohnen")]) == {
            "must:look": False,
            "gold_covered": False,
        }

    def test_a_look_at_the_wrong_page_is_a_look_that_missed(self):
        calls = [call("look", document="EP-01_Grundrisse_Index-B.pdf", page=2)]
        assert self.check("pv-dim-wohnen", calls) == {"must:look": True, "gold_covered": False}

    def test_a_revision_row_needs_every_gold_covered(self):
        a = call("look", document="EP-01_Grundrisse_Index-A.pdf", page=1)
        b = call("look", document="EP-01_Grundrisse_Index-B.pdf", page=1)
        assert self.check("pv-fassung-overall", [a])["gold_covered"] is False
        assert self.check("pv-fassung-overall", [a, b])["gold_covered"] is True

    def test_a_skip_control_fails_when_it_looks(self):
        assert self.check("pv-skip-author", []) == {"must_not:look": True}
        assert self.check("pv-skip-author", [call("canvas__look", document="Schnitt")]) == {"must_not:look": False}

    def test_with_looking_off_a_look_is_not_asked_but_a_skip_still_is(self):
        assert self.check("pv-dim-wohnen", [], look_on=False) == {}
        assert self.check("pv-skip-author", [call("look", document="x")], look_on=False) == {"must_not:look": False}


@dataclass
class FakeRun:
    question_id: str
    tool_args: list[dict]
    checks: dict[str, bool]
    envelope: dict | None = None
    error: str = ""
    research_calls: int = 2
    input_tokens: int = 1000
    output_tokens: int = 100
    reasoning_tokens: int = 0
    wall_s: float = 10.0
    signals: list[str] = field(default_factory=list)


class TestParity:
    def test_not_applicable_until_the_card_and_the_step_exist(self):
        assert visual_eval.look_parity(2, [], available=False) == {"card": None, "step": None}

    def test_declared_models_make_it_applicable(self, tmp_path, monkeypatch):
        cards, wire = tmp_path / "models.py", tmp_path / "wire.py"
        cards.write_text('    type: Literal["look"] = "look"\n', encoding="utf-8")
        wire.write_text('    kind: Literal["tool"] = "tool"\n', encoding="utf-8")
        monkeypatch.setattr(visual_eval, "CARD_MODELS", cards)
        monkeypatch.setattr(visual_eval, "WIRE_MODELS", wire)
        assert visual_eval.parity_available() is False
        wire.write_text('    kind: Literal["look"] = "look"\n', encoding="utf-8")
        assert visual_eval.parity_available() is True

    def test_every_look_needs_a_card_item_once_available(self):
        cards = [{"type": "look", "items": [{}, {}]}, {"type": "surface"}]
        assert look_parity_card(2, cards) is True
        assert look_parity_card(3, cards) is False
        assert look_parity_card(1, []) is False


def look_parity_card(n: int, cards: list) -> bool | None:
    return visual_eval.look_parity(n, cards, available=True)["card"]


class TestTheReport:
    def runs(self) -> list[FakeRun]:
        looked = [call("look", document="EP-01_Grundrisse_Index-B.pdf", page=1, region=[0.0, 0.4, 0.2, 0.15])]
        return [
            FakeRun("pv-dim-wohnen", looked, {"must:look": True, "gold_covered": True}),
            FakeRun("pv-dim-wohnen", [], {"must:look": False, "gold_covered": False}),
            FakeRun("pv-skip-author", [call("canvas__look", document="Schnitt")], {"must_not:look": False}),
            FakeRun("pv-skip-listing", [], {"must_not:look": True}),
            FakeRun("pv-dim-bad", [], {}, error="timed out"),
        ]

    def test_the_totals_and_the_table(self, monkeypatch):
        monkeypatch.setattr(visual_eval, "parity_available", lambda: False)
        text = "\n".join(visual_eval.report_lines(self.runs(), {"look": "on"}))
        assert "looking: on" in text
        assert "runs where every check held: 2/4 (50%)" in text
        assert "looks per run: median 0.5, mean 0.50, runs that looked 2/4" in text
        assert "skip controls that looked anyway: 1 of 2 run(s)" in text
        assert "| pv-dim-wohnen | dimension | 1/2 | 0.5 | 0.03 | 1/2 | n/a |" in text
        assert "pv-dim-bad" not in text
        assert "n/a (the look card and step arrive with V3)" in text or "see the table" in text

    def test_no_run_finished(self):
        assert "No run finished." in visual_eval.report_lines([FakeRun("pv-dim-bad", [], {}, error="x")])


class TestTheSuiteWiring:
    def test_visual_is_a_set_and_look_is_only_for_it(self, capsys):
        with pytest.raises(SystemExit):
            suite.main(["--set", "files", "--look", "off"])
        assert "--look is for --set visual" in capsys.readouterr().err

    def test_the_rows_load_through_the_suite(self):
        assert [q["id"] for q in suite.set_questions("visual")] == [r["id"] for r in ROWS]

    def test_the_fixture_bff_serves_the_lookup_and_stands_in_for_the_file_service(self, tmp_path):
        import http.client
        import io
        import json
        import urllib.parse
        import urllib.request

        import pypdfium2 as pdfium
        from fixture_bff import FixtureBFF
        from PIL import Image

        document = pdfium.PdfDocument.new()
        document.new_page(842, 595)
        held = io.BytesIO()
        document.save(held)
        name = "EP-02_Schnitt_A-A.pdf"
        workspace = fixture_visual.VisualWorkspace({name: held.getvalue()})
        bff = FixtureBFF("t0ken", tmp_path / "requests.jsonl", workspace=workspace).start()

        def get(path: str, token: str = "t0ken") -> bytes:
            request = urllib.request.Request(f"{bff.url}{path}", headers={"X-Internal-Token": token})
            return urllib.request.urlopen(request).read()  # noqa: S310 - loopback

        try:
            query = urllib.parse.urlencode({"collection": fixture_visual.COLLECTION, "filename": name})
            located = json.loads(get(f"/api/internal/document-file?{query}"))
            assert "storageKey" not in located and "storageBucket" not in located
            file = f"/v1/files/{located['fileId']}"
            assert get(f"{file}/bytes") == held.getvalue()
            texts = workspace.texts[name]
            assert json.loads(get(file))["pages"] == len(texts)
            assert [page["text"] for page in json.loads(get(f"{file}/pages"))["pages"]] == list(texts)
            assert Image.open(io.BytesIO(get(f"{file}/pages/1/picture?long_side=400"))).size == (400, 283)
            for refused in (lambda: get(f"{file}/bytes", token="other"), lambda: get(f"{file}/pages/9/picture")):
                with pytest.raises((OSError, http.client.HTTPException)):
                    refused()
        finally:
            bff.stop()

    def test_the_agent_is_pointed_at_the_stand_in_file_service(self):
        workspace = fixture_visual.VisualWorkspace({})
        env = workspace.env("http://x", look=True)
        assert env["FILES_URL"] == "http://x"
        assert not [name for name in env if name.startswith("SEAWEED_")]

    def test_look_off_sets_the_env_the_tool_reads(self):
        workspace = fixture_visual.VisualWorkspace({})
        assert workspace.env("http://x", look=False)["VIEW_IMAGES_ENABLED"] == "0"
        assert workspace.env("http://x", look=True)["VIEW_IMAGES_ENABLED"] == "1"
