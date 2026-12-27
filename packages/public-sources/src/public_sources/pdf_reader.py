from __future__ import annotations

import json
import sys

from public_sources.pdf import MAX_PDF_PAGES
from public_sources.pdf import MAX_TEXT_CHARS
from public_sources.pdf import MEMORY_LIMIT_BYTES
from public_sources.pdf import PdfError


def _limit(memory_bytes: int) -> None:
    import resource

    resource.setrlimit(resource.RLIMIT_AS, (memory_bytes, memory_bytes))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def _gate(content: bytes, max_pages: int) -> tuple[int, str]:
    import pypdfium2 as pdfium
    from pypdfium2 import raw

    try:
        document = pdfium.PdfDocument(content)
    except pdfium.PdfiumError as exc:
        if exc.err_code in (raw.FPDF_ERR_PASSWORD, raw.FPDF_ERR_SECURITY):
            raise PdfError(
                "pdf_encrypted", "the PDF needs a password to open; a source's text must be readable without one"
            ) from exc
        raise PdfError("pdf_malformed", f"the bytes are no PDF the reader can open: {exc}") from exc
    try:
        if len(document) > max_pages:
            raise PdfError("pdf_too_many_pages", f"the PDF has {len(document)} pages; at most {max_pages} are read")
        return len(document), str((document.get_metadata_dict() or {}).get("Title") or "").strip()
    finally:
        document.close()


def _within(pages: list[str], limit: int) -> list[str]:
    kept: list[str] = []
    total = 0
    for page in pages:
        if total + len(page) > limit:
            return kept or [page[:limit]]
        kept.append(page)
        total += len(page) + 1  # the form feed that joins it to the next
    return kept


MAX_FAILED_PAGE_FRACTION = 0.2
PDFIUM_LINE_END_HYPHEN = "\ufffe"


def _text_of(page) -> str:
    textpage = page.get_textpage()
    try:
        text = str(textpage.get_text_range() or "")
        return text.replace(PDFIUM_LINE_END_HYPHEN, "-\n").replace("\r\n", "\n").strip()
    finally:
        textpage.close()


def _page_text(document, index: int) -> str | None:
    try:
        page = document[index]
        try:
            return _text_of(page)
        finally:
            page.close()
    except Exception:  # noqa: BLE001 - one unreadable page is counted, not fatal
        return None


def _page_texts(content: bytes) -> list[str | None]:
    import pypdfium2 as pdfium

    document = pdfium.PdfDocument(content)
    try:
        return [_page_text(document, index) for index in range(len(document))]
    finally:
        document.close()


def _unreadable(pages: list[str | None]) -> str | None:
    failed = sum(1 for page in pages if page is None)
    if not failed or (failed < len(pages) and failed / len(pages) <= MAX_FAILED_PAGE_FRACTION):
        return None
    return f"pdf_pages_unreadable: {failed} of {len(pages)} pages could not be read"


def extract(content: bytes, max_pages: int = MAX_PDF_PAGES, max_chars: int = MAX_TEXT_CHARS) -> dict:
    page_count, title = _gate(content, max_pages)
    read = _page_texts(content)
    verdict = _unreadable(read)
    if verdict:
        raise PdfError("pdf_malformed", verdict)
    pages = [page or "" for page in read]
    return {"pages": _within(pages, max_chars), "page_count": page_count, "title": title}


def main() -> int:
    max_pages = int(sys.argv[1]) if len(sys.argv) > 1 else MAX_PDF_PAGES
    _limit(int(sys.argv[2]) if len(sys.argv) > 2 else MEMORY_LIMIT_BYTES)
    max_chars = int(sys.argv[3]) if len(sys.argv) > 3 else MAX_TEXT_CHARS
    try:
        answer = extract(sys.stdin.buffer.read(), max_pages, max_chars)
    except PdfError as exc:
        answer = {"error": exc.code, "message": str(exc)}
    except MemoryError:
        answer = {"error": "pdf_reader_failed", "message": "reading the PDF needs more memory than a read may take"}
    sys.stdout.write(json.dumps(answer))
    return 0


if __name__ == "__main__":
    sys.exit(main())
