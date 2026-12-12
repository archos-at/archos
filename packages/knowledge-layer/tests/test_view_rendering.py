import io

from knowledge_layer.view_rendering import _crop_image_region
from knowledge_layer.view_rendering import _normalize_image_to_jpeg
from PIL import Image

BLUE = (0, 0, 255)
RED = (220, 20, 20)


def _turned_photo() -> bytes:
    """Stored 400 x 200 with EXIF orientation 6: it stands 200 x 400, its stored top-left at the upper right."""
    picture = Image.new("RGB", (400, 200), RED)
    picture.paste(BLUE, (0, 0, 100, 100))
    exif = Image.Exif()
    exif[0x0112] = 6
    buffer = io.BytesIO()
    picture.save(buffer, format="JPEG", quality=95, exif=exif.tobytes())
    return buffer.getvalue()


def _colour_at_centre(jpeg: bytes) -> tuple[int, int, int]:
    with Image.open(io.BytesIO(jpeg)) as shown:
        return shown.convert("RGB").getpixel((shown.width // 2, shown.height // 2))


def _near(colour: tuple[int, int, int], expected: tuple[int, int, int]) -> bool:
    return all(abs(a - b) < 40 for a, b in zip(colour, expected, strict=True))


def test_the_agent_sees_a_turned_photo_standing_as_people_see_it():
    _, width, height = _normalize_image_to_jpeg(_turned_photo(), 1000)
    assert (width, height) == (200, 400)


def test_a_box_on_a_turned_photo_cuts_what_stands_there_for_people():
    upper_right = (0.5, 0.0, 0.5, 0.25)
    piece, width, height, _ = _crop_image_region(_turned_photo(), upper_right, 1000)
    assert (width, height) == (100, 100)
    assert _near(_colour_at_centre(piece), BLUE)
