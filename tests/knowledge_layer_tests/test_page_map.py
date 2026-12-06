from __future__ import annotations

import io
from pathlib import Path
from typing import Any

import pytest
from knowledge_layer.ingest import page_map
from knowledge_layer.ingest import row_facts
from knowledge_layer.ingest.page_map import Closer
from knowledge_layer.ingest.page_map import PageEntry
from knowledge_layer.ingest.page_map import PageMap
from knowledge_layer.ingest.page_map_look import PageLook
from knowledge_layer.sheet.page_images import Shown
from knowledge_layer.sheet.page_images import closer_region
from knowledge_layer.sheet.page_images import fitted
from knowledge_layer.sheet.page_images import render_closer
from knowledge_layer.sheet.title_block_text import SheetText
from knowledge_layer.sheet.title_block_text import read_sheet_text
from knowledge_layer.sheet.title_block_text import read_title_block_of_page
from knowledge_layer.sheet.title_block_text import storey_in
from knowledge_layer_testing.pdf_fixtures import build_placed_pdf

from agent.common import bff_http
from agent.common.decisions import Decision
from agent.knowledge.document_revisions import RevisionDocument
from agent.knowledge.document_revisions import settle_by_title_block

WIDTH, HEIGHT = 842.0, 595.0
TITLE_BLOCK = (620 / WIDTH, (HEIGHT - 160) / HEIGHT, 830 / WIDTH, (HEIGHT - 20) / HEIGHT)


def _sheet(*title_block: tuple[str, float, float], outside: tuple[tuple[str, float, float], ...] = ()) -> bytes:
    texts = [(text, x, y, 9.0) for text, x, y in title_block]
    texts += [(text, x, y, 9.0) for text, x, y in outside]
    return build_placed_pdf([texts], width=WIDTH, height=HEIGHT)


def _written(tmp_path: Path, pdf: bytes, name: str = "sheet.pdf") -> str:
    path = tmp_path / name
    path.write_bytes(pdf)
    return str(path)


class TestTheTitleBlockIsReadFromTheTextLayer:
    def test_a_label_and_its_value_beside_it_or_after_it(self, tmp_path):
        pdf = _sheet(
            ("Plan-Nr.:", 630, 140),
            ("EP-03", 720, 140),
            ("Index C", 630, 115),
            ("M 1:100", 630, 90),
            ("Grundriss EG", 630, 65),
            outside=(("Index B", 100, 300), ("Detail 1:20", 100, 250), ("Grundriss OG", 100, 200)),
        )

        read = read_title_block_of_page(_written(tmp_path, pdf), 1, TITLE_BLOCK)

        assert (read.drawing_number, read.revision_index, read.scale, read.storey) == ("EP-03", "C", "1:100", "ground")

    def test_a_value_under_its_label_and_the_latest_row_of_a_revision_column(self, tmp_path):
        pdf = _sheet(
            ("Plannummer", 630, 145),
            ("A-101", 630, 133),
            ("Index", 760, 145),
            ("A", 760, 133),
            ("B", 760, 121),
            ("C", 760, 109),
        )

        read = read_title_block_of_page(_written(tmp_path, pdf), 1, TITLE_BLOCK)

        assert read.drawing_number == "A-101"
        assert read.revision_index == "C"

    def test_nothing_printed_under_a_label_is_never_guessed(self, tmp_path):
        pdf = _sheet(("Projekt Wohnhaus Lindengasse", 630, 140), ("Planverfasser Muster ZT", 630, 120))

        read = read_title_block_of_page(_written(tmp_path, pdf), 1, TITLE_BLOCK)

        assert (read.drawing_number, read.revision_index, read.scale, read.storey) == (None, None, None, None)

    def test_two_scales_without_a_label_are_left_empty(self, tmp_path):
        pdf = _sheet(("1:100", 630, 140), ("1:50", 630, 120))

        assert read_title_block_of_page(_written(tmp_path, pdf), 1, TITLE_BLOCK).scale is None

    @pytest.mark.parametrize(
        ("lines", "storey"),
        [
            (["Grundriss 1.OG"], "upper_1"),
            (["Grundriss 12. Obergeschoss"], "upper_12"),
            (["GRUNDRISS ERDGESCHOSS"], "ground"),
            (["Grundriss Erdgeschoß"], "ground"),
            (["Grundriss EG"], "ground"),
            (["Grundriss OG"], "upper"),
            (["Grundriss 1. OG", "OG"], "upper_1"),
            (["Grundriss 2. Untergeschoss"], "lower_2"),
            (["Grundriss UG"], "lower_ground"),
            (["Grundriss KG"], "basement"),
            (["Grundriss Keller"], "basement"),
            (["Grundriss DG"], "attic"),
            (["Grundriss Dachgeschoss"], "attic"),
            (["Grundriss ZG"], "mezzanine"),
            (["Ground floor plan"], "ground"),
            (["Floor plan ground floor"], "ground"),
            (["Lower ground floor plan"], "lower_ground"),
            (["1st floor plan"], "upper_1"),
            (["Floor plan 3rd floor"], "upper_3"),
            (["Second floor plan"], "upper_2"),
            (["Basement plan"], "basement"),
            (["Attic plan"], "attic"),
            (["Grundrisse EG und 1. OG"], None),
            (["Ground floor and 1st floor plans"], None),
            (["Lageplan"], None),
        ],
    )
    def test_a_storey_is_named_only_when_one_is_printed(self, lines, storey):
        assert storey_in(lines) == storey

    def test_the_storey_jev_may_choose_is_one_of_the_codes_the_parser_answers(self):
        codes = set(page_map.STOREYS) - {page_map.NO_CANDIDATE}

        assert codes == {"basement", "lower_ground", "ground", "attic"} | {f"upper_{n}" for n in range(1, 6)}
        assert all(storey_in([page_map.STOREYS[code].split("(")[-1].rstrip(")")]) == code for code in codes)


def _box(edges: tuple[float, float, float, float], confidence: float = 0.9) -> dict[str, Any]:
    left, top, right, bottom = edges
    return {
        "type": "box",
        "box": {"left": left, "top": top, "right": right, "bottom": bottom},
        "confidence": confidence,
    }


def _choice(value: str, p: float = 0.95) -> dict[str, Any]:
    return {"type": "choice", "choice": value, "probabilities": {value: p}}


def _glance(
    kind: str = "drawing",
    view: str = "floor_plan",
    *,
    p: float = 0.95,
    box: tuple[float, float, float, float] | None = TITLE_BLOCK,
    box_confidence: float = 0.9,
    storey: str = "none",
) -> Decision:
    answers: dict[str, Any] = {"kind": _choice(kind, p), "view": _choice(view, p), "storey": _choice(storey, 0.9)}
    if box is not None:
        answers["title_block"] = _box(box, box_confidence)
    return Decision(answers=answers, model="typesafe/jev-1.14")


WHOLE_PAGE = Shown(png=b"")


def _sheet_text(tmp_path: Path, *title_block: tuple[str, float, float], outside=()) -> SheetText:
    return read_sheet_text(_written(tmp_path, _sheet(*title_block, outside=outside)), 1)


def _closer(sheet: SheetText | None, answers: dict[str, Any] | None = None, candidates: tuple[str, ...] = ()) -> Closer:
    decision = Decision(answers=answers or {}, model="typesafe/jev-1.14") if answers is not None else None
    return Closer(decision=decision, shown=WHOLE_PAGE, sheet=sheet, candidates=candidates)


def _pt(x0: float, y0: float, x1: float, y1: float) -> tuple[float, float, float, float]:
    return x0 / WIDTH, (HEIGHT - y1) / HEIGHT, x1 / WIDTH, (HEIGHT - y0) / HEIGHT


class TestAPageEntry:
    def test_kind_view_and_box_are_decisions_and_the_values_text_read_in_the_fields_jev_drew(self, tmp_path):
        sheet = _sheet_text(
            tmp_path,
            ("Projekt EP-99 Wohnhaus", 630, 150),
            ("Zeichnung", 630, 130),
            ("EP-03", 720, 130),
            ("Index C", 630, 110),
            ("1:100", 630, 90),
            ("Grundriss EG", 630, 70),
        )
        closer = _closer(
            sheet,
            {
                "number_field": _box(_pt(700, 120, 800, 145)),
                "index_field": _box(_pt(625, 100, 700, 125)),
                "scale_field": _box(_pt(625, 80, 700, 100)),
            },
        )

        entry = page_map.entry_of(3, _glance(), WHOLE_PAGE, closer, "")

        assert entry == PageEntry(
            page=3,
            kind="drawing",
            view="floor_plan",
            storey="ground",
            title_block=TITLE_BLOCK,
            drawing_number="EP-03",
            revision_index="C",
            scale="1:100",
            sources={
                "kind": {"source": "decision", "p": 0.95},
                "view": {"source": "decision", "p": 0.95},
                "titleBlock": {"source": "decision", "p": 0.9},
                "drawingNumber": {"source": "title_block_text"},
                "revisionIndex": {"source": "title_block_text"},
                "scale": {"source": "title_block_text"},
                "storey": {"source": "title_block_text"},
            },
        )

    def test_without_field_boxes_the_labels_in_the_title_block_are_read(self, tmp_path):
        sheet = _sheet_text(tmp_path, ("Plan-Nr.:", 630, 140), ("EP-03", 720, 140), ("Index B", 630, 115))

        entry = page_map.entry_of(1, _glance(), WHOLE_PAGE, _closer(sheet, None), "")

        assert entry is not None and (entry.drawing_number, entry.revision_index) == ("EP-03", "B")

    def test_an_unsure_kind_or_box_leaves_its_value_empty_and_reads_nothing(self, tmp_path):
        sheet = _sheet_text(tmp_path, ("Plan-Nr.: EP-03", 630, 140))

        entry = page_map.entry_of(1, _glance(p=0.4, box_confidence=0.3), WHOLE_PAGE, _closer(sheet, {}), "Grundriss EG")

        assert entry is not None
        assert (entry.kind, entry.view, entry.title_block, entry.drawing_number, entry.storey) == (None,) * 5
        assert entry.sources == {}

    def test_a_page_that_is_no_drawing_has_no_view_and_no_storey(self):
        entry = page_map.entry_of(2, _glance("text", box=None, storey="ground"), WHOLE_PAGE, Closer(), "Grundriss EG")

        assert entry is not None and (entry.kind, entry.view, entry.storey) == ("text", None, None)

    def test_a_storey_comes_from_the_title_block_then_the_heading_then_a_sure_decision(self, tmp_path):
        sheet = _sheet_text(tmp_path, ("Plan-Nr.: EP-01", 630, 140))
        heading = page_map.entry_of(1, _glance(storey="upper_2"), WHOLE_PAGE, _closer(sheet, {}), "GRUNDRISS 1. OG")
        decided = page_map.entry_of(1, _glance(storey="upper_2"), WHOLE_PAGE, _closer(sheet, {}), "")

        assert heading is not None and heading.storey == "upper_1"
        assert heading.sources["storey"] == {"source": "page_text"}
        assert decided is not None and decided.storey == "upper_2"
        assert decided.sources["storey"] == {"source": "decision", "p": 0.9}

    def test_a_scan_offers_only_strings_of_the_text_layer_and_takes_one_jev_is_sure_of(self):
        sure = _closer(None, {"number": _choice("c1", 0.91)}, candidates=("A-17", "EP-03"))
        unsure = _closer(None, {"number": _choice("c1", 0.6)}, candidates=("A-17", "EP-03"))
        refused = _closer(None, {"number": _choice("none", 0.99)}, candidates=("A-17", "EP-03"))

        entry = page_map.entry_of(1, _glance(), WHOLE_PAGE, sure, "")

        assert entry is not None and entry.drawing_number == "EP-03"
        assert entry.sources["drawingNumber"] == {"source": "text_layer_choice", "p": 0.91}
        assert page_map.entry_of(1, _glance(), WHOLE_PAGE, unsure, "").drawing_number is None  # type: ignore[union-attr]
        assert page_map.entry_of(1, _glance(), WHOLE_PAGE, refused, "").drawing_number is None  # type: ignore[union-attr]

    def test_the_candidate_question_lists_the_strings_and_none(self):
        question = page_map.closer_questions(["A-17", "EP-03"])["number"]

        assert question["criteria"] == {
            "c0": '"A-17"',
            "c1": '"EP-03"',
            "none": "None of them, or the drawing number is not legible",
        }
        assert "number" not in page_map.closer_questions([])

    def test_no_decision_is_no_entry(self):
        assert page_map.entry_of(1, None, WHOLE_PAGE, Closer(), "") is None


class TestTheImages:
    def test_a_box_on_a_crop_lands_on_the_page(self):
        crop = Shown(png=b"", region=(0.5, 0.5, 1.0, 1.0), stretch=(1.0, 2.0))

        assert crop.on_page((0.0, 0.0, 1.0, 0.25)) == pytest.approx((0.5, 0.5, 1.0, 0.75))

    def test_every_image_is_between_280_and_1568_pixels_a_side(self):
        from PIL import Image

        png, stretch = fitted(Image.new("RGB", (4000, 200), "white"))
        size = Image.open(io.BytesIO(png)).size

        assert size == (1568, 280) and stretch[0] == 1.0 and stretch[1] == pytest.approx(280 / 78)

    def test_a_thin_title_block_is_looked_at_with_room_around_it(self):
        left, top, right, bottom = closer_region((0.1, 0.9, 0.9, 0.95), page_aspect=1.414)

        assert (right - left) * 1.414 / (bottom - top) <= 1568 / 280

    def test_the_crop_of_a_real_sheet_holds_its_title_block(self, tmp_path):
        path = _written(tmp_path, _sheet(("Plan-Nr.: EP-03", 630, 140)))

        shown = render_closer(path, 1, TITLE_BLOCK)

        assert shown.region[0] <= TITLE_BLOCK[0] and shown.region[2] >= TITLE_BLOCK[2]
        assert min(Image_size(shown.png)) >= 280 and max(Image_size(shown.png)) <= 1568


def Image_size(png: bytes) -> tuple[int, int]:
    from PIL import Image

    return Image.open(io.BytesIO(png)).size


class _FakeLook:
    def __init__(self, glance: Decision | None, closer: Closer) -> None:
        self.glance, self.closer, self.batches = glance, closer, []

    def batch(self, numbers: list[int]):
        self.batches.append(numbers)
        return [(page, self.glance, WHOLE_PAGE, self.closer) for page in numbers]


class TestMappingADocument:
    def test_every_page_up_to_the_cap_is_looked_at_in_batches(self, monkeypatch):
        monkeypatch.setenv("DECISIONS_ENABLED", "true")
        monkeypatch.setattr(page_map, "MAX_PAGES", 3)
        monkeypatch.setattr(page_map, "BATCH_PAGES", 2)
        look = _FakeLook(_glance(box=None), Closer())

        mapped = page_map.map_pages("plan.pdf", 5, {}, organization_id="org_1", look=look)

        assert mapped is not None and look.batches == [[1, 2], [3]]
        assert [entry.page for entry in mapped.entries] == [1, 2, 3]
        assert mapped.model == "typesafe/jev-1.14" and mapped.pages_over_cap == 2
        assert mapped.first_drawing() == 1

    def test_decisions_off_or_failed_map_nothing(self, monkeypatch):
        monkeypatch.setenv("DECISIONS_ENABLED", "false")
        assert (
            page_map.map_pages("plan.pdf", 2, {}, organization_id="org_1", look=_FakeLook(_glance(), Closer())) is None
        )

        monkeypatch.setenv("DECISIONS_ENABLED", "true")
        assert page_map.map_pages("plan.pdf", 2, {}, organization_id="org_1", look=_FakeLook(None, Closer())) is None


class TestOneCallPerPageAndOneCloser:
    def test_the_glance_asks_every_question_at_once_and_the_closer_looks_at_the_title_block(
        self, tmp_path, monkeypatch
    ):
        path = _written(tmp_path, _sheet(("Plan-Nr.:", 630, 140), ("EP-03", 720, 140)))
        asked: list[tuple[set[str], int]] = []

        def decide(states, questions, *, slot, timeout, organization_id):
            asked.append((set(questions), len(states)))
            assert slot == "ingest:page_map" and organization_id == "org_1"
            assert all(state[0]["type"] == "image_url" for state in states)
            if "kind" in questions:
                return [_glance() for _ in states]
            return [Decision(answers={"number_field": _box(_pt(625, 130, 800, 150))}) for _ in states]

        monkeypatch.setattr(page_map.decisions, "decide_many_blocking", decide)
        looked = PageLook(path, "org_1").batch([1])

        assert asked == [
            ({"kind", "view", "storey", "title_block"}, 1),
            ({"number_field", "index_field", "scale_field"}, 1),
        ]
        page, glance, shown, closer = looked[0]
        entry = page_map.entry_of(page, glance, shown, closer, "")
        assert entry is not None and entry.drawing_number == "EP-03"

    def test_a_title_block_without_text_asks_which_text_layer_string_it_prints(self, tmp_path, monkeypatch):
        path = _written(tmp_path, _sheet(outside=(("Siehe Plan A-17 und EP-03", 60, 300),)))
        asked: list[dict[str, Any]] = []
        monkeypatch.setattr(
            page_map.decisions, "decide_many_blocking", lambda states, questions, **k: [_glance() for _ in states]
        )

        def decide_one(state, questions, **kwargs):
            asked.append(questions)
            return Decision(answers={"number": _choice("c1", 0.9)})

        monkeypatch.setattr(page_map.decisions, "decide_blocking", decide_one)
        page, glance, shown, closer = PageLook(path, "org_1").batch([1])[0]

        assert closer.candidates == ("A-17", "EP-03")
        assert asked[0]["number"]["criteria"]["c1"] == '"EP-03"'
        assert page_map.entry_of(page, glance, shown, closer, "").drawing_number == "EP-03"  # type: ignore[union-attr]


class TestTheRevisionFacts:
    def test_the_first_page_that_names_the_sheet_gives_number_and_index(self):
        entries = [
            PageEntry(page=2, drawing_number="EP-03", revision_index="C", scale="1:100"),
            PageEntry(page=1, kind="text"),
        ]

        assert page_map.revision_facts_of(entries) == {
            "document_number": "EP-03",
            "revision": "C",
            "scale": "1:100",
            "page": 2,
        }
        assert page_map.revision_facts_of([PageEntry(page=1, scale="1:100")]) is None

    def test_the_same_sheet_at_a_later_index_is_proposed_as_a_revision_whatever_its_name(self):
        older = RevisionDocument(
            file_name="Planung_alt_final.pdf",
            revision_facts=page_map.revision_facts_of([PageEntry(page=1, drawing_number="EP-03", revision_index="B")]),
        )
        newer = RevisionDocument(
            file_name="scan_20260314.pdf",
            revision_facts=page_map.revision_facts_of([PageEntry(page=1, drawing_number="EP 03", revision_index="C")]),
        )

        settled, verdict = settle_by_title_block(newer, [older])

        assert settled and verdict is not None
        assert (verdict.of, verdict.basis) == ("Planung_alt_final.pdf", "title_block")

    def test_the_vision_reading_wins_and_the_page_map_fills_in_where_it_read_nothing(self, monkeypatch):
        stored: list[Any] = []
        monkeypatch.setattr("agent.knowledge.set_document_page_count", lambda *a, **k: None)
        monkeypatch.setattr(
            "agent.knowledge.set_document_revision_facts", lambda c, f, facts, **k: stored.append(facts)
        )
        mapped = PageMap(
            entries=(PageEntry(page=1, drawing_number="EP-03", revision_index="C"),), model="m", page_count=1
        )

        row_facts.store_read_facts("c", "a.pdf", [], page_map=mapped, photo=None, config={}, replaced=False)

        assert stored == [{"document_number": "EP-03", "revision": "C", "page": 1}]


class TestStoring:
    def test_the_map_goes_to_the_bff_as_one_body(self, monkeypatch):
        sent: list[tuple[str, Any]] = []
        monkeypatch.setattr(
            bff_http, "post_json", lambda path, body, timeout: sent.append((path, body)) or {"stored": True}
        )
        mapped = PageMap(
            entries=(PageEntry(page=1, kind="drawing", view="section", title_block=(0.7, 0.8, 0.9, 1.0)),),
            model="typesafe/jev-1.14",
            page_count=1,
        )

        assert page_map.store_page_map("org_1", "doc-1", "c", mapped) is True

        path, body = sent[0]
        assert path == "/api/internal/document-pages"
        assert body["documentId"] == "doc-1" and body["model"] == "typesafe/jev-1.14"
        assert body["pages"][0]["titleBlock"] == pytest.approx({"x": 0.7, "y": 0.8, "w": 0.2, "h": 0.2})
        assert body["pages"][0]["view"] == "section" and body["pages"][0]["storey"] is None

    def test_a_bff_that_refuses_fails_open(self, monkeypatch):
        def refuse(*args: Any, **kwargs: Any) -> Any:
            raise bff_http.BffUnreachableError("down")

        monkeypatch.setattr(bff_http, "post_json", refuse)

        assert page_map.store_page_map("org_1", "doc-1", "c", None) is False
