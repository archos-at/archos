import io
import math
from typing import Any

from .view_regions import _MIN_REGION_PX
from .view_regions import Region
from .view_regions import _grown

_JPEG_QUALITY = 90

_MOST_PDF_SCALE = 1200 / 72


def _upright(image_bytes: bytes) -> Any:
    from PIL import Image
    from PIL import ImageOps

    with Image.open(io.BytesIO(image_bytes)) as opened:
        return ImageOps.exif_transpose(opened).convert("RGB")


def _jpeg(pil_image: Any, max_dim: int) -> tuple[bytes, int, int]:
    longest = max(pil_image.width, pil_image.height) or 1
    if longest > max_dim:
        scale = max_dim / longest
        pil_image = pil_image.resize((max(1, round(pil_image.width * scale)), max(1, round(pil_image.height * scale))))
    buf = io.BytesIO()
    pil_image.save(buf, format="JPEG", quality=_JPEG_QUALITY)
    return buf.getvalue(), pil_image.width, pil_image.height


def _normalize_image_to_jpeg(image_bytes: bytes, max_dim: int) -> tuple[bytes, int, int]:
    return _jpeg(_upright(image_bytes), max_dim)


def render_pdf_page(
    pdf: bytes, page_number: int, region: Region | None, max_dim: int
) -> tuple[bytes, int, int, int] | int:
    import pypdfium2 as pdfium

    from .pdfium_guard import pdfium_lock

    with pdfium_lock():
        document = pdfium.PdfDocument(pdf)
        try:
            pages = len(document)
            image = _page_image(document[page_number - 1], region, max_dim) if 1 <= page_number <= pages else None
        finally:
            document.close()
    return pages if image is None else (*_jpeg(image.convert("RGB"), max_dim), pages)


def _page_image(page: Any, region: Region | None, max_dim: int) -> Any:
    from .pdfium_guard import detached_pil

    try:
        width, height = page.get_size()
        x, y, w, h = region or (0.0, 0.0, 1.0, 1.0)
        cuts = (x * width, (1 - y - h) * height, (1 - x - w) * width, y * height)
        scale = min(max_dim / (max(w * width, h * height) or 1.0), _MOST_PDF_SCALE)
        return detached_pil(page.render(scale=scale, crop=tuple(max(0.0, cut) for cut in cuts)))
    finally:
        page.close()


def _crop_image_region(image_bytes: bytes, region: Region, max_dim: int) -> tuple[bytes, int, int, bool]:
    pil_image = _upright(image_bytes)
    x0, w0 = _grown(region[0] * pil_image.width, region[2] * pil_image.width, _MIN_REGION_PX, pil_image.width)
    y0, h0 = _grown(region[1] * pil_image.height, region[3] * pil_image.height, _MIN_REGION_PX, pil_image.height)
    widened = (w0, h0) != (region[2] * pil_image.width, region[3] * pil_image.height)
    box = (math.floor(x0), math.floor(y0), math.ceil(x0 + w0), math.ceil(y0 + h0))
    cropped = pil_image.crop(box)
    longest = max(cropped.width, cropped.height) or 1
    if longest > max_dim:
        scale = max_dim / longest
        cropped = cropped.resize((max(1, round(cropped.width * scale)), max(1, round(cropped.height * scale))))
    buf = io.BytesIO()
    cropped.save(buf, format="JPEG", quality=_JPEG_QUALITY)
    return buf.getvalue(), cropped.width, cropped.height, widened
