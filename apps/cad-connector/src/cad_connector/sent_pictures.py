import base64
import io
from collections.abc import Mapping, Sequence

from PIL import Image

from cad_connector.wire import RESULT_BYTES, CallFailed

LONGEST_EDGE = 1600
JPEG_QUALITIES = (85, 60, 35)
CHARACTERS_FOR_PICTURES = RESULT_BYTES * 3 // 4


def fitted(pictures: Sequence[Mapping[str, str]]) -> list[dict[str, str]]:
    """The pictures a command answered with, no larger than what may be sent and what a reader can make out."""
    room = CHARACTERS_FOR_PICTURES // max(1, len(pictures))
    return [_fitted(one, room) for one in pictures]


def _fitted(picture: Mapping[str, str], room: int) -> dict[str, str]:
    with Image.open(io.BytesIO(base64.b64decode(picture["base64"]))) as opened:
        if max(opened.size) <= LONGEST_EDGE and len(picture["base64"]) <= room:
            return dict(picture)
        image = opened.convert("RGB")
    image.thumbnail((LONGEST_EDGE, LONGEST_EDGE), Image.Resampling.LANCZOS)
    encoded, mime_type = _encoded(image, "PNG"), "image/png"
    for quality in JPEG_QUALITIES:
        if len(encoded) <= room:
            break
        encoded, mime_type = _encoded(image, "JPEG", quality=quality), "image/jpeg"
    if len(encoded) > room:
        raise CallFailed("invalid", "The pictures are too large to send. Ask for fewer at a time.")
    return {"mimeType": mime_type, "base64": encoded}


def _encoded(image: Image.Image, kind: str, **options: int) -> str:
    target = io.BytesIO()
    image.save(target, kind, **options)
    return base64.b64encode(target.getvalue()).decode()
