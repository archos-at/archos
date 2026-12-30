from __future__ import annotations

import io

import pytest
from knowledge_layer import view_image
from PIL import Image

from agent.common.stored_file import StoredFile
from agent.common.stored_file import StoredFileUnavailable
from agent.common.tool_facts import collecting_facts


def _picture() -> bytes:
    held = io.BytesIO()
    Image.new("RGB", (8, 8)).save(held, "PNG")
    return held.getvalue()


@pytest.mark.parametrize(
    ("answer", "noted"),
    [
        (StoredFileUnavailable("too_large"), "too_large"),
        (StoredFileUnavailable("missing"), "missing"),
        (TimeoutError(), "not_reached"),
        (b"no picture", "unread"),
        (_picture(), ""),
    ],
    ids=["too large", "missing", "timed out", "no picture", "shown"],
)
async def test_an_uploaded_image_counts_as_opened_only_once_it_was_shown(monkeypatch, answer, noted) -> None:
    async def locate(*_args, **_kwargs):
        return StoredFile("org", "file")

    def read_stored_file(*_args, **_kwargs):
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(view_image, "locate", locate)
    monkeypatch.setattr(view_image, "read_stored_file", read_stored_file)
    limits = view_image.ViewLimits(max_dim=64, timeout=5)

    with collecting_facts() as facts:
        await view_image._uploaded_image("Foto.png", "proj_1", None, limits, "look", None)

    assert facts.file_access == [("Foto.png", noted)]
