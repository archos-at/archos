from __future__ import annotations

import io
from typing import Any

from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import PageBreak
from reportlab.platypus import Paragraph
from reportlab.platypus import SimpleDocTemplate
from reportlab.platypus import Spacer


def pdf(pages: list[dict[str, Any]]) -> bytes:
    styles = getSampleStyleSheet()
    flow: list[Any] = []
    for index, page in enumerate(pages):
        if index:
            flow.append(PageBreak())
        flow.append(Paragraph(page["title"], styles["Heading1"]))
        for line in page["text"]:
            flow += [Paragraph(line, styles["BodyText"]), Spacer(1, 8)]
    target = io.BytesIO()
    SimpleDocTemplate(target, pagesize=A4, title=pages[0]["title"], invariant=1).build(flow)
    return target.getvalue()
