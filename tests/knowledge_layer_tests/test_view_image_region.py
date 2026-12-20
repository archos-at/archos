from __future__ import annotations

import io

import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import JPEG
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import StandIn
from agent_testing.file_service import stand_in_file_service
from agent_testing.file_service import word
from agent_testing.file_service import words
from knowledge_layer import view_image as view
from knowledge_layer import vision_credentials
from knowledge_layer.view_image import ViewLimits
from knowledge_layer.view_regions import parse_region
from knowledge_layer.view_rendering import _crop_image_region
from PIL import Image

from agent.common import image_view_budget
from agent.common import model_vision
from agent.common.stored_file import StoredFile

RED = (255, 0, 0)
WHITE = (255, 255, 255)


def _image(jpeg: bytes) -> Image.Image:
    return Image.open(io.BytesIO(jpeg)).convert("RGB")


def _near(pixel: tuple[int, ...], colour: tuple[int, int, int]) -> bool:
    return all(abs(a - b) < 40 for a, b in zip(pixel[:3], colour, strict=True))


def _centre(image: Image.Image) -> tuple[int, ...]:
    return image.getpixel((image.width // 2, image.height // 2))


@pytest.mark.parametrize(
    "value",
    [
        None,
        [0.1, 0.1, 0.2],
        [0.1, 0.1, 0.2, 0.2, 0.2],
        ["a", 0.1, 0.2, 0.2],
        [-0.1, 0.1, 0.2, 0.2],
        [0.1, 0.1, 0.0, 0.2],
        [0.1, 0.1, 0.2, -0.2],
        [0.9, 0.1, 0.2, 0.2],
        [0.1, 0.9, 0.2, 0.2],
        [float("nan"), 0.1, 0.2, 0.2],
        [12, 40, 200, 100],
    ],
)
def test_an_invalid_region_is_refused_with_the_frame_it_should_have(value):
    with pytest.raises(ValueError, match=r"\[x, y, w, h\]"):
        parse_region(value)


def test_a_box_flush_with_the_edge_survives_float_rounding():
    assert parse_region([0.3, 0.0, 0.7000000000000001, 1.0]) == pytest.approx((0.3, 0.0, 0.7, 1.0))


def test_an_uploaded_image_is_cropped_to_the_box():
    picture = Image.new("RGB", (400, 200), WHITE)
    picture.paste(Image.new("RGB", (100, 50), RED), (300, 150))
    buffer = io.BytesIO()
    picture.save(buffer, format="PNG")

    jpeg, width, height, widened = _crop_image_region(buffer.getvalue(), (0.75, 0.75, 0.25, 0.25), 2048)

    assert (width, height) == (100, 50)
    assert not widened
    assert _near(_centre(_image(jpeg)), RED)


@pytest.fixture
def _viewable(monkeypatch) -> StandIn:
    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true")
    monkeypatch.setattr(vision_credentials, "vlm_configured", lambda: True)
    stored = StoredFile(ORGANISATION, FILE_ID)
    service = stand_in_file_service(monkeypatch)
    service.hold(pictures={1: JPEG}, words={1: words(word("2,38", 100.0, 100.0), width=595.0, height=842.0)})
    monkeypatch.setattr(view, "_corpus_file", lambda _name: stored)
    model_vision.reset_catalog_cache()
    yield service
    model_vision.reset_catalog_cache()


async def test_a_region_view_returns_the_crop_and_counts_as_a_region_look(_viewable: StandIn):
    token = image_view_budget.begin_image_view_budget()
    try:
        result = await view.view_image("Grundriss_EG.pdf", 1, region=[0.0, 0.0, 0.25, 0.25], limits=ViewLimits())
        budget = image_view_budget.get_image_view_budget()
        assert budget is not None and budget.regions_viewed == 1 and budget.used == 1
    finally:
        image_view_budget.end_image_view_budget(token)

    assert isinstance(result, list)
    assert result[0]["text"].startswith("Region [x=0.000, y=0.000, w=0.250, h=0.250]")
    assert "widened" not in result[0]["text"]
    assert result[1]["type"] == "image_url"
    box = {"x": "0.0", "y": "0.0", "width": "0.25", "height": "0.25"}
    assert sorted((asked.route, tuple(sorted(asked.query.items()))) for asked in _viewable.asked) == [
        ("GET /v1/files/{id}/pages/{number}/picture", tuple(sorted({**box, "long_side": "2048"}.items()))),
        ("GET /v1/files/{id}/pages/{number}/words", tuple(sorted(box.items()))),
    ]
    assert _viewable.reads == 0 and _viewable.off_contract == []


async def test_a_region_the_service_widened_says_so(_viewable: StandIn):
    _viewable.files[FILE_ID].words[1] = words(width=595.0, height=842.0, widened=True)

    result = await view.render_view("Grundriss_EG.pdf", 1, region=[0.5, 0.5, 0.0005, 0.0005])

    assert isinstance(result, view.View)
    assert "was widened about its centre" in result.text
    assert result.printed is not None and "no text layer" in result.printed.head


@pytest.mark.usefixtures("_viewable")
async def test_an_invalid_region_costs_no_view():
    token = image_view_budget.begin_image_view_budget()
    try:
        result = await view.view_image("Grundriss_EG.pdf", 1, region=[0.9, 0.1, 0.2, 0.2], tool="look")
        budget = image_view_budget.get_image_view_budget()
        assert budget is not None and budget.used == 0
    finally:
        image_view_budget.end_image_view_budget(token)

    assert isinstance(result, str)
    assert result.startswith("[look] Invalid region")


@pytest.mark.usefixtures("_viewable")
async def test_a_model_that_takes_no_images_is_told_so_instead_of_breaking_the_turn(monkeypatch):
    monkeypatch.setattr(
        model_vision, "_fetch_catalog", lambda: {"some/text-model": model_vision.ModelFacts(accepts_images=False)}
    )
    token = image_view_budget.begin_image_view_budget()
    try:
        with model_vision.chat_model_scope("some/text-model"):
            result = await view.view_image("Grundriss_EG.pdf", 1, region=[0.0, 0.0, 0.5, 0.5])
        budget = image_view_budget.get_image_view_budget()
        assert budget is not None and budget.used == 0
    finally:
        image_view_budget.end_image_view_budget(token)

    assert isinstance(result, str)
    assert "takes no images" in result


@pytest.mark.usefixtures("_viewable")
async def test_a_model_the_catalog_does_not_know_still_gets_the_image(monkeypatch):
    monkeypatch.setattr(model_vision, "_fetch_catalog", lambda: {})

    with model_vision.chat_model_scope("byok/own-model"):
        result = await view.view_image("Grundriss_EG.pdf", 1, region=[0.0, 0.0, 0.5, 0.5])

    assert isinstance(result, list)
