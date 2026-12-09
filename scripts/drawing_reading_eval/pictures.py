from __future__ import annotations

import io
import threading
from pathlib import Path

from PIL import Image

from scripts.drawing_reading_eval import source

READ_LONG_SIDE = int(source.number_constant(source.TRANSCRIBE, "READ_LONG_SIDE"))
READ_JPEG_QUALITY = int(source.number_constant(source.TRANSCRIBE, "READ_JPEG_QUALITY"))
PDF_MAGIC = b"%PDF"
PDFIUM_IS_NOT_THREAD_SAFE = threading.Lock()


def document(documents: Path, doc: str) -> Path:
    held = documents / doc
    if held.is_dir():
        files = sorted(path for path in held.iterdir() if path.is_file())
        if files:
            return files[0]
    named = sorted(documents.glob(f"{doc}.*"))
    if named:
        return named[0]
    raise FileNotFoundError(f"no document {doc} under {documents} (as {doc}/<file> or {doc}.<ext>)")


def fitted(picture: Image.Image, long_side: int) -> Image.Image:
    longest = max(picture.size)
    if longest <= long_side:
        return picture
    width, height = (max(1, side * long_side // longest) for side in picture.size)
    return picture.resize((width, height), Image.Resampling.BILINEAR)


def is_pdf(path: Path) -> bool:
    with path.open("rb") as held:
        return held.read(4) == PDF_MAGIC


def page_jpeg(path: Path, number: int, long_side: int = READ_LONG_SIDE, quality: int = READ_JPEG_QUALITY) -> bytes:
    if is_pdf(path):
        import pypdfium2

        with PDFIUM_IS_NOT_THREAD_SAFE:
            pdf = pypdfium2.PdfDocument(str(path))
            page = pdf[number - 1]
            picture = page.render(scale=(long_side + 1) / max(page.get_size())).to_pil()
            pdf.close()
    elif number == 1:
        picture = Image.open(path)
    else:
        raise ValueError(f"{path} is a picture and has no page {number}")
    out = io.BytesIO()
    fitted(picture.convert("RGB"), long_side).save(out, "JPEG", quality=quality)
    return out.getvalue()
