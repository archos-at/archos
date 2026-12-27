from __future__ import annotations

import re


def screened(results: list) -> tuple[list, str, bool]:
    try:
        from agent.common.web_sources import preamble
        from agent.common.web_sources import screen
    except ImportError:
        return results, "", False
    from agent.common.web_sources import score_withheld

    kept, withheld = screen(doc for doc in results if isinstance(doc, dict))
    score_withheld(len(withheld))
    return kept, preamble(withheld), bool(withheld)


_RECORD_TAG_RE = re.compile(r"<(/?(?:Document|title|source_note|Answer)\b)", re.IGNORECASE)


def inert(text: str) -> str:
    return _RECORD_TAG_RE.sub(r"&lt;\1", text)


def address(url: str) -> str:
    try:
        from agent.common.url_safety import strip_signed_query
    except ImportError:
        return url.replace('"', "%22")
    return strip_signed_query(url).replace('"', "%22")


def record(doc: dict, content: str) -> str:
    note = doc.get("source_note")
    note_block = f"<source_note>\n{inert(str(note))}\n</source_note>\n" if note else ""
    return (
        f'<Document href="{address(str(doc.get("url") or ""))}">\n'
        f"<title>\n{inert(str(doc.get('title')))}\n</title>\n"
        f"{note_block}{inert(content)}\n</Document>"
    )


def cut(content: str, limit: int | None) -> str:
    if not limit or len(content) <= limit:
        return content
    return f"{content[:limit]}\n[cut: {limit} of {len(content)} characters shown; read_web_page reads the page]"
