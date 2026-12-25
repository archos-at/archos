from __future__ import annotations

import uuid

import pytest
from agent_testing import pictures
from PIL import Image


@pytest.fixture
def drawn(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    done: list[str] = []
    monkeypatch.setattr(pictures.sheet_source, "page_render", lambda data, page: lambda side: done.append("rendered"))
    monkeypatch.setattr(pictures, "_encode", lambda image: done.append("encoded") or b"png")
    monkeypatch.setattr(pictures, "_encoded", {})
    return done


def _draw_twice() -> None:
    page = uuid.uuid4().bytes
    for _ in range(2):
        pictures.rendered_once(page, 1, 100)
        pictures.encoded_once(Image.new("RGB", (4, 4)))


def test_the_same_picture_is_drawn_once(drawn: list[str], monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(pictures, "recording_of_this_test", lambda: None)
    _draw_twice()

    assert drawn == ["rendered", "encoded"]


def test_every_test_that_testmon_records_draws_its_own(drawn: list[str], monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(pictures, "recording_of_this_test", lambda: object())
    _draw_twice()

    assert drawn == ["rendered", "encoded"] * 2
