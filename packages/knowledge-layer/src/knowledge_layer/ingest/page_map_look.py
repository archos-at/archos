from __future__ import annotations

import logging
from collections.abc import Mapping
from collections.abc import Sequence

from agent.common import decisions
from knowledge_layer.ingest import page_map
from knowledge_layer.ingest.page_map import Closer
from knowledge_layer.sheet.page_images import MAX_SIDE_PX
from knowledge_layer.sheet.page_images import Shown
from knowledge_layer.sheet.page_images import shown_jpeg
from knowledge_layer.sheet.title_block_text import SheetText
from knowledge_layer.sheet.title_block_text import number_candidates

logger = logging.getLogger(__name__)

Edges = tuple[float, float, float, float]
Looked = tuple[int, decisions.Decision | None, Shown, Closer]


class PageLook:
    def __init__(self, source: str, organization_id: str | None) -> None:
        self.source = source
        self.organization_id = organization_id

    def render(self, numbers: list[int]) -> Mapping[int, bytes]:
        from knowledge_layer.ingest.processing import render_pdf_pages

        return render_pdf_pages(self.source, numbers, max_dim=MAX_SIDE_PX)

    def closer_image(self, page: int, box: Edges) -> Shown | None:
        from knowledge_layer.sheet.page_images import render_closer

        try:
            return render_closer(self.source, page, box)
        except Exception:  # noqa: BLE001 - a page whose crop cannot be drawn keeps what the glance said
            logger.warning("Page map: the title block of page %s could not be drawn", page, exc_info=True)
            return None

    def sheet_text(self, page: int) -> SheetText | None:
        from knowledge_layer.sheet.title_block_text import read_sheet_text

        try:
            return read_sheet_text(self.source, page)
        except Exception:  # noqa: BLE001 - a page whose text layer cannot be read keeps its kind and box
            logger.warning("Page map: the text layer of page %s could not be read", page, exc_info=True)
            return None

    def glance(self, shown: Sequence[Shown]) -> list[decisions.Decision | None]:
        states = [[decisions.image_part(item.png)] for item in shown]
        return decisions.decide_many_blocking(
            states,
            page_map.GLANCE_QUESTIONS,
            slot=page_map.SLOT,
            timeout=page_map.TIMEOUT_S,
            organization_id=self.organization_id,
        )

    def closer(self, prepared: dict[int, Closer]) -> dict[int, Closer]:
        plain = [page for page, closer in prepared.items() if closer.shown and not closer.candidates]
        asked = (
            decisions.decide_many_blocking(
                [[decisions.image_part(prepared[page].shown.png)] for page in plain],  # type: ignore[union-attr]
                page_map.CLOSER_QUESTIONS,
                slot=page_map.SLOT,
                timeout=page_map.TIMEOUT_S,
                organization_id=self.organization_id,
            )
            if plain
            else []
        )
        answers = dict(zip(plain, asked, strict=True))
        for page in (page for page, closer in prepared.items() if closer.shown and closer.candidates):
            answers[page] = decisions.decide_blocking(
                [decisions.image_part(prepared[page].shown.png)],  # type: ignore[union-attr]
                page_map.closer_questions(prepared[page].candidates),
                slot=page_map.SLOT,
                timeout=page_map.TIMEOUT_S,
                organization_id=self.organization_id,
            )
        return {
            page: Closer(answers.get(page), closer.shown, closer.sheet, closer.candidates)
            for page, closer in prepared.items()
        }

    def prepare(self, page: int, box: Edges) -> Closer:
        sheet = self.sheet_text(page)
        empty = sheet is not None and not sheet.inside(box)
        candidates = tuple(number_candidates(sheet.figures, page_map.MAX_NUMBER_CANDIDATES)) if sheet and empty else ()
        return Closer(shown=self.closer_image(page, box), sheet=sheet, candidates=candidates)

    def batch(self, numbers: list[int]) -> list[Looked]:
        rendered = self.render(numbers)
        shown = {number: shown_jpeg(rendered[number]) for number in numbers if rendered.get(number)}
        glances = dict(zip(shown, self.glance(list(shown.values())), strict=True))
        prepared = {
            page: self.prepare(page, box)
            for page, glance in glances.items()
            if (box := _title_block(glance, shown[page])) is not None
        }
        closers = self.closer(prepared) if prepared else {}
        return [(page, glances[page], shown[page], closers.get(page, Closer())) for page in shown]


def _title_block(glance: decisions.Decision | None, shown: Shown) -> Edges | None:
    found = glance.box("title_block") if glance else None
    return shown.on_page(found[0]) if found and found[1] >= page_map.BOX_THRESHOLD else None
